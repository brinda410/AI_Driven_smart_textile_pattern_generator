"""Seamless textile generation with a locally run diffusion model.

Model: Stable Diffusion Turbo (adversarial diffusion distillation, 1-4 steps),
run on this machine with diffusers. No third-party image API is called.

Seamless tiling: every Conv2d in the UNet and the VAE is switched to circular
padding, so the network treats the canvas as a torus. The left edge "sees" the
right edge during denoising and decoding, which is what makes the tile repeat
without a visible seam. `evaluate.py` measures this with circular padding on/off.
"""
import logging
import threading
import time
from typing import Optional

import numpy as np
from PIL import Image

from app.utils.learning import VARIANTS
from app.utils.procedural import render_procedural

logger = logging.getLogger(__name__)

STYLE_PROMPTS = {
    'bandhani': 'traditional Indian bandhani tie-dye, intricate tiny circular dot motifs, Gujarat Rajasthan craft',
    'batik': 'wax-resist batik textile, crackle dye veins, organic resist-dyed motifs',
    'ikat': 'resist-dyed ikat woven textile, geometric motifs with blurred feathered edges',
    'block_print': 'hand-carved wooden block print textile, stamped Jaipuri floral buta motifs',
    'paisley': 'ornate Kashmiri paisley kalka teardrop motifs, swirling floral buta',
}
PATTERN_PROMPTS = {
    'leheriya': 'diagonal wavy stripes', 'shikari': 'animal and hunting motifs', 'mothra': 'small circular dot clusters',
    'rajasthani_tie': 'classic Rajasthani tie-dye grid', 'mandala': 'circular mandala medallions',
    'geometric_batik': 'angular geometric shapes', 'floral_batik': 'botanical flowers and leaves',
    'traditional_batik': 'classic Javanese motifs', 'wax_resist': 'bold contemporary wax resist shapes',
    'crackle': 'fine crackle texture', 'striped_ikat': 'vertical striped bands', 'diamond_ikat': 'diamond lattice',
    'blurred_motif': 'soft blurred motif edges', 'traditional_ikat': 'classic ikat arrowheads',
    'woven_pattern': 'visible warp and weft threads', 'jaipuri_floral': 'delicate leaf stems and buds',
    'ajrakh_star': 'Ajrakh geometric stars', 'buta_stamp': 'repeating floral buta', 'geometric_lattice': 'interlocking jaal lattice',
    'royal_paisley': 'grand paisley filled with blossoms', 'floral_buta': 'curling paisley bouquets',
    'zardozi_swirl': 'golden swirling flourishes',
}
NAMED_COLOURS = {
    'black': (20, 20, 20), 'white': (245, 245, 245), 'grey': (128, 128, 128), 'red': (200, 30, 30),
    'maroon': (128, 20, 40), 'crimson': (180, 20, 60), 'pink': (236, 72, 153), 'magenta': (200, 30, 160),
    'orange': (240, 130, 30), 'amber': (245, 158, 11), 'saffron': (244, 180, 40), 'yellow': (240, 220, 40),
    'mustard': (200, 160, 40), 'olive': (110, 120, 40), 'green': (40, 150, 60), 'emerald': (16, 150, 110),
    'teal': (20, 130, 130), 'turquoise': (60, 200, 200), 'sky blue': (110, 180, 240), 'blue': (40, 80, 200),
    'indigo': (60, 40, 140), 'navy': (20, 30, 90), 'purple': (120, 50, 160), 'lavender': (180, 160, 230),
    'brown': (120, 70, 30), 'beige': (225, 205, 170), 'gold': (212, 175, 55), 'cream': (250, 240, 215),
}


def colour_name(hex_colour: Optional[str]) -> Optional[str]:
    """Diffusion models understand colour words, not hex codes."""
    if not hex_colour:
        return None
    rgb = np.array([int(hex_colour[i:i + 2], 16) for i in (1, 3, 5)])
    return min(NAMED_COLOURS, key=lambda n: np.sum((np.array(NAMED_COLOURS[n]) - rgb) ** 2))


def build_prompt(prompt, style, pattern=None, color_1=None, color_2=None, variant=None) -> str:
    parts = [prompt, STYLE_PROMPTS.get(style, 'traditional textile'), PATTERN_PROMPTS.get(pattern or '', ''),
             VARIANTS.get(variant or '', '')]
    colours = [c for c in (colour_name(color_1), colour_name(color_2)) if c]
    if colours:
        parts.append(' and '.join(colours) + ' colour palette')
    parts.append('flat top-down printed fabric swatch, seamless repeating textile design, sharp focus, highly detailed')
    return ', '.join(p for p in parts if p)


def set_seamless(module, enabled: bool = True) -> int:
    """Switch every Conv2d in `module` to circular (toroidal) padding. Returns the count."""
    import torch.nn as nn
    count = 0
    for m in module.modules():
        if isinstance(m, nn.Conv2d):
            m.padding_mode = 'circular' if enabled else 'zeros'
            count += 1
    return count


class TextileGenerator:
    def __init__(self, model_id: str = 'stabilityai/sd-turbo', backend: str = 'diffusion'):
        self.model_id = model_id
        self.backend = backend
        self.device = 'cpu'
        self.txt2img = None
        self.img2img = None
        self.load_error = None
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self.txt2img is not None

    def info(self) -> dict:
        return {'backend': self.backend, 'model_id': self.model_id if self.backend == 'diffusion' else None,
                'model_loaded': self.loaded, 'device': self.device, 'load_error': self.load_error}

    def load(self):
        if self.loaded or self.backend != 'diffusion':
            return
        import torch
        from diffusers import AutoPipelineForImage2Image, AutoPipelineForText2Image

        self.device = 'cuda' if torch.cuda.is_available() else 'cpu'
        dtype = torch.float16 if self.device == 'cuda' else torch.float32
        logger.info('Loading %s on %s ...', self.model_id, self.device)
        pipe = AutoPipelineForText2Image.from_pretrained(self.model_id, torch_dtype=dtype, variant='fp16')
        pipe.to(self.device)
        pipe.set_progress_bar_config(disable=True)
        n = set_seamless(pipe.unet) + set_seamless(pipe.vae)
        logger.info('Circular padding enabled on %d Conv2d layers (UNet + VAE)', n)
        self.txt2img = pipe
        self.img2img = AutoPipelineForImage2Image.from_pipe(pipe)

    def generate(self, prompt: str, style: str, pattern: Optional[str] = None, color_1: Optional[str] = None,
                 color_2: Optional[str] = None, seed: Optional[int] = None, steps: int = 1, size: int = 512,
                 reference: Optional[Image.Image] = None, seamless: bool = True, variant: Optional[str] = None):
        """Returns (image, seed, meta). meta records what actually produced the image."""
        seed = int(np.random.randint(0, 2**31 - 1)) if seed is None else int(seed)
        start = time.perf_counter()

        with self._lock:  # one generation at a time; the model is not re-entrant
            if self.backend == 'diffusion' and not self.loaded:
                try:
                    self.load()
                except Exception as e:  # e.g. first run offline: fall back, and say so
                    self.load_error = f'{type(e).__name__}: {e}'[:300]
                    logger.exception('Model load failed, using procedural fallback')

            if self.loaded:
                image = self._diffuse(prompt, style, pattern, color_1, color_2, seed, steps, size, reference, seamless,
                                      variant)
                model_used = self.model_id
            else:
                ref_uri = None
                if reference is not None:
                    import base64, io
                    buf = io.BytesIO()
                    reference.save(buf, format='PNG')
                    ref_uri = 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()
                image = render_procedural(prompt, style, pattern, color_1, color_2, seed, size, ref_uri)
                model_used = 'procedural (non-ML fallback)'

        meta = {'model_used': model_used, 'device': self.device if self.loaded else 'cpu',
                'gen_time_ms': int((time.perf_counter() - start) * 1000), 'steps': steps if self.loaded else 0}
        return image, seed, meta

    def _diffuse(self, prompt, style, pattern, color_1, color_2, seed, steps, size, reference, seamless, variant=None):
        import torch
        set_seamless(self.txt2img.unet, seamless)
        set_seamless(self.txt2img.vae, seamless)
        full_prompt = build_prompt(prompt, style, pattern, color_1, color_2, variant)
        gen = torch.Generator(device='cpu').manual_seed(seed)
        if reference is not None:
            # SD-Turbo img2img needs steps * strength >= 1
            strength = 0.6
            out = self.img2img(prompt=full_prompt, image=reference.convert('RGB').resize((size, size)),
                               strength=strength, num_inference_steps=max(2, steps), guidance_scale=0.0, generator=gen)
        else:
            out = self.txt2img(prompt=full_prompt, num_inference_steps=steps, guidance_scale=0.0,
                               height=size, width=size, generator=gen)
        return out.images[0]
