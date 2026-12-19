"""Fine-tune a textile LoRA for SD-Turbo on our captioned dataset.

Our dataset: 4,065 captioned textile images (abstract 1,885 · batik 1,626 · bandhani 554),
indexed in research/texturegan/all_image_captions.csv (columns: caption, path, style, ...).

LoRA (low-rank adaptation) freezes the 865M-parameter UNet and trains small rank-r matrices in its
attention layers (~3M parameters here), so it fits a free Kaggle/Colab GPU and the result is a
~12 MB file. Training runs with circular padding switched on, the same as inference, so the
adapter learns textile structure under the exact convolution behaviour that makes tiles seamless.

Kaggle (GPU T4, ~1 h for 2,000 steps): easiest is research/kaggle_train_lora.ipynb, which runs
prepare_splits.py, this script and lora_eval.py in one go. By hand:
    !pip install -q diffusers==0.43.0 peft transformers accelerate
    !python train_lora.py --csv all_image_captions.csv --output textile-lora --steps 2000

Then copy textile-lora/ next to the app and set LORA_PATH=textile-lora in
textile_generator_backend/.env. The app loads it and labels results "+ textile-lora".
Compare before/after with `python evaluate.py` and the CLIP score in the UI.

CPU smoke test (proves the pipeline end to end, not a useful model):
    python train_lora.py --csv tiny.csv --output tmp-lora --steps 2 --resolution 256 --batch 1
"""
import argparse
import csv
import math
import random
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from seamless_utils import set_seamless  # noqa: E402  (identical to the app's circular padding)


def load_rows(csv_path: Path, image_root: Path | None):
    rows = []
    with open(csv_path, newline='', encoding='utf-8') as f:
        for r in csv.DictReader(f):
            p = Path(r['path'])
            if image_root is not None:  # images copied locally: look them up by file name
                p = image_root / r.get('style', '') / r['filename']
                if not p.exists():
                    p = image_root / r['filename']
            if p.exists():
                rows.append((p, r['caption']))
    return rows


def random_tile_crop(img: Image.Image, size: int) -> Image.Image:
    """Random crop + flips: textiles are repetitive, so crops are valid new samples."""
    img = img.convert('RGB')
    s = min(img.size)
    scale = random.uniform(0.6, 1.0)
    c = int(s * scale)
    x, y = random.randint(0, img.width - c), random.randint(0, img.height - c)
    img = img.crop((x, y, x + c, y + c)).resize((size, size), Image.Resampling.BICUBIC)
    if random.random() < 0.5:
        img = img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    if random.random() < 0.5:
        img = img.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    return img


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--csv', type=Path, required=True)
    ap.add_argument('--images', type=Path, default=None, help='local folder if images are not at the CSV paths')
    ap.add_argument('--output', type=Path, default=Path('textile-lora'))
    ap.add_argument('--model', default='stabilityai/sd-turbo')
    ap.add_argument('--steps', type=int, default=2000)
    ap.add_argument('--batch', type=int, default=4)
    ap.add_argument('--lr', type=float, default=1e-4)
    ap.add_argument('--rank', type=int, default=16)
    ap.add_argument('--resolution', type=int, default=512)
    ap.add_argument('--seed', type=int, default=42)
    args = ap.parse_args()

    from diffusers import AutoencoderKL, DDPMScheduler, StableDiffusionPipeline, UNet2DConditionModel
    from diffusers.utils import convert_state_dict_to_diffusers
    from peft import LoraConfig
    from peft.utils import get_peft_model_state_dict
    from transformers import CLIPTextModel, CLIPTokenizer

    random.seed(args.seed)
    torch.manual_seed(args.seed)
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    weight_dtype = torch.float16 if device == 'cuda' else torch.float32

    rows = load_rows(args.csv, args.images)
    if not rows:
        sys.exit('No images found: check --csv paths or pass --images')
    print(f'{len(rows)} captioned images · device {device}')

    tok = CLIPTokenizer.from_pretrained(args.model, subfolder='tokenizer')
    text_encoder = CLIPTextModel.from_pretrained(args.model, subfolder='text_encoder', torch_dtype=weight_dtype, variant='fp16').to(device)
    vae = AutoencoderKL.from_pretrained(args.model, subfolder='vae', torch_dtype=weight_dtype, variant='fp16').to(device)
    unet = UNet2DConditionModel.from_pretrained(args.model, subfolder='unet', torch_dtype=weight_dtype, variant='fp16').to(device)
    noise_scheduler = DDPMScheduler.from_pretrained(args.model, subfolder='scheduler')
    for m in (text_encoder, vae, unet):
        m.requires_grad_(False)
    set_seamless(unet, True)
    set_seamless(vae, True)

    unet.add_adapter(LoraConfig(r=args.rank, lora_alpha=args.rank, init_lora_weights='gaussian',
                                target_modules=['to_k', 'to_q', 'to_v', 'to_out.0']))
    lora_params = [p for p in unet.parameters() if p.requires_grad]
    for p in lora_params:  # train the adapter in fp32 for stability even when the base is fp16
        p.data = p.data.float()
    print(f'Trainable LoRA parameters: {sum(p.numel() for p in lora_params) / 1e6:.2f}M '
          f'of {sum(p.numel() for p in unet.parameters()) / 1e6:.0f}M')
    opt = torch.optim.AdamW(lora_params, lr=args.lr, weight_decay=1e-2)
    unet.train()
    if device == 'cuda':
        unet.enable_gradient_checkpointing()

    def batch():
        picks = random.choices(rows, k=args.batch)
        px = torch.stack([torch.from_numpy(np.asarray(random_tile_crop(Image.open(p), args.resolution)).copy())
                          .permute(2, 0, 1) for p, _ in picks])
        px = (px.float() / 127.5 - 1).to(device, weight_dtype)
        ids = tok([c for _, c in picks], padding='max_length', max_length=tok.model_max_length,
                  truncation=True, return_tensors='pt').input_ids.to(device)
        return px, ids

    start, losses = time.time(), []
    for step in range(1, args.steps + 1):
        px, ids = batch()
        with torch.no_grad():
            latents = vae.encode(px).latent_dist.sample() * vae.config.scaling_factor
            text = text_encoder(ids)[0]
        noise = torch.randn_like(latents)
        t = torch.randint(0, noise_scheduler.config.num_train_timesteps, (latents.shape[0],), device=device)
        noisy = noise_scheduler.add_noise(latents, noise, t)
        target = noise if noise_scheduler.config.prediction_type == 'epsilon' else noise_scheduler.get_velocity(latents, noise, t)
        with torch.autocast(device_type=device, dtype=torch.float16, enabled=device == 'cuda'):
            pred = unet(noisy, t, text).sample
        loss = F.mse_loss(pred.float(), target.float())
        loss.backward()
        torch.nn.utils.clip_grad_norm_(lora_params, 1.0)
        opt.step()
        opt.zero_grad(set_to_none=True)
        for g in opt.param_groups:  # cosine decay
            g['lr'] = args.lr * 0.5 * (1 + math.cos(math.pi * step / args.steps))
        losses.append(loss.item())
        if step % 50 == 0 or step == args.steps:
            recent = losses[-50:]
            print(f'step {step}/{args.steps} loss {sum(recent) / len(recent):.4f} '
                  f'({(time.time() - start) / step:.2f} s/step)', flush=True)

    args.output.mkdir(parents=True, exist_ok=True)
    unet_lora = convert_state_dict_to_diffusers(get_peft_model_state_dict(unet))
    StableDiffusionPipeline.save_lora_weights(args.output, unet_lora_layers=unet_lora, safe_serialization=True)
    with open(args.output / 'training_log.csv', 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['step', 'loss'])
        w.writerows(enumerate(losses, 1))
    print(f'Saved {args.output / "pytorch_lora_weights.safetensors"}')


if __name__ == '__main__':
    main()
