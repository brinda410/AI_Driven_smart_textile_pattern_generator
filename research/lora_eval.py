"""Before/after evaluation of the textile LoRA against base SD-Turbo, on held-out captions.

Protocol (no test-set peeking):
  * captions are split train / val / test before training (see the Kaggle notebook)
  * the LoRA strength is chosen on the *val* split only
  * every number reported comes from the *test* split, same prompt and same seed for both models

Metrics
  * CLIP score    100 x cos(image, caption) with an independent CLIP ViT-B/32 (Hessel et al. 2021). Higher is better.
  * KID (CLIP)    Kernel Inception Distance computed on CLIP image features, generated vs real held-out
                  textile photos. Lower = closer to real textiles. Unbiased at small sample sizes, unlike FID
                  (Binkowski et al. 2018; CLIP features per Kynkaanniemi et al. 2023).
  * Style acc.    Zero-shot CLIP: is a "bandhani" prompt recognised as bandhani among the dataset's styles?
  * Seam score    wrap-around step / interior step (~1.0 = seamless). Checks the LoRA keeps tiles seamless.

    python lora_eval.py --test-csv test.csv --val-csv val.csv --lora textile-lora --out results
"""
import argparse
import csv
import json
import random
import sys
import time
from pathlib import Path

import numpy as np
import torch
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from seamless_utils import seam_score, set_seamless  # noqa: E402  (identical to the app's code)

CLIP_ID = 'openai/clip-vit-base-patch32'


def read_rows(path, image_root=None):
    rows = []
    with open(path, newline='', encoding='utf-8') as f:
        for r in csv.DictReader(f):
            p = Path(r['path'])
            if image_root is not None:
                p = Path(image_root) / r.get('style', '') / r['filename']
            rows.append({'caption': r['caption'], 'style': r['style'], 'path': p})
    return rows


def kid(x, y, subsets=50, subset_size=100, seed=0):
    """Unbiased MMD^2 with the cubic polynomial kernel (KID). Returns mean and std over subsets (x 1000)."""
    rng = np.random.default_rng(seed)
    d = x.shape[1]
    m = min(subset_size, len(x), len(y))
    vals = []
    for _ in range(subsets):
        a = x[rng.choice(len(x), m, replace=False)]
        b = y[rng.choice(len(y), m, replace=False)]
        kxx = (a @ a.T / d + 1) ** 3
        kyy = (b @ b.T / d + 1) ** 3
        kxy = (a @ b.T / d + 1) ** 3
        mmd = ((kxx.sum() - np.trace(kxx)) / (m * (m - 1)) + (kyy.sum() - np.trace(kyy)) / (m * (m - 1))
               - 2 * kxy.mean())
        vals.append(mmd)
    return float(np.mean(vals) * 1000), float(np.std(vals) * 1000)


def paired_permutation_p(a, b, n=20000, seed=0):
    """Two-sided sign-flip test on paired differences."""
    rng = np.random.default_rng(seed)
    d = np.asarray(a) - np.asarray(b)
    obs = abs(d.mean())
    flips = rng.choice([-1, 1], size=(n, len(d)))
    return float(((np.abs((flips * d).mean(1)) >= obs).sum() + 1) / (n + 1))


class Judge:
    def __init__(self, device, styles):
        from transformers import CLIPModel, CLIPProcessor
        self.device = device
        self.model = CLIPModel.from_pretrained(CLIP_ID).to(device).eval()
        self.proc = CLIPProcessor.from_pretrained(CLIP_ID)
        self.styles = styles
        self.style_emb = self.text([f'a {s} textile pattern' for s in styles])

    @torch.no_grad()
    def text(self, texts):
        t = self.proc(text=texts, return_tensors='pt', padding=True, truncation=True, max_length=77).to(self.device)
        e = self.model.get_text_features(**t)
        e = e if torch.is_tensor(e) else e.pooler_output
        return torch.nn.functional.normalize(e.float(), dim=-1)

    @torch.no_grad()
    def images(self, imgs, bs=32):
        out = []
        for i in range(0, len(imgs), bs):
            px = self.proc(images=imgs[i:i + bs], return_tensors='pt').to(self.device)
            e = self.model.get_image_features(**px)
            e = e if torch.is_tensor(e) else e.pooler_output
            out.append(torch.nn.functional.normalize(e.float(), dim=-1))
        return torch.cat(out)

    def score(self, imgs, rows):
        ie = self.images(imgs)
        te = self.text([r['caption'] for r in rows])
        clip = (100 * (ie * te).sum(-1).clamp(min=0)).cpu().numpy()
        pred = (ie @ self.style_emb.T).argmax(-1).cpu().numpy()
        style_ok = np.array([self.styles[p] == r['style'] for p, r in zip(pred, rows)], dtype=float)
        return clip, style_ok, ie.cpu().numpy()


def generate(pipe, rows, seeds, size, steps, bs):
    imgs = []
    for i in range(0, len(rows), bs):
        chunk = rows[i:i + bs]
        gens = [torch.Generator('cpu').manual_seed(s) for s in seeds[i:i + bs]]
        out = pipe(prompt=[r['caption'] for r in chunk], num_inference_steps=steps, guidance_scale=0.0,
                   height=size, width=size, generator=gens)
        imgs.extend(out.images)
    return imgs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--test-csv', type=Path, required=True)
    ap.add_argument('--val-csv', type=Path, required=True)
    ap.add_argument('--lora', type=Path, required=True)
    ap.add_argument('--images', type=Path, default=None)
    ap.add_argument('--model', default='stabilityai/sd-turbo')
    ap.add_argument('--n', type=int, default=300, help='test prompts')
    ap.add_argument('--n-val', type=int, default=100)
    ap.add_argument('--scales', default='0.5,0.75,1.0')
    ap.add_argument('--size', type=int, default=512)
    ap.add_argument('--steps', type=int, default=1, help='inference steps (the app uses 1)')
    ap.add_argument('--batch', type=int, default=8)
    ap.add_argument('--out', type=Path, default=Path('results'))
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    t0 = time.time()

    from diffusers import AutoPipelineForText2Image
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    dtype = torch.float16 if device == 'cuda' else torch.float32
    pipe = AutoPipelineForText2Image.from_pretrained(args.model, torch_dtype=dtype, variant='fp16').to(device)
    pipe.set_progress_bar_config(disable=True)
    set_seamless(pipe.unet, True)
    set_seamless(pipe.vae, True)
    pipe.load_lora_weights(str(args.lora), adapter_name='textile')

    test = read_rows(args.test_csv, args.images)
    val = read_rows(args.val_csv, args.images)
    styles = sorted({r['style'] for r in test + val})
    judge = Judge(device, styles)
    random.Random(0).shuffle(test)
    random.Random(1).shuffle(val)
    test_p, val_p = test[:args.n], val[:args.n_val]
    print(f'{len(test_p)} test prompts, {len(val_p)} val prompts, styles {styles}, device {device}', flush=True)

    # Real held-out textiles: the reference distribution for KID
    real_imgs = [Image.open(r['path']).convert('RGB') for r in test if Path(r['path']).exists()]
    real_feat = judge.images(real_imgs).cpu().numpy()
    _, real_style_ok, _ = judge.score(real_imgs, [r for r in test if Path(r['path']).exists()])
    print(f'{len(real_imgs)} real test images (CLIP style accuracy on real photos: {real_style_ok.mean():.1%})', flush=True)

    def run(rows, seeds, scale):
        if scale is None:
            pipe.disable_lora()
        else:
            pipe.enable_lora()
            pipe.set_adapters(['textile'], adapter_weights=[scale])
        imgs = generate(pipe, rows, seeds, args.size, args.steps, args.batch)
        clip, style_ok, feat = judge.score(imgs, rows)
        seams = np.array([seam_score(im) for im in imgs])
        return {'imgs': imgs, 'clip': clip, 'style': style_ok, 'feat': feat, 'seam': seams}

    # 1. Choose the LoRA strength on the validation split (KID to the real held-out photos)
    val_seeds = [10_000 + i for i in range(len(val_p))]
    chosen, val_table = None, []
    for s in [float(x) for x in args.scales.split(',')]:
        r = run(val_p, val_seeds, s)
        k = kid(r['feat'], real_feat, subset_size=min(100, len(val_p)))[0]
        val_table.append({'scale': s, 'kid_x1000': round(k, 3), 'clip': round(float(r['clip'].mean()), 2)})
        print('val', val_table[-1], flush=True)
        if chosen is None or k < chosen[1]:
            chosen = (s, k)
    scale = chosen[0]

    # 2. Test: base vs LoRA, same prompts, same seeds
    seeds = list(range(len(test_p)))
    base = run(test_p, seeds, None)
    lora = run(test_p, seeds, scale)
    m = min(100, len(test_p))
    res = {'n_test': len(test_p), 'n_real': len(real_imgs), 'lora_scale': scale, 'steps': args.steps,
           'val': val_table, 'real_style_acc': float(real_style_ok.mean())}
    for name, r in (('base', base), ('lora', lora)):
        k, ks = kid(r['feat'], real_feat, subset_size=m)
        res[name] = {'clip_mean': float(r['clip'].mean()), 'clip_std': float(r['clip'].std(ddof=1)),
                     'kid_x1000': k, 'kid_std': ks, 'style_acc': float(r['style'].mean()),
                     'seam_mean': float(r['seam'].mean()), 'seam_std': float(r['seam'].std(ddof=1))}
    res['clip_p'] = paired_permutation_p(lora['clip'], base['clip'])
    res['clip_wins'] = int((lora['clip'] > base['clip']).sum())
    res['seam_p'] = paired_permutation_p(lora['seam'], base['seam'])
    res['style_p'] = paired_permutation_p(lora['style'], base['style'])
    res['minutes'] = round((time.time() - t0) / 60, 1)
    (args.out / 'lora_eval.json').write_text(json.dumps(res, indent=2))

    # Side-by-side sheet: top row base, bottom row LoRA (same prompt, same seed)
    k = min(6, len(test_p))
    th = 256
    sheet = Image.new('RGB', (th * k, th * 2), 'white')
    for i in range(k):
        sheet.paste(base['imgs'][i].resize((th, th)), (i * th, 0))
        sheet.paste(lora['imgs'][i].resize((th, th)), (i * th, th))
    sheet.save(args.out / 'lora_comparison.jpg', quality=88)

    b, lo = res['base'], res['lora']
    fmt_p = lambda p: '< 0.0001' if p < 1e-4 else f'{p:.4f}'  # noqa: E731
    lines = [
        f'# Textile LoRA vs base SD-Turbo (held-out test split, {res["n_test"]} prompts, same seed per pair)', '',
        f'LoRA strength {scale} chosen on the validation split by KID; {args.steps} inference step(s), '
        f'{args.size} px, circular padding on for both.', '',
        '| Metric | Base SD-Turbo | + Textile LoRA | Paired test |', '|---|---|---|---|',
        f'| CLIP score (higher is better) | {b["clip_mean"]:.2f} ± {b["clip_std"]:.2f} | '
        f'{lo["clip_mean"]:.2f} ± {lo["clip_std"]:.2f} | LoRA higher in {res["clip_wins"]}/{res["n_test"]}, '
        f'p {fmt_p(res["clip_p"])} |',
        f'| KID ×1000 to real held-out textiles (lower is better) | {b["kid_x1000"]:.2f} ± {b["kid_std"]:.2f} | '
        f'{lo["kid_x1000"]:.2f} ± {lo["kid_std"]:.2f} | {res["n_real"]} real photos |',
        f'| Style recognised by CLIP (higher is better) | {b["style_acc"]:.1%} | {lo["style_acc"]:.1%} | '
        f'p {fmt_p(res["style_p"])} (real photos: {res["real_style_acc"]:.1%}) |',
        f'| Seam score (~1.0 is seamless) | {b["seam_mean"]:.2f} ± {b["seam_std"]:.2f} | '
        f'{lo["seam_mean"]:.2f} ± {lo["seam_std"]:.2f} | p {fmt_p(res["seam_p"])} |', '',
        'Validation sweep (LoRA strength):', '', '| Strength | KID ×1000 | CLIP |', '|---|---|---|',
        *[f'| {v["scale"]} | {v["kid_x1000"]} | {v["clip"]} |' for v in val_table], '',
        f'`lora_comparison.jpg`: top row base, bottom row LoRA. Run time {res["minutes"]} min.']
    (args.out / 'lora_eval.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print('\n'.join(lines))


if __name__ == '__main__':
    main()
