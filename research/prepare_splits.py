"""Find the dataset images wherever they are mounted and write fixed train / val / test splits.

The caption CSV stores Kaggle paths from the original upload. Mount points differ between accounts and
Kaggle versions, so this script indexes every image under --search-root and matches rows by style folder
and file name. The split is stratified by style with a fixed seed, so it is the same on every run, and
it is made before training: the test images are never seen by the LoRA or used to choose its strength.

    python prepare_splits.py --csv all_image_captions.csv --search-root /kaggle/input --out-dir splits
"""
import argparse
import csv
import os
import random
from collections import defaultdict
from pathlib import Path

IMAGE_EXT = {'.jpg', '.jpeg', '.png', '.webp', '.bmp'}


def index_images(root: Path):
    by_name = defaultdict(list)
    for dirpath, _, files in os.walk(root):
        for f in files:
            if Path(f).suffix.lower() in IMAGE_EXT:
                by_name[f].append(Path(dirpath) / f)
    return by_name


def resolve(row, by_name):
    hits = by_name.get(row['filename'], [])
    for folder in (row.get('style', ''), row.get('subcategory', '')):  # file names repeat across styles
        for h in hits:
            if h.parent.name.lower() == folder.lower():
                return h
    return hits[0] if len(hits) == 1 else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--csv', type=Path, required=True)
    ap.add_argument('--search-root', type=Path, default=Path('/kaggle/input'))
    ap.add_argument('--out-dir', type=Path, default=Path('splits'))
    ap.add_argument('--val', type=float, default=0.1)
    ap.add_argument('--test', type=float, default=0.1)
    ap.add_argument('--seed', type=int, default=0)
    args = ap.parse_args()

    by_name = index_images(args.search_root)
    with open(args.csv, newline='', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        fields = reader.fieldnames
        rows = list(reader)
    found, missing = [], 0
    for r in rows:
        p = resolve(r, by_name)
        if p is None:
            missing += 1
            continue
        r['path'] = str(p)
        found.append(r)
    print(f'{len(rows)} captions, {len(found)} images found, {missing} missing under {args.search_root}')
    if not found:
        raise SystemExit('No images found. Attach the textile dataset to the notebook (Add Input) and run again.')

    by_style = defaultdict(list)
    for r in found:
        by_style[r['style']].append(r)
    rng = random.Random(args.seed)
    split = {'train': [], 'val': [], 'test': []}
    for style in sorted(by_style):
        items = sorted(by_style[style], key=lambda r: r['path'])
        rng.shuffle(items)
        n_val, n_test = round(len(items) * args.val), round(len(items) * args.test)
        split['test'] += items[:n_test]
        split['val'] += items[n_test:n_test + n_val]
        split['train'] += items[n_test + n_val:]
        print(f'  {style:12s} {len(items):5d} images -> train {len(items) - n_val - n_test}, val {n_val}, test {n_test}')

    args.out_dir.mkdir(parents=True, exist_ok=True)
    for name, items in split.items():
        with open(args.out_dir / f'{name}.csv', 'w', newline='', encoding='utf-8') as f:
            w = csv.DictWriter(f, fieldnames=fields)
            w.writeheader()
            w.writerows(items)
    print({k: len(v) for k, v in split.items()})


if __name__ == '__main__':
    main()
