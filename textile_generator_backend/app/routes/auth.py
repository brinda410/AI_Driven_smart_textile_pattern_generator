import logging
import re
import secrets

from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import (create_access_token, get_jwt, get_jwt_identity, jwt_required,
                                set_access_cookies, unset_jwt_cookies)
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from app import limiter
from app.models import TokenBlocklist, User, db, utcnow

auth_bp = Blueprint('auth', __name__, url_prefix='/api')
audit = logging.getLogger('audit')

USERNAME_RE = re.compile(r'^[A-Za-z0-9_.-]{3,32}$')
EMAIL_RE = re.compile(r'^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$')
# Hash used when the user does not exist, so response time does not reveal valid usernames.
_DUMMY_HASH = generate_password_hash('timing-equaliser')


def password_problems(password: str, username: str = '') -> list[str]:
    problems = []
    if len(password) < 8:
        problems.append('at least 8 characters')
    if len(password) > 128:
        problems.append('at most 128 characters')
    if not re.search(r'[a-z]', password) or not re.search(r'[A-Z]', password):
        problems.append('upper- and lower-case letters')
    if not re.search(r'\d', password):
        problems.append('a number')
    if username and username.lower() in password.lower():
        problems.append('not contain your username')
    return problems


def _json():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


@auth_bp.post('/register')
@limiter.limit('10 per hour')
def register():
    data = _json()
    username = str(data.get('username', '')).strip()
    email = str(data.get('email', '')).strip().lower()
    password = str(data.get('password', ''))

    if not USERNAME_RE.match(username):
        return jsonify({'error': 'Username must be 3-32 letters, numbers, . _ or -'}), 400
    if len(email) > 254 or not EMAIL_RE.match(email):
        return jsonify({'error': 'Enter a valid email address'}), 400
    problems = password_problems(password, username)
    if problems:
        return jsonify({'error': 'Password needs ' + ', '.join(problems)}), 400

    user = User(username=username, email=email)
    user.set_password(password)
    db.session.add(user)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify({'error': 'That username or email is already registered'}), 409
    audit.info('register ok user=%s ip=%s', username, request.remote_addr)
    return jsonify({'user': user.to_dict()}), 201


@auth_bp.post('/login')
@limiter.limit('10 per minute')
def login():
    data = _json()
    ident = str(data.get('username', '')).strip()[:254]
    password = str(data.get('password', ''))[:128]
    if not ident or not password:
        return jsonify({'error': 'Enter your username and password'}), 400

    user = User.query.filter((User.username == ident) | (User.email == ident.lower())).first()
    now = utcnow()
    if user and user.locked_until and user.locked_until > now:
        audit.warning('login blocked (locked) user=%s ip=%s', ident, request.remote_addr)
        return jsonify({'error': 'Too many failed attempts. Try again in 15 minutes.'}), 429

    if user:
        ok = user.check_password(password)
    else:
        check_password_hash(_DUMMY_HASH, password)
        ok = False
    if not ok:
        if user:
            user.failed_logins = (user.failed_logins or 0) + 1
            if user.failed_logins >= current_app.config['LOGIN_MAX_FAILURES']:
                user.locked_until = now + current_app.config['LOGIN_LOCKOUT']
                user.failed_logins = 0
                audit.warning('account locked user=%s ip=%s', ident, request.remote_addr)
            db.session.commit()
        audit.info('login failed user=%s ip=%s', ident, request.remote_addr)
        return jsonify({'error': 'Invalid username or password'}), 401

    user.failed_logins = 0
    user.locked_until = None
    db.session.commit()
    audit.info('login ok user=%s ip=%s', user.username, request.remote_addr)
    resp = jsonify({'user': user.to_dict()})
    set_access_cookies(resp, create_access_token(identity=str(user.id)))
    return resp


@auth_bp.post('/demo')
@limiter.limit('20 per hour')
def demo_login():
    """One-click guest account for the public demo (enabled with DEMO_LOGIN=true)."""
    if not current_app.config['DEMO_LOGIN']:
        return jsonify({'error': 'Not found'}), 404
    user = User(username=f'guest_{secrets.token_hex(4)}', email=f'guest_{secrets.token_hex(6)}@demo.invalid')
    user.set_password(secrets.token_urlsafe(32))  # random and never shown: the session cookie is the only key
    db.session.add(user)
    db.session.commit()
    audit.info('demo login user=%s ip=%s', user.username, request.remote_addr)
    resp = jsonify({'user': user.to_dict()})
    set_access_cookies(resp, create_access_token(identity=str(user.id)))
    return resp, 201


@auth_bp.post('/logout')
@jwt_required()
def logout():
    db.session.add(TokenBlocklist(jti=get_jwt()['jti']))
    db.session.commit()
    audit.info('logout user_id=%s', get_jwt_identity())
    resp = jsonify({'message': 'Logged out'})
    unset_jwt_cookies(resp)
    return resp


@auth_bp.get('/me')
@jwt_required()
def me():
    user = db.session.get(User, int(get_jwt_identity()))
    if not user:
        return jsonify({'error': 'Authentication required'}), 401
    return jsonify({'user': user.to_dict()})
