"""Text-to-image on Cloudflare Workers AI (free daily allowance, runs on Cloudflare's GPUs).

Used when GENERATOR_BACKEND=cloudflare, so a small free server (512 MB) can still produce real AI
designs. Needs CF_ACCOUNT_ID and CF_API_TOKEN (a token with Workers AI permission)."""
import base64
import io
import json
import os
import urllib.error
import urllib.request

from PIL import Image

DEFAULT_MODEL = '@cf/black-forest-labs/flux-1-schnell'


class CloudAIError(RuntimeError):
    pass


class FilteredPrompt(CloudAIError):
    """Cloudflare's safety filter rejected the prompt. It sometimes flags harmless colour words
    (e.g. "maroon and saffron colours"), so callers retry without them."""


def configured() -> bool:
    return bool(os.getenv('CF_ACCOUNT_ID') and os.getenv('CF_API_TOKEN'))


def text_to_image(prompt: str, model: str = DEFAULT_MODEL, steps: int = 4, timeout: int = 90) -> Image.Image:
    account, token = os.getenv('CF_ACCOUNT_ID', '').strip(), os.getenv('CF_API_TOKEN', '').strip()
    if not (account and token):
        raise CloudAIError('CF_ACCOUNT_ID and CF_API_TOKEN are not set')
    req = urllib.request.Request(
        f'https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/{model}',
        data=json.dumps({'prompt': prompt[:2048], 'steps': max(1, min(8, steps))}).encode(),
        headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'}, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            ctype, body = resp.headers.get('Content-Type', ''), resp.read()
    except urllib.error.HTTPError as e:
        detail = e.read()[:300].decode('utf-8', 'replace')
        if 'NSFW' in detail:
            raise FilteredPrompt(f'Cloudflare AI safety filter: {detail}') from None
        raise CloudAIError(f'Cloudflare AI HTTP {e.code}: {detail}') from None
    except urllib.error.URLError as e:
        raise CloudAIError(f'Cloudflare AI unreachable: {e.reason}') from None
    if ctype.startswith('image/'):
        return Image.open(io.BytesIO(body)).convert('RGB')
    data = json.loads(body).get('result') or {}
    if 'image' not in data:
        raise CloudAIError('Cloudflare AI returned no image')
    return Image.open(io.BytesIO(base64.b64decode(data['image']))).convert('RGB')
