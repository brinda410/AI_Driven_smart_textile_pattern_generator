"""API, security and metric tests. Run: python -m pytest -q"""
import base64
import io
import time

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
    for _ in range(100):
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
