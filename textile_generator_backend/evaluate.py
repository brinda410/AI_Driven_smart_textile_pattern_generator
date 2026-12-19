"""Ablation: does circular padding actually make tiles seamless?

For every style and seed, the same prompt is generated twice with the same
seed: once with ordinary zero padding (baseline) and once with circular
padding (ours). Seam score is measured on each (see app/utils/metrics.py).

    python evaluate.py --seeds 3            # writes eval/results.md, eval/results.csv, eval/tiling_comparison.jpg
    python evaluate.py --quality --seeds 2  # colour accuracy (Delta-E) and CLIP prompt match -> eval/quality.md
    python evaluate.py --cloud --seeds 4    # live-site mode: FLUX on Cloudflare + seam repair -> eval/cloud_results.md
                                            # (needs CF_ACCOUNT_ID and CF_API_TOKEN; one free-tier call per design)
"""
import argparse
import csv
import statistics
import time
from pathlib import Path

from PIL import Image, ImageDraw

from app.utils.generator import TextileGenerator
from app.utils.metrics import seam_score

PROMPTS = {
    'bandhani': 'red and yellow dotted festive dupatta',
    'batik': 'lotus flowers and leaves',
    'ikat': 'bold diamond chevrons',
    'block_print': 'small floral buta on cream cotton',
    'paisley': 'royal paisley with vines',
}
OUT = Path(__file__).parent / 'eval'


def tile(img: Image.Image, n=2, size=256) -> Image.Image:
    small = img.resize((size, size))
    sheet = Image.new('RGB', (size * n, size * n))
    for i in range(n):
        for j in range(n):
            sheet.paste(small, (i * size, j * size))
    return sheet


def main():
    import sys
    sys.stdout.reconfigure(encoding='utf-8')  # Windows consoles default to cp1252 (no ± or Δ)
    ap = argparse.ArgumentParser()
    ap.add_argument('--seeds', type=int, default=3)
    ap.add_argument('--steps', type=int, default=1)
    ap.add_argument('--model', default='stabilityai/sd-turbo')
    ap.add_argument('--quality', action='store_true', help='colour accuracy + CLIP prompt match instead of the seam ablation')
    ap.add_argument('--cloud', action='store_true', help='evaluate the live-site mode: FLUX on Cloudflare + seam repair')
    args = ap.parse_args()
    OUT.mkdir(exist_ok=True)
    if args.quality:
        return quality(args)
    if args.cloud:
        return cloud(args)

    gen = TextileGenerator(args.model, 'diffusion')
    gen.load()
    rows, examples = [], {}
    for style, prompt in PROMPTS.items():
        for seed in range(args.seeds):
            for seamless in (False, True):
                t = time.perf_counter()
                img = gen._diffuse(prompt, style, None, None, None, seed, args.steps, 512, None, seamless)
                ms = int((time.perf_counter() - t) * 1000)
                rows.append({'style': style, 'seed': seed, 'padding': 'circular' if seamless else 'zeros',
                             'seam_score': seam_score(img), 'time_ms': ms})
                if seed == 0:
                    examples[(style, seamless)] = img
                print(rows[-1])

    with open(OUT / 'results.csv', 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)

    def agg(style, padding):
        vals = [r['seam_score'] for r in rows if r['padding'] == padding and (style is None or r['style'] == style)]
        return statistics.mean(vals), (statistics.stdev(vals) if len(vals) > 1 else 0.0)

    lines = [f'# Seam score ablation ({args.model}, {args.steps} step, 512x512, {args.seeds} seeds/style, {gen.device})',
             '', 'Lower is better; 1.0 means the wrap-around edge is as smooth as any interior pixel step.', '',
             '| Style | Zero padding (baseline) | Circular padding (ours) | Reduction |', '|---|---|---|---|']
    for style in list(PROMPTS) + [None]:
        (b, bs), (o, os_) = agg(style, 'zeros'), agg(style, 'circular')
        name = f'**All ({len(rows) // 2} pairs)**' if style is None else style
        lines.append(f'| {name} | {b:.2f} ± {bs:.2f} | {o:.2f} ± {os_:.2f} | {100 * (1 - o / b):.0f}% |')
    # Paired test: same style + seed, only the padding differs
    import numpy as np
    pairs = {(r['style'], r['seed']): {} for r in rows}
    for r in rows:
        pairs[(r['style'], r['seed'])][r['padding']] = r['seam_score']
    d = np.array([v['zeros'] - v['circular'] for v in pairs.values()])
    rng = np.random.default_rng(0)
    flips = rng.choice([-1, 1], size=(100_000, len(d)))
    p = float(((flips * d).mean(1) >= d.mean()).mean())
    wins = int((d > 0).sum())
    avg_ms = statistics.mean(r['time_ms'] for r in rows)
    lines += ['', f'Circular padding gave the lower seam score in **{wins}/{len(d)}** paired runs '
              f'(same prompt and seed). Paired sign-flip permutation test, 100,000 permutations: '
              f'p {"< 0.00001" if p == 0 else f"= {p:.5f}"}.',
              '', f'Mean generation time: {avg_ms / 1000:.1f} s per image on {gen.device} ({args.steps} denoising step).']
    (OUT / 'results.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print('\n'.join(lines))

    # Visual evidence: each example tiled 2x2, baseline vs ours
    cell = 512
    sheet = Image.new('RGB', (cell * 2, cell * len(PROMPTS) + 40), 'white')
    d = ImageDraw.Draw(sheet)
    d.text((cell // 2 - 60, 12), 'Zero padding (baseline)', fill='black')
    d.text((cell + cell // 2 - 60, 12), 'Circular padding (ours)', fill='black')
    for i, style in enumerate(PROMPTS):
        for j, seamless in enumerate((False, True)):
            sheet.paste(tile(examples[(style, seamless)]), (j * cell, 40 + i * cell))
    sheet.save(OUT / 'tiling_comparison.jpg', quality=85)


PALETTE_FOR = {  # requested ground / motif colours per style (from the app's curated palettes)
    'bandhani': ('#7f1d1d', '#fbbf24'), 'batik': ('#7c2d12', '#fde3c8'), 'ikat': ('#172554', '#e0e7ff'),
    'block_print': ('#1e1b4b', '#f5e6c8'), 'paisley': ('#022c22', '#d1fae5'),
}


def quality(args):
    """Two questions, measured on the same images:
    1. Does exact-colour lock deliver the requested colours? (CIE76 Delta-E to the nearest major ink)
    2. Does circular padding cost prompt fidelity? (CLIP score, circular vs zero padding)"""
    import numpy as np
    from app.utils.clip_score import clip_score
    from app.utils.textile_tools import colour_error, lock_palette

    gen = TextileGenerator(args.model, 'diffusion')
    gen.load()
    rows = []
    for style, prompt in PROMPTS.items():
        c1, c2 = PALETTE_FOR[style]
        for seed in range(args.seeds):
            text = f'{prompt}, {style.replace("_", " ")} textile pattern'
            row = {'style': style, 'seed': seed}
            for seamless in (True, False):
                img = gen._diffuse(prompt, style, None, c1, c2, seed, args.steps, 512, None, seamless)
                key = 'circular' if seamless else 'zeros'
                row[f'clip_{key}'] = clip_score(img, text)
                if seamless:
                    locked = lock_palette(img, c1, c2)
                    row['delta_e_raw'] = round(colour_error(img, [c1, c2]), 2)
                    row['delta_e_locked'] = round(colour_error(locked, [c1, c2]), 2)
                    row['clip_locked'] = clip_score(locked, text)
            rows.append(row)
            print(row)
    with open(OUT / 'quality.csv', 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)

    def ms(key):
        v = np.array([r[key] for r in rows], dtype=float)
        return f'{v.mean():.1f} ± {v.std(ddof=1):.1f}'
    de_raw = np.array([r['delta_e_raw'] for r in rows])
    de_lock = np.array([r['delta_e_locked'] for r in rows])
    clip_c = np.array([r['clip_circular'] for r in rows])
    clip_z = np.array([r['clip_zeros'] for r in rows])
    lines = [f'# Colour accuracy and prompt match ({args.model}, {args.steps} step, {len(rows)} images per condition)', '',
             '## Exact-colour lock', '',
             'CIE76 ΔE between each requested colour and the closest major ink in the design (lower is better; '
             '< 10 reads as the same colour, < 2.3 is a just-noticeable difference).', '',
             '| | Model only (colour words in prompt) | With exact-colour lock |', '|---|---|---|',
             f'| ΔE | {ms("delta_e_raw")} | {ms("delta_e_locked")} |', '',
             f'Colour lock lowered ΔE in **{int((de_lock < de_raw).sum())}/{len(rows)}** designs '
             f'(mean {de_raw.mean():.1f} → {de_lock.mean():.1f}, {100 * (1 - de_lock.mean() / de_raw.mean()):.0f}% lower).', '',
             '## Does seamless tiling cost prompt fidelity?', '',
             'CLIP score (independent CLIP ViT-B/32 judge, 100 × cosine similarity; higher is better).', '',
             '| Zero padding | Circular padding (ours) | Circular + colour lock |', '|---|---|---|',
             f'| {ms("clip_zeros")} | {ms("clip_circular")} | {ms("clip_locked")} |', '',
             f'Mean difference circular − zero: {np.mean(clip_c - clip_z):+.2f} CLIP points '
             f'(paired, {len(rows)} prompt/seed pairs).']
    (OUT / 'quality.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print('\n'.join(lines))


def _calmest_line_score(img: Image.Image) -> float:
    """Seam score of the image's own calmest interior column/row (the lines the repair can choose).
    This is the floor a perfect repair could reach, so read the repaired score against it."""
    import numpy as np
    a = np.asarray(img.convert('RGB'), dtype=np.float32)
    h, w, _ = a.shape
    dx, dy = np.abs(np.diff(a, axis=1)), np.abs(np.diff(a, axis=0))
    interior = np.concatenate([dx.ravel(), dy.ravel()]).mean()
    gx, gy = dx.mean(axis=(0, 2)), dy.mean(axis=(1, 2))
    kx = int(np.argmin(gx[int(w * 0.35):int(w * 0.65)])) + int(w * 0.35)
    ky = int(np.argmin(gy[int(h * 0.35):int(h * 0.65)])) + int(h * 0.35)
    line = np.concatenate([dx[:, kx].ravel(), dy[ky].ravel()]).mean()
    return round(float(line / interior), 3)


def cloud(args):
    """The live site's generator: FLUX.1 schnell on Cloudflare Workers AI has no circular padding, so each
    tile goes through seam repair (image quilting) and then exact-colour lock. Same prompts and palettes
    as the SD-Turbo runs; one API call per design (the hosted model takes no seed)."""
    import os
    import numpy as np
    from dotenv import load_dotenv
    from app.utils import cloud_ai
    from app.utils.generator import build_prompt
    from app.utils.seamless import make_seamless
    from app.utils.textile_tools import colour_error, lock_palette

    load_dotenv(Path(__file__).parent / '.env')
    model = os.getenv('CF_MODEL', cloud_ai.DEFAULT_MODEL)
    rows, examples = [], {}
    for style, prompt in PROMPTS.items():
        c1, c2 = PALETTE_FOR[style]
        for i in range(args.seeds):
            t = time.perf_counter()
            try:
                raw = cloud_ai.text_to_image(build_prompt(prompt, style, None, c1, c2), model, steps=4)
            except cloud_ai.FilteredPrompt:  # same retry as the app: drop the colour words
                raw = cloud_ai.text_to_image(build_prompt(prompt, style), model, steps=4)
            t_gen = time.perf_counter() - t
            raw = raw.resize((512, 512), Image.LANCZOS)
            t = time.perf_counter()
            fixed = make_seamless(raw)
            t_fix = time.perf_counter() - t
            locked = lock_palette(fixed, c1, c2)
            rows.append({'style': style, 'sample': i, 'seam_raw': seam_score(raw),
                         'seam_calmest_line': _calmest_line_score(raw), 'seam_repaired': seam_score(fixed),
                         'seam_final': seam_score(locked), 'delta_e_raw': round(colour_error(raw, [c1, c2]), 2),
                         'delta_e_locked': round(colour_error(locked, [c1, c2]), 2),
                         'api_ms': int(t_gen * 1000), 'repair_ms': int(t_fix * 1000)})
            if i == 0:
                examples[style] = (raw, locked)
            print(rows[-1])
    with open(OUT / 'cloud_results.csv', 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)

    def ms(key, style=None):
        v = np.array([r[key] for r in rows if style is None or r['style'] == style], dtype=float)
        return f'{v.mean():.2f} ± {(v.std(ddof=1) if len(v) > 1 else 0):.2f}'
    raw_s = np.array([r['seam_raw'] for r in rows]); fin_s = np.array([r['seam_final'] for r in rows])
    d = raw_s - fin_s
    flips = np.random.default_rng(0).choice([-1, 1], size=(100_000, len(d)))
    p = float(((flips * d).mean(1) >= d.mean()).mean())
    de_raw = np.array([r['delta_e_raw'] for r in rows]); de_lock = np.array([r['delta_e_locked'] for r in rows])
    n = len(rows)
    lines = [f'# Live-site mode: {model} on Cloudflare Workers AI + seam repair ({args.seeds} designs/style, {n} total)',
             '', 'Seam score: lower is better; about 1.0 means the wrap-around edge is as smooth as an average '
             'interior step, above 1.5 a line shows when the tile repeats.', '',
             '| Style | Raw FLUX | After seam repair + colour lock | Calmest interior line of the raw image |',
             '|---|---|---|---|']
    for style in list(PROMPTS) + [None]:
        name = f'**All ({n})**' if style is None else style
        lines.append(f'| {name} | {ms("seam_raw", style)} | {ms("seam_final", style)} | {ms("seam_calmest_line", style)} |')
    lines += ['', f'Seam repair lowered the seam score in **{int((d > 0).sum())}/{n}** designs. Paired sign-flip '
              f'permutation test, 100,000 permutations: p {"< 0.00001" if p == 0 else f"= {p:.5f}"}.', '',
              'How to read the last column: the repair moves the wrap-around edge onto the calmest interior column '
              'and row, whose step is naturally below the image average. That line is the floor a perfect repair '
              'can reach, so the repaired scores below 1.0 mean "as smooth as that interior line", not "smoother '
              'than the image". Check the 2×2 repeats in `cloud_tiling_comparison.jpg` as well.', '',
              '## Colour accuracy', '',
              '| | FLUX only (colour words in prompt) | With exact-colour lock |', '|---|---|---|',
              f'| ΔE (CIE76) | {ms("delta_e_raw")} | {ms("delta_e_locked")} |', '',
              f'Colour lock lowered ΔE in **{int((de_lock < de_raw).sum())}/{n}** designs.', '',
              f'Time: {np.mean([r["api_ms"] for r in rows]) / 1000:.1f} s per design for the API call, '
              f'{np.mean([r["repair_ms"] for r in rows]):.0f} ms for seam repair on CPU.']
    (OUT / 'cloud_results.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print('\n'.join(lines))

    cell = 512
    sheet = Image.new('RGB', (cell * 2, cell * len(PROMPTS) + 40), 'white')
    dr = ImageDraw.Draw(sheet)
    dr.text((cell // 2 - 50, 12), 'Raw FLUX (2x2 repeat)', fill='black')
    dr.text((cell + cell // 2 - 90, 12), 'Seam repair + colour lock (2x2 repeat)', fill='black')
    for i, style in enumerate(PROMPTS):
        for j, img in enumerate(examples[style]):
            sheet.paste(tile(img), (j * cell, 40 + i * cell))
    sheet.save(OUT / 'cloud_tiling_comparison.jpg', quality=85)


if __name__ == '__main__':
    main()
