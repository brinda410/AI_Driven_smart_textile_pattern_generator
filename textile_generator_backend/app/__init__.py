import logging
import os
from pathlib import Path

from flask import Flask, jsonify, send_from_directory
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from werkzeug.exceptions import HTTPException

from config import config

from app.models import TokenBlocklist, db

logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(name)s: %(message)s')
logger = logging.getLogger(__name__)

limiter = Limiter(key_func=get_remote_address, default_limits=['300 per hour'])

FRONTEND_DIST = Path(__file__).resolve().parent.parent.parent / 'textile_generator_frontend' / 'dist'

SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Content-Security-Policy': (
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; "
        "frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    ),
}


def create_app(config_name=None):
    config_name = config_name or os.getenv('FLASK_ENV', 'development')
    cfg = config.get(config_name, config['development'])

    app = Flask(__name__, static_folder=None)  # /static/* belongs to the React build
    app.config.from_object(cfg)
    if not app.config.get('SECRET_KEY') or not app.config.get('JWT_SECRET_KEY'):
        raise RuntimeError('SECRET_KEY and JWT_SECRET_KEY must be set (see .env.example)')

    # Behind a hosting proxy (Render, Hugging Face Spaces) every request arrives from the proxy's IP,
    # so per-IP rate limits would be shared by all visitors. TRUSTED_PROXIES=<hops> trusts exactly
    # that many X-Forwarded-For entries; the default 0 trusts none, so clients cannot spoof their IP.
    hops = int(os.getenv('TRUSTED_PROXIES', '0'))
    if hops > 0:
        from werkzeug.middleware.proxy_fix import ProxyFix
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=hops, x_proto=hops)

    CORS(app, origins=app.config['CORS_ORIGINS'], supports_credentials=True)
    db.init_app(app)
    limiter.init_app(app)
    jwt = JWTManager(app)

    @jwt.token_in_blocklist_loader
    def _revoked(_header, payload):
        return db.session.query(TokenBlocklist.id).filter_by(jti=payload['jti']).scalar() is not None

    @jwt.unauthorized_loader
    @jwt.invalid_token_loader
    def _unauthorized(reason):
        return jsonify({'error': 'Authentication required'}), 401

    @jwt.expired_token_loader
    @jwt.revoked_token_loader
    def _expired(_header, _payload):
        return jsonify({'error': 'Session expired, please log in again'}), 401

    from app.routes.auth import auth_bp
    from app.routes.generation import generation_bp
    app.register_blueprint(auth_bp)
    app.register_blueprint(generation_bp)

    # FRAME_ANCESTORS lets one named host embed the app (e.g. https://huggingface.co); default: nobody.
    headers = dict(SECURITY_HEADERS)
    ancestors = os.getenv('FRAME_ANCESTORS', '').strip()
    if ancestors:
        headers.pop('X-Frame-Options')
        headers['Content-Security-Policy'] = headers['Content-Security-Policy'].replace(
            "frame-ancestors 'none'", f'frame-ancestors {ancestors}')

    @app.after_request
    def _security_headers(resp):
        for k, v in headers.items():
            resp.headers.setdefault(k, v)
        if app.config['JWT_COOKIE_SECURE']:
            resp.headers.setdefault('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
        resp.headers.pop('Server', None)
        return resp

    # Never leak stack traces or internals to the client (OWASP A05)
    @app.errorhandler(HTTPException)
    def _http_error(e):
        return jsonify({'error': e.description if e.code < 500 else 'Internal server error'}), e.code

    @app.errorhandler(Exception)
    def _unhandled(e):
        logger.exception('Unhandled error')
        db.session.rollback()
        return jsonify({'error': 'Internal server error'}), 500

    @app.route('/api/health')
    def health():
        from app.routes.generation import get_generator
        return jsonify({'status': 'healthy', 'demo_login': app.config['DEMO_LOGIN'], **get_generator().info()})

    # In production the built React app is served from the same origin.
    if FRONTEND_DIST.exists():
        @app.route('/', defaults={'path': ''})
        @app.route('/<path:path>')
        def spa(path):
            if path.startswith('api/'):
                return jsonify({'error': 'Not found'}), 404
            target = FRONTEND_DIST / path
            if path and target.is_file():
                return send_from_directory(FRONTEND_DIST, path)
            return send_from_directory(FRONTEND_DIST, 'index.html')

    Path(app.config['UPLOAD_FOLDER']).mkdir(parents=True, exist_ok=True)
    with app.app_context():
        db.create_all()
        _add_missing_columns()

    return app


def _add_missing_columns():
    """Tiny forward-only migration so an existing SQLite DB keeps working."""
    insp = db.inspect(db.engine)
    for table in db.metadata.sorted_tables:
        if not insp.has_table(table.name):
            continue
        existing = {c['name'] for c in insp.get_columns(table.name)}
        for col in table.columns:
            if col.name not in existing:
                ddl = f'ALTER TABLE {table.name} ADD COLUMN {col.name} {col.type.compile(db.engine.dialect)}'
                if col.default is not None and not callable(col.default.arg):
                    ddl += f' DEFAULT {col.default.arg!r}'
                db.session.execute(db.text(ddl))
    db.session.commit()
