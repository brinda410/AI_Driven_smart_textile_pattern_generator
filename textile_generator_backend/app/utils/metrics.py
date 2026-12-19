"""Seam score: a measured tileability metric.

When a tile is repeated, the pixels across the wrap-around boundary (last
column -> first column, last row -> first row) become neighbours. In a truly
seamless tile that jump is no larger than an ordinary step between adjacent
pixels inside the image.

    seam_score = mean |wrap-around step| / mean |interior step|

~1.0  -> the seam is statistically invisible
>1.5  -> a visible seam line appears when the tile repeats
"""
import numpy as np
from PIL import Image


def seam_score(image: Image.Image) -> float:
    a = np.asarray(image.convert('RGB'), dtype=np.float32)
    interior = np.concatenate([
        np.abs(np.diff(a, axis=1)).ravel(),
        np.abs(np.diff(a, axis=0)).ravel(),
    ]).mean()
    wrap = np.concatenate([
        np.abs(a[:, 0] - a[:, -1]).ravel(),
        np.abs(a[0, :] - a[-1, :]).ravel(),
    ]).mean()
    if interior < 1e-6:  # flat image: any jump at the seam is a seam
        return 1.0 if wrap < 1e-6 else float('inf')
    return round(float(wrap / interior), 3)
