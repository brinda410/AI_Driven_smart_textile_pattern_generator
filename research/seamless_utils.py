"""Standalone copies of two app helpers, so the research scripts run on Kaggle/Colab without the web app.

They mirror app/utils/generator.py:set_seamless and app/utils/metrics.py:seam_score exactly;
tests/test_api.py checks they stay identical.
"""
import numpy as np
from PIL import Image


def set_seamless(module, enabled: bool = True) -> int:
    """Switch every Conv2d in `module` to circular (toroidal) padding. Returns the count."""
    import torch.nn as nn
    count = 0
    for m in module.modules():
        if isinstance(m, nn.Conv2d):
            m.padding_mode = 'circular' if enabled else 'zeros'
            count += 1
    return count


def seam_score(image: Image.Image) -> float:
    """Wrap-around pixel jump / mean interior jump. ~1.0 means the seam is statistically invisible."""
    a = np.asarray(image.convert('RGB'), dtype=np.float32)
    interior = np.concatenate([
        np.abs(np.diff(a, axis=1)).ravel(),
        np.abs(np.diff(a, axis=0)).ravel(),
    ]).mean()
    wrap = np.concatenate([
        np.abs(a[:, 0] - a[:, -1]).ravel(),
        np.abs(a[0, :] - a[-1, :]).ravel(),
    ]).mean()
    if interior < 1e-6:
        return 1.0 if wrap < 1e-6 else float('inf')
    return round(float(wrap / interior), 3)
