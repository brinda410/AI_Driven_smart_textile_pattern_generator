from datetime import datetime, timezone

from flask_sqlalchemy import SQLAlchemy
from werkzeug.security import check_password_hash, generate_password_hash

db = SQLAlchemy()


def utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(db.Model):
    __tablename__ = 'users'

    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(32), unique=True, nullable=False, index=True)
    email = db.Column(db.String(254), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    created_at = db.Column(db.DateTime, default=utcnow)
    failed_logins = db.Column(db.Integer, default=0, nullable=False)
    locked_until = db.Column(db.DateTime, nullable=True)

    generations = db.relationship('Generation', backref='user', lazy='dynamic', cascade='all, delete-orphan')

    def set_password(self, password):
        self.password_hash = generate_password_hash(password)  # scrypt (Werkzeug 3 default)

    def check_password(self, password):
        return check_password_hash(self.password_hash, password)

    def to_dict(self):
        return {'id': self.id, 'username': self.username, 'email': self.email,
                'created_at': self.created_at.isoformat()}


class Generation(db.Model):
    __tablename__ = 'generations'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False, index=True)
    prompt = db.Column(db.Text, nullable=False)
    style = db.Column(db.String(50), nullable=False)
    pattern = db.Column(db.String(50), nullable=True)
    color_1 = db.Column(db.String(7), nullable=True)
    color_2 = db.Column(db.String(7), nullable=True)
    seed = db.Column(db.Integer, nullable=True)
    steps = db.Column(db.Integer, nullable=True)
    image_path = db.Column(db.String(255), nullable=True)
    status = db.Column(db.String(20), default='processing')
    error_message = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime, default=utcnow, index=True)
    completed_at = db.Column(db.DateTime, nullable=True)
    # Measured, not claimed: filled in from the actual run
    model_used = db.Column(db.String(100), nullable=True)
    device = db.Column(db.String(10), nullable=True)
    gen_time_ms = db.Column(db.Integer, nullable=True)
    seam_score = db.Column(db.Float, nullable=True)
    variant = db.Column(db.String(30), nullable=True)  # design direction chosen by the bandit
    rating = db.Column(db.Integer, nullable=True)  # 1 = liked, -1 = disliked
    parent_id = db.Column(db.Integer, nullable=True)  # set on colourways and HD versions
    exact_colours = db.Column(db.Boolean, default=True, nullable=True)
    size = db.Column(db.Integer, nullable=True)  # width in px of the stored image
    clip_score = db.Column(db.Float, nullable=True)  # prompt match, judged by an independent CLIP
    # True when the AI could not run and the non-ML renderer drew it instead (inherited by HD / colourways)
    fallback = db.Column(db.Boolean, default=False, nullable=True)

    @property
    def kind(self) -> str:
        """original | colourway | hd. Known from the moment the row exists, even while it is processing."""
        if self.parent_id is None:
            return 'original'
        return 'colourway' if self.model_used == 'colourway' else 'hd'

    def to_dict(self):
        return {
            'id': self.id,
            'prompt': self.prompt,
            'style': self.style,
            'pattern': self.pattern,
            'color_1': self.color_1,
            'color_2': self.color_2,
            'seed': self.seed,
            'steps': self.steps,
            'status': self.status,
            'error_message': self.error_message,
            'created_at': self.created_at.isoformat(),
            'completed_at': self.completed_at.isoformat() if self.completed_at else None,
            'image_url': f'/api/images/{self.image_path}' if self.image_path else None,
            'model_used': self.model_used,
            'device': self.device,
            'gen_time_ms': self.gen_time_ms,
            'seam_score': self.seam_score,
            'variant': self.variant,
            'rating': self.rating,
            'parent_id': self.parent_id,
            'exact_colours': self.exact_colours,
            'size': self.size,
            'clip_score': self.clip_score,
            'kind': self.kind,
            'fallback': bool(self.fallback),
        }


class TokenBlocklist(db.Model):
    """Revoked JWT ids, so logout really ends the session."""
    __tablename__ = 'token_blocklist'

    id = db.Column(db.Integer, primary_key=True)
    jti = db.Column(db.String(36), unique=True, nullable=False, index=True)
    created_at = db.Column(db.DateTime, default=utcnow)
