"""Ablation: does circular padding actually make tiles seamless?

For every style and seed, the same prompt is generated twice with the same
seed: once with ordinary zero padding (baseline) and once with circular
padding (ours). Seam score is measured on each (see app/utils/metrics.py).

    python evaluate.py --seeds 3            # writes eval/results.md, eval/results.csv, eval/tiling_comparison.png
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
    ap = argparse.ArgumentParser()
    ap.add_argument('--seeds', type=int, default=3)
    ap.add_argument('--steps', type=int, default=1)
    ap.add_argument('--model', default='stabilityai/sd-turbo')
    args = ap.parse_args()
    OUT.mkdir(exist_ok=True)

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
    (OUT / 'results.md').write_text('\n'.join(lines) + '\n')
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
    sheet.save(OUT / 'tiling_comparison.png')


if __name__ == '__main__':
    main()
