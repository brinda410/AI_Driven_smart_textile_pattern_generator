import os
import secrets
from datetime import timedelta
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
INSTANCE_DIR = BASE_DIR / 'instance'


def _secret(name: str) -> str:
    """Read a secret from the environment. In development, fall back to a random
    value persisted in instance/ so it is never hardcoded in source control."""
    value = os.getenv(name)
    if value:
        return value
    INSTANCE_DIR.mkdir(exist_ok=True)
    path = INSTANCE_DIR / f'.{name.lower()}'
    if not path.exists():
        path.write_text(secrets.token_urlsafe(48))
    return path.read_text().strip()


class Config:
    SECRET_KEY = None  # set in subclasses
    JWT_SECRET_KEY = None

    # JWT in httpOnly cookies + CSRF double-submit (OWASP A01/A07)
    JWT_TOKEN_LOCATION = ['cookies']
    JWT_COOKIE_SECURE = os.getenv('COOKIE_SECURE', 'false').lower() == 'true'
    # Strict by default. A host that shows the app inside its own page (Hugging Face Spaces) needs
    # COOKIE_SAMESITE=None (sent only over HTTPS); CSRF is still blocked by the double-submit token.
    JWT_COOKIE_SAMESITE = os.getenv('COOKIE_SAMESITE', 'Strict')
    JWT_COOKIE_CSRF_PROTECT = True
    JWT_ACCESS_TOKEN_EXPIRES = timedelta(hours=2)

    SQLALCHEMY_DATABASE_URI = os.getenv('DATABASE_URL', f"sqlite:///{INSTANCE_DIR / 'textile_generator.db'}")
    SQLALCHEMY_TRACK_MODIFICATIONS = False

    CORS_ORIGINS = [o.strip() for o in os.getenv('CORS_ORIGINS', 'http://localhost:5173').split(',')]
    MAX_CONTENT_LENGTH = 6 * 1024 * 1024  # request body cap (reference image is base64)
    MAX_REFERENCE_BYTES = 4 * 1024 * 1024

    RATELIMIT_STORAGE_URI = 'memory://'
    RATELIMIT_HEADERS_ENABLED = True
    LOGIN_MAX_FAILURES = 5
    LOGIN_LOCKOUT = timedelta(minutes=15)

    UPLOAD_FOLDER = str(BASE_DIR / 'uploads')

    # Generator: a real diffusion model run locally (no third-party image APIs)
    MODEL_ID = os.getenv('MODEL_ID', 'stabilityai/sd-turbo')
    GENERATOR_BACKEND = os.getenv('GENERATOR_BACKEND', 'diffusion')  # diffusion (local SD-Turbo) | cloudflare (FLUX via Workers AI) | procedural
    IMAGE_SIZE = 512
    CLIP_SCORE = os.getenv('CLIP_SCORE', 'true') == 'true'  # score prompt match with CLIP ViT-B/32
    MAX_STEPS = 4
    # Public demo: one-click guest accounts (hosted disks are wiped on restart, so saved accounts vanish)
    DEMO_LOGIN = os.getenv('DEMO_LOGIN', 'false').lower() == 'true'

    SUPPORTED_STYLES = [
        {'id': 'bandhani', 'name': 'Bandhani', 'description': 'Traditional tie-dye patterns', 'patterns': [
            {'id': 'leheriya', 'name': 'Leheriya', 'description': 'Diagonal wavy lines'},
            {'id': 'shikari', 'name': 'Shikari', 'description': 'Hunting pattern'},
            {'id': 'mothra', 'name': 'Mothra', 'description': 'Circular motifs'},
            {'id': 'rajasthani_tie', 'name': 'Rajasthani Tie', 'description': 'Traditional tie variations'},
            {'id': 'mandala', 'name': 'Mandala', 'description': 'Circular mandala design'},
        ]},
        {'id': 'batik', 'name': 'Batik', 'description': 'Wax-resist dyeing technique', 'patterns': [
            {'id': 'geometric_batik', 'name': 'Geometric', 'description': 'Geometric wax patterns'},
            {'id': 'floral_batik', 'name': 'Floral', 'description': 'Floral wax designs'},
            {'id': 'traditional_batik', 'name': 'Traditional', 'description': 'Traditional Indonesian batik'},
            {'id': 'wax_resist', 'name': 'Wax Resist', 'description': 'Contemporary wax resist'},
            {'id': 'crackle', 'name': 'Crackle', 'description': 'Crackle effect pattern'},
        ]},
        {'id': 'ikat', 'name': 'Ikat', 'description': 'Resist-dyed textile patterns', 'patterns': [
            {'id': 'striped_ikat', 'name': 'Striped', 'description': 'Striped ikat pattern'},
            {'id': 'diamond_ikat', 'name': 'Diamond', 'description': 'Diamond shaped motifs'},
            {'id': 'blurred_motif', 'name': 'Blurred Motif', 'description': 'Characteristic blurred edges'},
            {'id': 'traditional_ikat', 'name': 'Traditional', 'description': 'Traditional ikat weave'},
            {'id': 'woven_pattern', 'name': 'Woven Pattern', 'description': 'Woven ikat patterns'},
        ]},
        {'id': 'block_print', 'name': 'Block Print', 'description': 'Hand-carved wooden block stamped motifs', 'patterns': [
            {'id': 'jaipuri_floral', 'name': 'Jaipuri Floral', 'description': 'Delicate botanical block prints'},
            {'id': 'ajrakh_star', 'name': 'Ajrakh Star', 'description': 'Geometric stellar block print'},
            {'id': 'buta_stamp', 'name': 'Buta Stamp', 'description': 'Traditional floral buta repeat'},
            {'id': 'geometric_lattice', 'name': 'Geometric Lattice', 'description': 'Interlocking lattice jaal'},
        ]},
        {'id': 'paisley', 'name': 'Paisley', 'description': 'Curved teardrop kalka motifs and swirls', 'patterns': [
            {'id': 'royal_paisley', 'name': 'Royal Paisley', 'description': 'Ornate Kashmiri kalka teardrop'},
            {'id': 'floral_buta', 'name': 'Floral Buta', 'description': 'Floral paisley bouquet'},
            {'id': 'zardozi_swirl', 'name': 'Zardozi Swirl', 'description': 'Intricate swirling borders'},
        ]},
    ]


class DevelopmentConfig(Config):
    SECRET_KEY = _secret('SECRET_KEY')
    JWT_SECRET_KEY = _secret('JWT_SECRET_KEY')


class ProductionConfig(Config):
    JWT_COOKIE_SECURE = os.getenv('COOKIE_SECURE', 'true').lower() == 'true'  # HTTPS only
    SECRET_KEY = os.getenv('SECRET_KEY')
    JWT_SECRET_KEY = os.getenv('JWT_SECRET_KEY')


class TestingConfig(Config):
    TESTING = True
    SECRET_KEY = 'test-secret-key-test-secret-key-test-secret-key'
    JWT_SECRET_KEY = 'test-jwt-secret-test-jwt-secret-test-jwt-secret'
    SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
    GENERATOR_BACKEND = 'procedural'
    RATELIMIT_ENABLED = True
    CLIP_SCORE = False
    SYNC_GENERATION = True  # in-memory SQLite cannot be shared safely with a worker thread


config = {
    'development': DevelopmentConfig,
    'production': ProductionConfig,
    'testing': TestingConfig,
}
