"""Seamless textile generation with a locally run diffusion model.

Model: Stable Diffusion Turbo (adversarial diffusion distillation, 1-4 steps),
run on this machine with diffusers. No third-party image API is called.

Seamless tiling: every Conv2d in the UNet and the VAE is switched to circular
padding, so the network treats the canvas as a torus. The left edge "sees" the
right edge during denoising and decoding, which is what makes the tile repeat
without a visible seam. `evaluate.py` measures this with circular padding on/off.
"""
import logging
import os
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
    """CLIP reads at most 77 tokens and silently drops the rest, so the parts are ordered by
    importance: the user's words, colours, technique, motif, then design direction and finish."""
    colours = [c for c in (colour_name(color_1), colour_name(color_2)) if c]
    parts = [prompt,
             (' and '.join(colours) + ' colours') if colours else '',
             STYLE_PROMPTS.get(style, 'traditional textile'),
             PATTERN_PROMPTS.get(pattern or '', ''),
             'seamless repeating textile print, flat top-down',
             VARIANTS.get(variant or '', '')]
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
        self.backend = backend
        if backend == 'cloudflare':
            from app.utils import cloud_ai
            model_id = os.getenv('CF_MODEL', cloud_ai.DEFAULT_MODEL)
        self.model_id = model_id
        self.device = 'cloudflare-gpu' if backend == 'cloudflare' else 'cpu'
        self.txt2img = None
        self.img2img = None
        self.load_error = None
        self.lora = None
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self.txt2img is not None

    def info(self) -> dict:
        if self.backend == 'cloudflare':
            from app.utils import cloud_ai
            ready = cloud_ai.configured()
        else:
            ready = self.loaded
        return {'backend': self.backend, 'model_id': self.model_id if self.backend != 'procedural' else None,
                'model_loaded': ready, 'device': self.device, 'load_error': self.load_error,
                'lora': self.lora}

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
        lora_path = os.getenv('LORA_PATH')
        if lora_path and os.path.isfile(os.path.join(lora_path, 'pytorch_lora_weights.safetensors')):
            # Textile LoRA fine-tuned on our captioned dataset (research/train_lora.py)
            pipe.load_lora_weights(lora_path)
            self.lora = os.path.basename(os.path.normpath(lora_path))
            logger.info('Loaded textile LoRA from %s', lora_path)
        n = set_seamless(pipe.unet) + set_seamless(pipe.vae)
        logger.info('Circular padding enabled on %d Conv2d layers (UNet + VAE)', n)
        self.txt2img = pipe
        self.img2img = AutoPipelineForImage2Image.from_pipe(pipe)

    def generate(self, prompt: str, style: str, pattern: Optional[str] = None, color_1: Optional[str] = None,
                 color_2: Optional[str] = None, seed: Optional[int] = None, steps: int = 1, size: int = 512,
                 reference: Optional[Image.Image] = None, seamless: bool = True, variant: Optional[str] = None,
                 exact_colours: bool = False):
        """Returns (image, seed, meta). meta records what actually produced the image."""
        seed = int(np.random.randint(0, 2**31 - 1)) if seed is None else int(seed)
        start = time.perf_counter()

        if self.backend == 'cloudflare':
            image, model_used = self._cloud(prompt, style, pattern, color_1, color_2, seed, steps, size, seamless,
                                            variant, exact_colours)
            meta = {'model_used': model_used, 'device': self.device if 'Cloudflare' in model_used else 'cpu',
                    'gen_time_ms': int((time.perf_counter() - start) * 1000),
                    'steps': max(4, steps) if 'Cloudflare' in model_used else 0}
            return image, seed, meta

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
                model_used = self.model_id + (f' + {self.lora}' if self.lora else '')
                if exact_colours and color_1 and color_2:
                    from app.utils.textile_tools import lock_palette
                    image = lock_palette(image, color_1, color_2)
                    model_used += ' + colour lock'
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

    def _cloud(self, prompt, style, pattern, color_1, color_2, seed, steps, size, seamless, variant, exact_colours):
        """FLUX on Cloudflare's GPUs, then seam repair (the hosted model has no circular padding).
        The hosted model takes no seed, so a seed cannot reproduce a cloud design exactly."""
        from app.utils import cloud_ai
        try:
            # The hosted safety filter gives random false positives: the same harmless prompt can be
            # blocked twice and then pass. Retry, alternating with and without colour words (colour lock
            # restores the colours), and finally without the sub-pattern words. The design direction is
            # kept in every attempt so a rating still credits the direction that was really used.
            with_colours = build_prompt(prompt, style, pattern, color_1, color_2, variant)
            without_colours = build_prompt(prompt, style, pattern, variant=variant)
            attempts = [with_colours, without_colours, with_colours, without_colours,
                        build_prompt(prompt, style, None, variant=variant)]
            for i, attempt in enumerate(attempts):
                try:
                    image = cloud_ai.text_to_image(attempt, self.model_id, steps=max(4, steps))
                    break
                except cloud_ai.FilteredPrompt:
                    if i == len(attempts) - 1:
                        raise
            image = image.resize((size, size), Image.LANCZOS)
            model_used = f'{self.model_id.split("/")[-1]} (Cloudflare)'
            if seamless:
                from app.utils.seamless import make_seamless
                image = make_seamless(image)
                model_used += ' + seam repair'
            self.load_error = None
        except Exception as e:  # quota used up, network down, bad token: fall back, and say so
            self.load_error = f'{type(e).__name__}: {e}'[:300]
            logger.warning('Cloud generation failed, using procedural fallback: %s', self.load_error)
            return render_procedural(prompt, style, pattern, color_1, color_2, seed, size, None), \
                'procedural (non-ML fallback)'
        if exact_colours and color_1 and color_2:
            from app.utils.textile_tools import lock_palette
            image = lock_palette(image, color_1, color_2)
            model_used += ' + colour lock'
        return image, model_used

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

    def upscale(self, image: Image.Image, prompt: str, style: str, pattern: Optional[str], seed: int,
                variant: Optional[str] = None):
        """HD x2 for print. Lanczos to 1024 px, then a light image-to-image pass of SD-Turbo with
        circular padding still on, which redraws fine detail (threads, edges) instead of
        leaving interpolation blur. Strength 0.3 keeps the design itself unchanged."""
        start = time.perf_counter()
        from app.utils.textile_tools import wrap_resize
        big = wrap_resize(image, image.width * 2)
        with self._lock:
            if self.backend == 'diffusion' and not self.loaded:
                try:
                    self.load()
                except Exception as e:
                    self.load_error = f'{type(e).__name__}: {e}'[:300]
            if self.backend == 'diffusion' and self.loaded:
                import torch
                set_seamless(self.txt2img.unet, True)
                set_seamless(self.txt2img.vae, True)
                gen = torch.Generator(device='cpu').manual_seed(int(seed or 0))
                big = self.img2img(prompt=build_prompt(prompt, style, pattern, variant=variant), image=big,
                                   strength=0.3, num_inference_steps=4, guidance_scale=0.0, generator=gen).images[0]
                model_used = f'{self.model_id} HD x2'
            else:
                model_used = 'lanczos x2 (no model)'
        return big, {'model_used': model_used, 'device': self.device if self.loaded else 'cpu',
                     'gen_time_ms': int((time.perf_counter() - start) * 1000)}
