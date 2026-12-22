"""API, security and metric tests. Run: python -m pytest -q"""
import base64
import io
import time
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from app import create_app, limiter
from app.models import db
from app.utils.generator import build_prompt, colour_name, set_seamless
from app.utils.metrics import seam_score

GOOD_PW = 'Indigo2026!'


@pytest.fixture
def client():
    app = create_app('testing')
    limiter.reset()
    with app.test_client() as c:
        yield c
    with app.app_context():
        db.drop_all()


def csrf(c):
    cookie = c.get_cookie('csrf_access_token')
    return {'X-CSRF-TOKEN': cookie.value} if cookie else {}


def signup_login(c, username='weaver', password=GOOD_PW):
    assert c.post('/api/register', json={'username': username, 'email': f'{username}@example.com',
                                         'password': password}).status_code == 201
    r = c.post('/api/login', json={'username': username, 'password': password})
    assert r.status_code == 200
    return r


def wait_done(c, gen_id):
    for _ in range(400):
        g = c.get(f'/api/status/{gen_id}').get_json()['generation']
        if g['status'] != 'processing':
            return g
        time.sleep(0.05)
    raise AssertionError('generation did not finish')


# --- authentication -----------------------------------------------------------

@pytest.mark.parametrize('pw', ['short1A', 'alllowercase1', 'NoDigitsHere', 'weaverPass1'])
def test_weak_passwords_rejected(client, pw):
    r = client.post('/api/register', json={'username': 'weaver', 'email': 'w@example.com', 'password': pw})
    assert r.status_code == 400


def test_duplicate_user_rejected(client):
    signup_login(client)
    r = client.post('/api/register', json={'username': 'weaver', 'email': 'x@example.com', 'password': GOOD_PW})
    assert r.status_code == 409


def test_login_sets_httponly_cookie_and_no_token_in_body(client):
    r = signup_login(client)
    assert 'access_token' not in r.get_json()
    set_cookie = ' '.join(r.headers.getlist('Set-Cookie'))
    assert 'access_token_cookie=' in set_cookie and 'HttpOnly' in set_cookie and 'SameSite=Strict' in set_cookie
    assert client.get('/api/me').get_json()['user']['username'] == 'weaver'


def test_wrong_password_gives_generic_error(client):
    signup_login(client)
    r1 = client.post('/api/login', json={'username': 'weaver', 'password': 'Wrong12345'})
    r2 = client.post('/api/login', json={'username': 'nobody', 'password': 'Wrong12345'})
    assert r1.status_code == r2.status_code == 401
    assert r1.get_json() == r2.get_json()  # no username enumeration


def test_account_locks_after_five_failures(client):
    signup_login(client)
    for _ in range(5):
        client.post('/api/login', json={'username': 'weaver', 'password': 'Wrong12345'})
    r = client.post('/api/login', json={'username': 'weaver', 'password': GOOD_PW})
    assert r.status_code == 429


def test_logout_revokes_token(client):
    signup_login(client)
    assert client.post('/api/logout', headers=csrf(client)).status_code == 200
    assert client.get('/api/me').status_code == 401


def test_post_without_csrf_header_is_rejected(client):
    signup_login(client)
    r = client.post('/api/generate', json={'prompt': 'lotus flowers', 'style': 'batik'})
    assert r.status_code == 401


# --- generation & access control -------------------------------------------------

def test_generate_requires_login(client):
    assert client.post('/api/generate', json={'prompt': 'lotus', 'style': 'batik'}).status_code == 401


@pytest.mark.parametrize('body', [
    {'prompt': 'ab', 'style': 'batik'},
    {'prompt': 'lotus', 'style': 'tartan'},
    {'prompt': 'lotus', 'style': 'batik', 'pattern': 'leheriya'},
    {'prompt': 'lotus', 'style': 'batik', 'color_1': 'red; drop table'},
    {'prompt': 'lotus', 'style': 'batik', 'reference_image': 'data:text/html;base64,PHNjcmlwdD4='},
    {'prompt': 'lotus', 'style': 'batik', 'reference_image': 'data:image/png;base64,bm90IGFuIGltYWdl'},
])
def test_generate_validates_input(client, body):
    signup_login(client)
    assert client.post('/api/generate', json=body, headers=csrf(client)).status_code == 400


def test_generate_end_to_end_records_real_metrics(client):
    signup_login(client)
    buf = io.BytesIO()
    Image.new('RGB', (32, 32), (128, 20, 40)).save(buf, format='PNG')
    ref = 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()
    r = client.post('/api/generate', headers=csrf(client), json={
        'prompt': 'lotus flowers', 'style': 'bandhani', 'pattern': 'mandala',
        'color_1': '#881337', 'color_2': '#F59E0B', 'seed': 7, 'reference_image': ref})
    assert r.status_code == 202
    g = wait_done(client, r.get_json()['generation']['id'])
    assert g['status'] == 'completed'
    assert g['model_used'] == 'procedural (non-ML fallback)'  # labelled honestly
    assert g['seed'] == 7 and g['gen_time_ms'] >= 0 and g['seam_score'] is not None
    img = client.get(g['image_url'])
    assert img.status_code == 200 and img.mimetype == 'image/png'
    stats = client.get('/api/stats').get_json()['by_model']
    assert stats[0]['count'] == 1


def test_users_cannot_see_each_others_generations(client):
    signup_login(client, 'alice')
    r = client.post('/api/generate', headers=csrf(client), json={'prompt': 'lotus', 'style': 'ikat'})
    g = wait_done(client, r.get_json()['generation']['id'])
    client.post('/api/logout', headers=csrf(client))
    signup_login(client, 'mallory')
    assert client.get(f"/api/status/{g['id']}").status_code == 404
    assert client.get(g['image_url']).status_code == 404
    assert client.get('/api/history').get_json()['generations'] == []


def test_history_reports_the_total_and_pages_through_every_design(client):
    from app.models import Generation, User
    signup_login(client, 'prolific')
    with client.application.app_context():
        uid = User.query.filter_by(username='prolific').one().id
        db.session.add_all([Generation(user_id=uid, prompt=f'design {i}', style='ikat', status='completed')
                            for i in range(57)])
        db.session.commit()
    seen, offset = [], 0
    while True:
        data = client.get(f'/api/history?limit=20&offset={offset}').get_json()
        assert data['total'] == 57
        if not data['generations']:
            break
        seen += [g['id'] for g in data['generations']]
        offset += len(data['generations'])
    assert len(seen) == len(set(seen)) == 57
    assert seen == sorted(seen, reverse=True)  # newest first


def test_delete_removes_record_and_image_for_owner_only(client):
    signup_login(client, 'alice')
    r = client.post('/api/generate', headers=csrf(client), json={'prompt': 'lotus', 'style': 'batik'})
    g = wait_done(client, r.get_json()['generation']['id'])
    alice_csrf = csrf(client)
    client.post('/api/logout', headers=alice_csrf)
    signup_login(client, 'mallory')
    assert client.delete(f"/api/generations/{g['id']}", headers=csrf(client)).status_code == 404
    client.post('/api/logout', headers=csrf(client))
    client.post('/api/login', json={'username': 'alice', 'password': GOOD_PW})
    assert client.delete(f"/api/generations/{g['id']}").status_code == 401  # no CSRF header
    assert client.delete(f"/api/generations/{g['id']}", headers=csrf(client)).status_code == 204
    assert client.get(f"/api/status/{g['id']}").status_code == 404
    assert client.get(g['image_url']).status_code == 404


def test_image_route_blocks_path_traversal(client):
    signup_login(client)
    assert client.get('/api/images/..%2f..%2fconfig.py').status_code == 404


# --- hardening ------------------------------------------------------------------

def test_security_headers_present(client):
    h = client.get('/api/styles').headers
    assert h['X-Content-Type-Options'] == 'nosniff'
    assert h['X-Frame-Options'] == 'DENY'
    assert "frame-ancestors 'none'" in h['Content-Security-Policy']


def test_errors_do_not_leak_internals(client):
    r = client.get('/api/does-not-exist')
    assert r.status_code == 404 and 'Traceback' not in r.get_data(as_text=True)


def test_login_is_rate_limited(client):
    codes = [client.post('/api/login', json={'username': 'x', 'password': 'y'}).status_code for _ in range(12)]
    assert 429 in codes


def _login_codes(c, ip, n=11):
    return [c.post('/api/login', json={'username': 'x', 'password': 'y'},
                   headers={'X-Forwarded-For': ip}).status_code for _ in range(n)]


def test_behind_proxy_rate_limits_are_per_visitor(monkeypatch):
    """On Render/Spaces all traffic comes from the proxy: limits must follow X-Forwarded-For."""
    monkeypatch.setenv('TRUSTED_PROXIES', '1')
    app = create_app('testing')
    limiter.reset()
    with app.test_client() as c:
        assert 429 in _login_codes(c, '203.0.113.7')          # one visitor hits the limit
        assert 429 not in _login_codes(c, '198.51.100.9', 3)  # another visitor is unaffected
    with app.app_context():
        db.drop_all()


def test_forwarded_ip_is_ignored_without_trusted_proxy(client):
    """Without TRUSTED_PROXIES a client cannot dodge the limit by faking X-Forwarded-For."""
    codes = [client.post('/api/login', json={'username': 'x', 'password': 'y'},
                         headers={'X-Forwarded-For': f'10.0.0.{i}'}).status_code for i in range(12)]
    assert 429 in codes


def test_cors_only_allows_frontend_origin(client):
    ok = client.get('/api/styles', headers={'Origin': 'http://localhost:5173'})
    bad = client.get('/api/styles', headers={'Origin': 'https://evil.example'})
    assert ok.headers.get('Access-Control-Allow-Origin') == 'http://localhost:5173'
    assert 'Access-Control-Allow-Origin' not in bad.headers


# --- ML components --------------------------------------------------------------

def test_seam_score_separates_seamless_from_seamed_tiles():
    x = np.linspace(0, 2 * np.pi, 128, endpoint=False)
    periodic = (127 + 120 * np.sin(x)[None, :] * np.cos(x)[:, None]).astype(np.uint8)
    seamless = Image.fromarray(np.stack([periodic] * 3, -1))
    ramp = np.tile(np.linspace(0, 255, 128), (128, 1)).astype(np.uint8)
    seamed = Image.fromarray(np.stack([ramp] * 3, -1))
    assert seam_score(seamless) < 1.5
    assert seam_score(seamed) > 10


def test_circular_padding_makes_convolution_wrap_around():
    import torch
    conv = torch.nn.Conv2d(1, 1, 3, padding=1, bias=False)
    torch.nn.init.ones_(conv.weight)
    x = torch.zeros(1, 1, 8, 8)
    x[0, 0, :, 0] = 1  # a line on the left edge
    assert conv(x)[0, 0, 4, 7].item() == 0  # zero padding: right edge never sees it
    assert set_seamless(torch.nn.Sequential(conv)) == 1
    assert conv(x)[0, 0, 4, 7].item() == 3  # circular: right edge sees the left edge


def test_prompt_builder_uses_colour_words_not_hex():
    p = build_prompt('lotus', 'batik', 'crackle', '#881337', '#F59E0B')
    assert '#' not in p and 'maroon' in p and 'amber' in p and 'crackle' in p
    assert colour_name('#3c288c') == 'indigo'


# --- production tools: colour separation, colourways, print-ready repeats -------

def _make_generation(c):
    signup_login(c)
    r = c.post('/api/generate', json={'prompt': 'peacock feathers', 'style': 'paisley',
                                      'color_1': '#1e3a8a', 'color_2': '#f59e0b'}, headers=csrf(c))
    return wait_done(c, r.get_json()['generation']['id'])


def test_palette_reports_colours_with_coverage_summing_to_one(client):
    g = _make_generation(client)
    data = client.get(f'/api/generations/{g["id"]}/palette?k=5').get_json()
    assert 2 <= len(data['colours']) <= 5 and 1 <= data['screens'] <= 5
    assert abs(sum(c['coverage'] for c in data['colours']) - 1) < 0.01
    assert all(c['hex'].startswith('#') and len(c['hex']) == 7 for c in data['colours'])


def test_colourway_creates_a_recoloured_child_owned_by_the_user(client):
    g = _make_generation(client)
    palette = ['#0f172a', '#14b8a6', '#fde68a']
    assert client.post(f'/api/generations/{g["id"]}/colourway', json={'colours': palette}).status_code == 401  # CSRF
    r = client.post(f'/api/generations/{g["id"]}/colourway', json={'colours': palette}, headers=csrf(client))
    assert r.status_code == 201
    child = r.get_json()['generation']
    assert child['parent_id'] == g['id'] and child['model_used'] == 'colourway'
    img = Image.open(io.BytesIO(client.get(child['image_url']).data)).convert('RGB')
    new_colours = {tuple(int(h[i:i + 2], 16) for i in (1, 3, 5)) for h in palette}
    dominant = [tuple(int(c['hex'][i:i + 2], 16) for i in (1, 3, 5))
                for c in client.get(f'/api/generations/{child["id"]}/palette?k=4').get_json()['colours']
                if c['coverage'] >= 0.1]
    # every major ink of the colourway (>=10% coverage) is close to one of the requested colours
    assert all(min(sum((a - b) ** 2 for a, b in zip(d, n)) for n in new_colours) < 60 ** 2 for d in dominant)
    assert img.size == (512, 512)


@pytest.mark.parametrize('body', [{'colours': ['#fff']}, {'colours': ['#000000']}, {'colours': 'red'},
                                  {'colours': ['#000000', 'javascript:1']}])
def test_colourway_validates_input(client, body):
    g = _make_generation(client)
    assert client.post(f'/api/generations/{g["id"]}/colourway', json=body, headers=csrf(client)).status_code == 400


@pytest.mark.parametrize('layout', ['block', 'half_drop', 'half_brick', 'mirror'])
def test_export_is_print_ready_at_requested_size_and_dpi(client, layout):
    g = _make_generation(client)
    r = client.get(f'/api/generations/{g["id"]}/export?layout={layout}&width_cm=20&dpi=150')
    assert r.status_code == 200 and 'attachment' in r.headers['Content-Disposition']
    img = Image.open(io.BytesIO(r.data))
    assert img.size == (round(20 / 2.54 * 150),) * 2
    assert round(img.info['dpi'][0]) == 150


@pytest.mark.parametrize('query', ['layout=spiral', 'dpi=600', 'width_cm=500', 'width_cm=150&dpi=300'])
def test_export_rejects_bad_or_oversized_requests(client, query):
    g = _make_generation(client)
    assert client.get(f'/api/generations/{g["id"]}/export?{query}').status_code == 400


@pytest.mark.parametrize('layout', ['block', 'half_drop', 'half_brick', 'mirror'])
def test_print_file_never_builds_a_canvas_bigger_than_the_panel(monkeypatch, layout):
    """A 50 cm / 300 DPI panel is 5906 px. Building a larger repeat first and cropping it
    (9450 px, ~270 MB) ran a 512 MB server out of memory."""
    from app.utils import textile_tools
    sizes = []
    real_new = Image.new

    def spy(mode, size, *a, **k):
        sizes.append(size)
        return real_new(mode, size, *a, **k)
    monkeypatch.setattr(textile_tools.Image, 'new', spy)
    tile = real_new('RGB', (64, 64), 'white')
    panel = textile_tools.print_file(tile, layout, 50, 72)
    assert panel.size == (1417, 1417)
    assert max(w * h for w, h in sizes) <= 1417 * 1417


@pytest.mark.parametrize('layout', ['block', 'half_drop', 'half_brick', 'mirror'])
def test_print_file_matches_the_repeat_it_crops_from(layout):
    from app.utils.textile_tools import print_file, repeat_tile, wrap_resize
    rng = np.random.default_rng(1)
    tile = Image.fromarray((rng.random((32, 48, 3)) * 255).astype('uint8')).resize((48, 48))
    panel = print_file(tile, layout, 20, 72)
    rep = wrap_resize(tile, round(16 / 2.54 * 72))
    n = panel.width // rep.width + 2
    expected = repeat_tile(rep, layout, n, n).crop((0, 0, panel.width, panel.height))
    assert np.array_equal(np.asarray(panel), np.asarray(expected))


def test_tools_are_owner_only(client):
    g = _make_generation(client)
    client.post('/api/logout', headers=csrf(client))
    signup_login(client, 'intruder')
    for url in (f'/api/generations/{g["id"]}/palette', f'/api/generations/{g["id"]}/export'):
        assert client.get(url).status_code == 404
    assert client.post(f'/api/generations/{g["id"]}/colourway', json={'colours': ['#000000', '#ffffff']},
                       headers=csrf(client)).status_code == 404


def test_half_drop_repeat_shifts_alternate_columns_by_half_a_tile():
    from app.utils.textile_tools import repeat_tile
    tile = Image.new('RGB', (4, 4), 'white')
    tile.putpixel((0, 0), (255, 0, 0))
    out = repeat_tile(tile, 'half_drop', 2, 2)
    assert out.getpixel((0, 0)) == (255, 0, 0)  # column 0: no drop
    assert out.getpixel((4, 2)) == (255, 0, 0)  # column 1: dropped by half the tile height
    assert out.getpixel((4, 0)) != (255, 0, 0)


# --- learning from feedback --------------------------------------------------------

def test_rating_validates_and_is_owner_only(client):
    g = _make_generation(client)
    url = f'/api/generations/{g["id"]}/rating'
    assert client.post(url, json={'value': 5}, headers=csrf(client)).status_code == 400
    r = client.post(url, json={'value': 1}, headers=csrf(client))
    assert r.status_code == 200 and r.get_json()['generation']['rating'] == 1
    assert g['variant'] in ('heritage', 'luxury', 'contemporary', 'botanical', 'dense')
    client.post('/api/logout', headers=csrf(client))
    signup_login(client, 'intruder')
    assert client.post(url, json={'value': -1}, headers=csrf(client)).status_code == 404


def test_bandit_learns_to_prefer_the_liked_design_direction(client):
    """Simulate users who like 'botanical' and dislike everything else: after feedback,
    Thompson sampling should choose 'botanical' far more often than chance (1 in 5)."""
    from app.models import Generation, User
    from app.utils.learning import VARIANTS, choose_variant, learning_stats
    with client.application.app_context():
        u = User(username='sim', email='sim@example.com')
        u.set_password(GOOD_PW)
        db.session.add(u)
        db.session.commit()
        for v in VARIANTS:
            for i in range(12):
                liked = v == 'botanical' and i < 10 or v != 'botanical' and i < 2
                db.session.add(Generation(user_id=u.id, prompt='x', style='batik', status='completed',
                                          variant=v, rating=1 if liked else -1))
        db.session.commit()
        rng = np.random.default_rng(0)
        picks = [choose_variant('batik', rng) for _ in range(300)]
        assert picks.count('botanical') / len(picks) > 0.9
        # an untouched style still explores every direction
        explore = {choose_variant('ikat', rng) for _ in range(300)}
        assert explore == set(VARIANTS)
        stats = {s['style']: s for s in learning_stats(['batik'])}
        assert stats['batik']['best'] == 'botanical' and stats['batik']['ratings'] == 60


def test_learning_endpoint_requires_login(client):
    assert client.get('/api/learning').status_code == 401
    signup_login(client)
    data = client.get('/api/learning').get_json()
    assert len(data['styles']) == 5 and 'Thompson' in data['method']


# --- colour accuracy and HD ---------------------------------------------------------

def test_palette_lock_puts_the_requested_colours_into_the_design():
    from app.utils.textile_tools import colour_error, lock_palette
    rng = np.random.default_rng(1)
    blocks = (rng.random((8, 8, 1)) > 0.5) * np.array([40, 160, 90]) + 30  # a green two-tone motif grid
    img = Image.fromarray(blocks.astype(np.uint8)).resize((128, 128), Image.Resampling.NEAREST)
    wanted = ['#7f1d1d', '#fbbf24']
    before, after = colour_error(img, wanted), colour_error(lock_palette(img, *wanted), wanted)
    assert before > 30 and after < 8  # Delta-E: different colour -> same colour


def test_generate_rejects_non_boolean_exact_colours(client):
    signup_login(client)
    r = client.post('/api/generate', json={'prompt': 'lotus', 'style': 'batik', 'exact_colours': 'yes'},
                    headers=csrf(client))
    assert r.status_code == 400


def test_hd_doubles_resolution_and_stays_seamless(client):
    g = _make_generation(client)
    r = client.post(f'/api/generations/{g["id"]}/hd', headers=csrf(client))
    assert r.status_code == 202
    hd = wait_done(client, r.get_json()['generation']['id'])
    assert hd['status'] == 'completed' and hd['size'] == 1024 and hd['parent_id'] == g['id']
    assert Image.open(io.BytesIO(client.get(hd['image_url']).data)).size == (1024, 1024)
    assert hd['seam_score'] < 1.5
    assert client.post(f'/api/generations/{hd["id"]}/hd', headers=csrf(client)).status_code == 409


def test_demo_login_is_off_by_default(client):
    assert client.post('/api/demo').status_code == 404
    assert client.get('/api/health').get_json()['demo_login'] is False


def test_demo_login_creates_a_private_guest_session(client):
    client.application.config['DEMO_LOGIN'] = True
    r = client.post('/api/demo')
    assert r.status_code == 201
    name = r.get_json()['user']['username']
    assert name.startswith('guest_')
    assert client.get('/api/me').get_json()['user']['username'] == name
    other = client.application.test_client()
    assert other.post('/api/demo').get_json()['user']['username'] != name  # each visitor gets their own account


def test_embedding_host_is_opt_in(monkeypatch):
    plain = create_app('testing').test_client().get('/api/health')
    assert plain.headers['X-Frame-Options'] == 'DENY'
    monkeypatch.setenv('FRAME_ANCESTORS', 'https://huggingface.co')
    r = create_app('testing').test_client().get('/api/health')
    assert 'X-Frame-Options' not in r.headers
    assert "frame-ancestors https://huggingface.co;" in r.headers['Content-Security-Policy']


def _busy_tile(seed=3, size=256):
    rng = np.random.default_rng(seed)
    base = rng.random((size // 8, size // 8, 3)) * 255
    img = Image.fromarray(base.astype(np.uint8)).resize((size, size), Image.BICUBIC)
    a = np.asarray(img, dtype=np.float32)
    a[:, : size // 2] += 60  # hard step: a visible seam where the tile wraps
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def test_seam_repair_removes_a_visible_seam():
    from app.utils.seamless import make_seamless
    tile = _busy_tile()
    assert seam_score(tile) > 1.5
    fixed = make_seamless(tile)
    assert fixed.size == tile.size
    assert seam_score(fixed) < 1.2


def test_cloudflare_backend_generates_repairs_and_locks_colours(monkeypatch):
    from app.utils import cloud_ai
    from app.utils.generator import TextileGenerator
    calls = []
    def fake(prompt, model, steps=4, timeout=90):
        calls.append(prompt)
        return _busy_tile(size=1024)
    monkeypatch.setattr(cloud_ai, 'text_to_image', fake)
    monkeypatch.setenv('CF_ACCOUNT_ID', 'a' * 32)
    monkeypatch.setenv('CF_API_TOKEN', 'test-token')
    gen = TextileGenerator(backend='cloudflare')
    img, seed, meta = gen.generate('lotus and peacocks', 'paisley', color_1='#3b0764', color_2='#fde68a',
                                   exact_colours=True)
    assert img.size == (512, 512)
    assert 'lotus and peacocks' in calls[0] and 'paisley' in calls[0]
    assert meta['model_used'] == 'flux-1-schnell (Cloudflare) + seam repair + colour lock'
    assert seam_score(img) < 1.2
    assert gen.info()['model_loaded'] is True and gen.info()['backend'] == 'cloudflare'


def test_cloudflare_failure_falls_back_and_says_so(monkeypatch):
    from app.utils import cloud_ai
    from app.utils.generator import TextileGenerator
    def broken(*a, **k):
        raise cloud_ai.CloudAIError('Cloudflare AI HTTP 429: daily allowance used')
    monkeypatch.setattr(cloud_ai, 'text_to_image', broken)
    gen = TextileGenerator(backend='cloudflare')
    img, _, meta = gen.generate('dots', 'bandhani', color_1='#7f1d1d', color_2='#fbbf24')
    assert meta['model_used'] == 'procedural (non-ML fallback)'
    assert meta['fallback'] is True  # the AI was meant to run: the customer is told
    assert '429' in gen.info()['load_error']


def test_lite_renderer_by_design_is_not_reported_as_a_fallback():
    from app.utils.generator import TextileGenerator
    _, _, meta = TextileGenerator(backend='procedural').generate('dots', 'bandhani')
    assert meta['fallback'] is False


def test_designs_say_what_kind_they_are(client):
    g = _make_generation(client)
    assert g['kind'] == 'original' and g['fallback'] is False
    cw = client.post(f'/api/generations/{g["id"]}/colourway', json={'colours': ['#172554', '#e0e7ff']},
                     headers=csrf(client)).get_json()['generation']
    hd = client.post(f'/api/generations/{g["id"]}/hd', headers=csrf(client)).get_json()['generation']
    assert cw['kind'] == 'colourway' and hd['kind'] == 'hd'


def test_cloudflare_false_safety_flag_retries_without_colour_words(monkeypatch):
    from app.utils import cloud_ai
    from app.utils.generator import TextileGenerator
    prompts = []
    def picky(prompt, model, steps=4, timeout=90):
        prompts.append(prompt)
        if 'colours' in prompt:
            raise cloud_ai.FilteredPrompt('Cloudflare AI safety filter: NSFW')
        return _busy_tile(size=512)
    monkeypatch.setattr(cloud_ai, 'text_to_image', picky)
    gen = TextileGenerator(backend='cloudflare')
    img, _, meta = gen.generate('dotted festive dupatta', 'bandhani', color_1='#7f1d1d', color_2='#fbbf24',
                                exact_colours=True)
    assert len(prompts) == 2 and 'colours' not in prompts[1]
    assert meta['model_used'].startswith('flux-1-schnell (Cloudflare)')


def test_cloudflare_random_safety_flags_are_retried(monkeypatch):
    """The hosted filter is random: the same harmless prompt can be blocked twice, then pass."""
    from app.utils import cloud_ai
    from app.utils.generator import TextileGenerator
    prompts = []
    def flaky(prompt, model, steps=4, timeout=90):
        prompts.append(prompt)
        if len(prompts) <= 3:
            raise cloud_ai.FilteredPrompt('Cloudflare AI safety filter: NSFW')
        return _busy_tile(size=512)
    monkeypatch.setattr(cloud_ai, 'text_to_image', flaky)
    gen = TextileGenerator(backend='cloudflare')
    _, _, meta = gen.generate('concentric dot mandalas', 'bandhani', 'mandala', '#7f1d1d', '#fbbf24',
                              variant='heritage', exact_colours=True)
    assert len(prompts) == 4 and meta['model_used'].startswith('flux-1-schnell (Cloudflare)')
    assert all('heritage' in p or 'museum' in p for p in prompts)  # direction kept, so ratings stay honest


def test_cloudflare_always_filtered_falls_back_honestly(monkeypatch):
    from app.utils import cloud_ai
    from app.utils.generator import TextileGenerator
    calls = []
    def blocked(prompt, model, steps=4, timeout=90):
        calls.append(prompt)
        raise cloud_ai.FilteredPrompt('Cloudflare AI safety filter: NSFW')
    monkeypatch.setattr(cloud_ai, 'text_to_image', blocked)
    gen = TextileGenerator(backend='cloudflare')
    _, _, meta = gen.generate('concentric dot mandalas', 'bandhani', 'mandala', '#7f1d1d', '#fbbf24')
    assert len(calls) == 5 and meta['model_used'] == 'procedural (non-ML fallback)'


def test_research_helpers_match_app():
    """research/seamless_utils.py (used on Kaggle) must behave exactly like the app's helpers."""
    import importlib.util
    import torch.nn as nn
    from app.utils.generator import set_seamless as app_set
    from app.utils.metrics import seam_score as app_seam
    spec = importlib.util.spec_from_file_location(
        'seamless_utils', Path(__file__).resolve().parents[2] / 'research' / 'seamless_utils.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    for img in (_busy_tile(), Image.new('RGB', (64, 64), 'red')):
        assert mod.seam_score(img) == app_seam(img)
    a, b = nn.Sequential(nn.Conv2d(3, 3, 3), nn.Conv2d(3, 3, 3)), nn.Sequential(nn.Conv2d(3, 3, 3), nn.Conv2d(3, 3, 3))
    assert mod.set_seamless(a) == app_set(b) == 2
    assert all(m.padding_mode == 'circular' for m in a) and all(m.padding_mode == 'circular' for m in b)
