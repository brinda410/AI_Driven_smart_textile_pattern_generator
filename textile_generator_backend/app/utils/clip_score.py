"""CLIP score: how well an image matches its text prompt.

Uses an independent judge model (OpenAI CLIP ViT-B/32), not the text encoder the generator
was conditioned on. CLIPScore = 100 x max(cos(image embedding, text embedding), 0), as in
Hessel et al. 2021. For 512 px text-to-image output, about 30+ is a good match and below
about 20 is weak.
"""
import logging
import threading

logger = logging.getLogger(__name__)
CLIP_ID = 'openai/clip-vit-base-patch32'
_model = _processor = None
_lock = threading.Lock()


def _load():
    global _model, _processor
    if _model is None:
        from transformers import CLIPModel, CLIPProcessor
        _model = CLIPModel.from_pretrained(CLIP_ID).eval()
        _processor = CLIPProcessor.from_pretrained(CLIP_ID)
    return _model, _processor


def clip_score(image, text: str):
    """Returns the score, or None if the judge model is unavailable (e.g. offline first run)."""
    try:
        import torch
        with _lock:
            model, proc = _load()
            inputs = proc(text=[text], images=image.convert('RGB'), return_tensors='pt', padding=True, truncation=True)
            with torch.no_grad():
                out = model(**inputs)
            img = out.image_embeds / out.image_embeds.norm(dim=-1, keepdim=True)
            txt = out.text_embeds / out.text_embeds.norm(dim=-1, keepdim=True)
            return round(100 * max(float((img * txt).sum()), 0.0), 2)
    except Exception:
        logger.exception('CLIP score unavailable')
        return None
