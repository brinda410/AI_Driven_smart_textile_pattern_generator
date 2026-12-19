"""Seam repair for images from a model without circular padding (image quilting).

B = the tile shifted so its new edges are the calmest interior column and row: the wrap-around
step is then an ordinary neighbour step. B's own discontinuity (the old edges) forms a cross near
the middle, which is covered by the original tile A, cut along minimum-error paths (Efros & Freeman,
"Image Quilting for Texture Synthesis and Transfer", 2001) and feathered by two pixels.
"""
import numpy as np
from PIL import Image, ImageFilter


def _cut(cost: np.ndarray) -> np.ndarray:
    """Minimum-cost top-to-bottom path through cost (H x W); returns the column for each row."""
    h, w = cost.shape
    acc = cost.copy()
    for y in range(1, h):
        prev = acc[y - 1]
        left = np.r_[np.inf, prev[:-1]]
        right = np.r_[prev[1:], np.inf]
        acc[y] += np.minimum(np.minimum(left, prev), right)
    path = np.empty(h, int)
    path[-1] = int(np.argmin(acc[-1]))
    for y in range(h - 2, -1, -1):
        x = path[y + 1]
        lo, hi = max(0, x - 1), min(w, x + 2)
        path[y] = lo + int(np.argmin(acc[y, lo:hi]))
    return path


def make_seamless(img: Image.Image, inner: float = 0.18, band: float = 0.14, feather: float = 2.0) -> Image.Image:
    a = np.asarray(img.convert('RGB'), dtype=np.float32)
    h, w, _ = a.shape

    gx = np.abs(np.diff(a, axis=1)).mean(axis=(0, 2))
    gy = np.abs(np.diff(a, axis=0)).mean(axis=(1, 2))
    lo_x, hi_x, lo_y, hi_y = int(w * 0.35), int(w * 0.65), int(h * 0.35), int(h * 0.65)
    kx = lo_x + 1 + int(np.argmin(gx[lo_x:hi_x]))
    ky = lo_y + 1 + int(np.argmin(gy[lo_y:hi_y]))
    b = np.roll(a, (-ky, -kx), axis=(0, 1))

    err = ((a - b) ** 2).sum(axis=2)
    bw, bh = max(2, int(w * band)), max(2, int(h * band))
    x0, x1 = int(w * inner), w - int(w * inner) - bw
    y0, y1 = int(h * inner), h - int(h * inner) - bh
    lp, rp = _cut(err[:, x0:x0 + bw]), _cut(err[:, x1:x1 + bw])
    tp, bp = _cut(err[y0:y0 + bh, :].T), _cut(err[y1:y1 + bh, :].T)

    xs, ys = np.arange(w)[None, :], np.arange(h)[:, None]
    inside = ((xs >= (x0 + lp)[:, None]) & (xs <= (x1 + rp)[:, None])
              & (ys >= (y0 + tp)[None, :]) & (ys <= (y1 + bp)[None, :]))
    soft = Image.fromarray(inside.astype(np.uint8) * 255).filter(ImageFilter.GaussianBlur(feather))
    m = np.asarray(soft, dtype=np.float32)[..., None] / 255
    return Image.fromarray((m * a + (1 - m) * b).clip(0, 255).astype(np.uint8))
