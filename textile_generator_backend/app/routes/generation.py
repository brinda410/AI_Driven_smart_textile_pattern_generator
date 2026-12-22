import base64
import binascii
import io
import logging
import math
import re
import time
import uuid
from pathlib import Path
from threading import Thread

from flask import Blueprint, current_app, jsonify, request, send_file, send_from_directory
from flask_jwt_extended import get_jwt_identity, jwt_required
from PIL import Image, UnidentifiedImageError
from sqlalchemy import func

from app import limiter
from app.models import Generation, db, utcnow
from app.utils import textile_tools
from app.utils.generator import TextileGenerator
from app.utils.learning import choose_variant, learning_stats
from app.utils.clip_score import clip_score
from app.utils.metrics import seam_score

logger = logging.getLogger(__name__)
generation_bp = Blueprint('generation', __name__, url_prefix='/api')

HEX_RE = re.compile(r'^#[0-9a-fA-F]{6}$')
IMAGE_NAME_RE = re.compile(r'^[0-9a-f]{32}\.png$')
DATA_URI_RE = re.compile(r'^data:image/(png|jpeg|jpg|webp);base64,')
_generator = None


def get_generator() -> TextileGenerator:
    global _generator
    if _generator is None:
        _generator = TextileGenerator(current_app.config['MODEL_ID'], current_app.config['GENERATOR_BACKEND'])
    return _generator


def _user_id() -> int:
    return int(get_jwt_identity())


def _decode_reference(value):
    """Validate an uploaded reference image: allowed type, size cap, real image (OWASP A03/A04)."""
    if not value:
        return None
    if not isinstance(value, str) or not DATA_URI_RE.match(value):
        raise ValueError('Reference image must be a PNG, JPEG or WebP')
    try:
        raw = base64.b64decode(value.split(',', 1)[1], validate=True)
    except (binascii.Error, ValueError):
        raise ValueError('Reference image is not valid base64')
    if len(raw) > current_app.config['MAX_REFERENCE_BYTES']:
        raise ValueError('Reference image must be under 4 MB')
    try:
        img = Image.open(io.BytesIO(raw))
        if img.width * img.height > 4096 * 4096:  # decompression-bomb guard
            raise ValueError('Reference image is too large')
        img.load()
        return img.convert('RGB')
    except (UnidentifiedImageError, OSError):
        raise ValueError('Reference image could not be read')


@generation_bp.get('/styles')
def styles():
    return jsonify({'styles': current_app.config['SUPPORTED_STYLES']})


@generation_bp.post('/generate')
@jwt_required()
@limiter.limit('20 per minute')
def generate():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'Expected a JSON body'}), 400

    prompt = str(data.get('prompt', '')).strip()
    style = str(data.get('style', '')).strip().lower()
    pattern = str(data.get('pattern') or '').strip().lower() or None
    color_1 = data.get('color_1') or None
    color_2 = data.get('color_2') or None

    if not 3 <= len(prompt) <= 300:
        return jsonify({'error': 'Prompt must be 3-300 characters'}), 400
    styles_cfg = {s['id']: s for s in current_app.config['SUPPORTED_STYLES']}
    if style not in styles_cfg:
        return jsonify({'error': 'Unknown style'}), 400
    if pattern and pattern not in {p['id'] for p in styles_cfg[style]['patterns']}:
        return jsonify({'error': 'Unknown pattern for this style'}), 400
    for c in (color_1, color_2):
        if c is not None and not (isinstance(c, str) and HEX_RE.match(c)):
            return jsonify({'error': 'Colours must be hex like #881337'}), 400
    try:
        seed = None if data.get('seed') in (None, '') else int(data['seed'])
        steps = int(data.get('num_inference_steps') or 1)
    except (TypeError, ValueError):
        return jsonify({'error': 'Seed and steps must be integers'}), 400
    if seed is not None and not 0 <= seed < 2**31:
        return jsonify({'error': 'Seed must be between 0 and 2147483647'}), 400
    steps = max(1, min(steps, current_app.config['MAX_STEPS']))
    exact_colours = data.get('exact_colours', True)
    if not isinstance(exact_colours, bool):
        return jsonify({'error': 'exact_colours must be true or false'}), 400
    try:
        reference = _decode_reference(data.get('reference_image'))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400

    gen = Generation(user_id=_user_id(), prompt=prompt, style=style, pattern=pattern,
                     color_1=color_1, color_2=color_2, seed=seed, steps=steps, status='processing',
                     variant=choose_variant(style), exact_colours=exact_colours)
    db.session.add(gen)
    db.session.commit()

    _dispatch(_run, gen, reference)
    return jsonify({'generation': gen.to_dict()}), 202


def _dispatch(job, gen, arg):
    """Run a job in the background (inline under tests: in-memory SQLite can't be shared with a thread)."""
    app = current_app._get_current_object()
    if app.config.get('SYNC_GENERATION'):
        job(app, gen.id, arg)
        db.session.refresh(gen)
    else:
        Thread(target=job, args=(app, gen.id, arg), daemon=True).start()


def _save_image(folder, image):
    """Store a result under an unguessable name and measure its seam. Returns (filename, seam score)."""
    filename = f'{uuid.uuid4().hex}.png'
    image.save(Path(folder) / filename, format='PNG')
    score = seam_score(image)
    return filename, (score if math.isfinite(score) else None)


def _run(app, generation_id, reference):
    with app.app_context():
        gen = db.session.get(Generation, generation_id)
        try:
            image, seed, meta = get_generator().generate(
                gen.prompt, gen.style, gen.pattern, gen.color_1, gen.color_2, gen.seed, gen.steps,
                app.config['IMAGE_SIZE'], reference, variant=gen.variant, exact_colours=bool(gen.exact_colours))
            gen.image_path, gen.seam_score = _save_image(app.config['UPLOAD_FOLDER'], image)
            gen.seed = seed
            gen.status = 'completed'
            gen.model_used = meta['model_used']
            gen.device = meta['device']
            gen.gen_time_ms = meta['gen_time_ms']
            gen.steps = meta['steps']
            gen.fallback = meta['fallback']
            gen.size = image.width
            if 'procedural' not in gen.model_used:
                _score_prompt(app, gen, image)
        except Exception:
            logger.exception('Generation %s failed', generation_id)
            gen.status = 'failed'
            gen.error_message = 'Generation failed. Please try again.'
        gen.completed_at = utcnow()
        db.session.commit()


def _score_prompt(app, gen, image):
    """CLIP prompt match, for AI-made images only."""
    if app.config.get('CLIP_SCORE'):
        gen.clip_score = clip_score(image, f'{gen.prompt}, {gen.style.replace("_", " ")} textile pattern')


def _owned(generation_id):
    """Users can only see their own generations (OWASP A01: no IDOR)."""
    return Generation.query.filter_by(id=generation_id, user_id=_user_id()).first()


@generation_bp.get('/status/<int:generation_id>')
@jwt_required()
@limiter.exempt
def status(generation_id):
    gen = _owned(generation_id)
    if not gen:
        return jsonify({'error': 'Not found'}), 404
    return jsonify({'generation': gen.to_dict()})


@generation_bp.get('/history')
@jwt_required()
def history():
    limit = min(max(request.args.get('limit', 12, type=int), 1), 50)
    offset = max(request.args.get('offset', 0, type=int), 0)
    mine = Generation.query.filter_by(user_id=_user_id())
    # id breaks created_at ties, so paging never repeats or skips a design
    rows = mine.order_by(Generation.created_at.desc(), Generation.id.desc()).limit(limit).offset(offset).all()
    return jsonify({'generations': [g.to_dict() for g in rows], 'total': mine.count()})


@generation_bp.delete('/generations/<int:generation_id>')
@jwt_required()
def delete_generation(generation_id):
    gen = _owned(generation_id)
    if not gen:
        return jsonify({'error': 'Not found'}), 404
    if gen.status == 'processing':
        return jsonify({'error': 'Wait for this generation to finish'}), 409
    if gen.image_path:
        (Path(current_app.config['UPLOAD_FOLDER']) / gen.image_path).unlink(missing_ok=True)
    db.session.delete(gen)
    db.session.commit()
    return '', 204


@generation_bp.get('/images/<name>')
@jwt_required()
@limiter.exempt
def image(name):
    if not IMAGE_NAME_RE.match(name):
        return jsonify({'error': 'Not found'}), 404
    if not Generation.query.filter_by(image_path=name, user_id=_user_id()).first():
        return jsonify({'error': 'Not found'}), 404
    resp = send_from_directory(current_app.config['UPLOAD_FOLDER'], name, mimetype='image/png')
    resp.headers['Cache-Control'] = 'private, max-age=3600'
    return resp


@generation_bp.get('/stats')
@jwt_required()
def stats():
    """Aggregate metrics computed from real generations (replaces hardcoded benchmarks)."""
    rows = (db.session.query(Generation.model_used, func.count(Generation.id), func.avg(Generation.gen_time_ms),
                             func.avg(Generation.seam_score))
            .filter(Generation.status == 'completed').group_by(Generation.model_used).all())
    return jsonify({'by_model': [
        {'model': m, 'count': n, 'avg_time_ms': round(t or 0), 'avg_seam_score': round(s, 3) if s else None}
        for m, n, t, s in rows]})


# ---------- feedback and learning -------------------------------------------------------

@generation_bp.post('/generations/<int:generation_id>/rating')
@jwt_required()
@limiter.limit('120 per minute')
def rate(generation_id):
    gen = _owned(generation_id)
    if not gen:
        return jsonify({'error': 'Not found'}), 404
    value = (request.get_json(silent=True) or {}).get('value')
    if value not in (1, -1, 0):
        return jsonify({'error': 'Rating must be 1, -1 or 0'}), 400
    if gen.status != 'completed':
        return jsonify({'error': 'Only finished generations can be rated'}), 409
    gen.rating = value or None
    db.session.commit()
    return jsonify({'generation': gen.to_dict()})


@generation_bp.get('/learning')
@jwt_required()
def learning():
    """What the bandit has learned from all users' ratings, per style."""
    styles = [s['id'] for s in current_app.config['SUPPORTED_STYLES']]
    return jsonify({'method': 'Thompson sampling over prompt design directions', 'styles': learning_stats(styles)})


# ---------- production tools ------------------------------------------------------------

def _owned_image(generation_id):
    gen = _owned(generation_id)
    if not gen or gen.status != 'completed' or not gen.image_path:
        return None, None
    path = Path(current_app.config['UPLOAD_FOLDER']) / gen.image_path
    if not path.is_file():
        return None, None
    return gen, Image.open(path).convert('RGB')


@generation_bp.get('/generations/<int:generation_id>/palette')
@jwt_required()
def palette(generation_id):
    gen, img = _owned_image(generation_id)
    if not gen:
        return jsonify({'error': 'Not found'}), 404
    k = min(max(request.args.get('k', 6, type=int), 2), 8)
    colours = textile_tools.extract_palette(img, k)
    significant = [c for c in colours if c['coverage'] >= 0.02]
    return jsonify({'colours': colours, 'screens': len(significant)})


@generation_bp.post('/generations/<int:generation_id>/colourway')
@jwt_required()
@limiter.limit('30 per minute')
def colourway(generation_id):
    gen, img = _owned_image(generation_id)
    if not gen:
        return jsonify({'error': 'Not found'}), 404
    colours = (request.get_json(silent=True) or {}).get('colours')
    if (not isinstance(colours, list) or not 2 <= len(colours) <= 8
            or not all(isinstance(c, str) and HEX_RE.match(c) for c in colours)):
        return jsonify({'error': 'Send 2-8 hex colours'}), 400
    start = time.perf_counter()
    out = textile_tools.recolour(img, colours)
    filename, score = _save_image(current_app.config['UPLOAD_FOLDER'], out)
    child = _child_of(gen, color_1=colours[0], color_2=colours[1], image_path=filename, status='completed',
                      completed_at=utcnow(), model_used='colourway', device='cpu',
                      gen_time_ms=int((time.perf_counter() - start) * 1000), seam_score=score, size=out.width)
    db.session.add(child)
    db.session.commit()
    return jsonify({'generation': child.to_dict()}), 201


@generation_bp.get('/generations/<int:generation_id>/export')
@jwt_required()
@limiter.limit('10 per minute')
def export(generation_id):
    gen, img = _owned_image(generation_id)
    if not gen:
        return jsonify({'error': 'Not found'}), 404
    layout = request.args.get('layout', 'block')
    width_cm = request.args.get('width_cm', 50, type=float)
    dpi = request.args.get('dpi', 150, type=int)
    if layout not in textile_tools.LAYOUTS or dpi not in (72, 150, 300) or not 10 <= width_cm <= 150:
        return jsonify({'error': 'Layout must be block/half_drop/half_brick/mirror, DPI 72/150/300, width 10-150 cm'}), 400
    try:
        panel = textile_tools.print_file(img, layout, width_cm, dpi)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    buf = io.BytesIO()
    panel.save(buf, format='PNG', dpi=(dpi, dpi))
    buf.seek(0)
    name = f'textile-{gen.id}-{layout}-{int(width_cm)}cm-{dpi}dpi.png'
    return send_file(buf, mimetype='image/png', as_attachment=True, download_name=name)


@generation_bp.post('/generations/<int:generation_id>/hd')
@jwt_required()
@limiter.limit('6 per minute')
def make_hd(generation_id):
    """HD x2 version for print (runs in the background like a generation)."""
    gen, img = _owned_image(generation_id)
    if not gen:
        return jsonify({'error': 'Not found'}), 404
    if img.width >= 1024:
        return jsonify({'error': 'This design is already HD'}), 409
    child = _child_of(gen, color_1=gen.color_1, color_2=gen.color_2, status='processing',
                      exact_colours=gen.exact_colours)
    db.session.add(child)
    db.session.commit()
    _dispatch(_run_hd, child, img)
    return jsonify({'generation': child.to_dict()}), 202


def _child_of(gen, **fields):
    """A new design derived from gen (colourway or HD): same owner, prompt, direction and provenance."""
    return Generation(user_id=gen.user_id, prompt=gen.prompt, style=gen.style, pattern=gen.pattern, seed=gen.seed,
                      steps=gen.steps, variant=gen.variant, parent_id=gen.id, fallback=gen.fallback, **fields)


def _run_hd(app, child_id, img):
    with app.app_context():
        child = db.session.get(Generation, child_id)
        try:
            big, meta = get_generator().upscale(img, child.prompt, child.style, child.pattern, child.seed, child.variant)
            if meta['ai'] and child.exact_colours and child.color_1 and child.color_2:
                big = textile_tools.lock_palette(big, child.color_1, child.color_2)
            child.image_path, child.seam_score = _save_image(app.config['UPLOAD_FOLDER'], big)
            child.status, child.size = 'completed', big.width
            child.model_used, child.device, child.gen_time_ms = meta['model_used'], meta['device'], meta['gen_time_ms']
            if meta['ai'] and not child.fallback:
                _score_prompt(app, child, big)
        except Exception:
            logger.exception('HD upscale %s failed', child_id)
            child.status = 'failed'
            child.error_message = 'HD upscale failed. Please try again.'
        child.completed_at = utcnow()
        db.session.commit()
