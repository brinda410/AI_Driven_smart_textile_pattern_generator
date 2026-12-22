"""Production tools a textile mill needs after a design is approved.

- Colour separation: the dominant ink colours and how much of the print each covers.
  In screen / rotary printing every colour is one screen, so this is the screen count.
- Colourways: the same design re-coloured into a new palette, keeping its shading.
- Print-ready repeats: the tile laid out as block, half-drop, half-brick or mirror repeat,
  at a physical width and DPI, ready for a digital textile printer's RIP.
"""
import numpy as np
from PIL import Image, ImageOps

LAYOUTS = ('block', 'half_drop', 'half_brick', 'mirror')
MAX_EXPORT_PX = 6000


def wrap_resize(tile: Image.Image, size: int) -> Image.Image:
    """Resize a seamless tile without creating a seam: pad with wrapped-around pixels first,
    so the resampling filter sees the opposite edge as the neighbour, then crop back."""
    arr = np.asarray(tile.convert('RGB'))
    pad = max(4, tile.width // 16)
    padded = Image.fromarray(np.pad(arr, ((pad, pad), (pad, pad), (0, 0)), mode='wrap'))
    scale = size / tile.width
    big = padded.resize((round(padded.width * scale), round(padded.height * scale)), Image.Resampling.LANCZOS)
    off = round(pad * scale)
    return big.crop((off, off, off + size, off + size))


def _kmeans(pixels: np.ndarray, k: int, iters: int = 20, seed: int = 0):
    """Plain k-means with k-means++ init. pixels: (n, 3) float32. Returns (centres, labels)."""
    rng = np.random.default_rng(seed)
    centres = [pixels[rng.integers(len(pixels))]]
    for _ in range(1, k):
        d = np.min(((pixels[:, None, :] - np.array(centres)[None]) ** 2).sum(-1), axis=1)
        if d.sum() == 0:
            break
        centres.append(pixels[rng.choice(len(pixels), p=d / d.sum())])
    centres = np.array(centres, dtype=np.float32)
    for _ in range(iters):
        labels = ((pixels[:, None, :] - centres[None]) ** 2).sum(-1).argmin(1)
        new = np.array([pixels[labels == i].mean(0) if np.any(labels == i) else centres[i] for i in range(len(centres))])
        if np.allclose(new, centres, atol=0.5):
            break
        centres = new.astype(np.float32)
    labels = ((pixels[:, None, :] - centres[None]) ** 2).sum(-1).argmin(1)
    return centres, labels


def _hex(rgb) -> str:
    return '#{:02x}{:02x}{:02x}'.format(*(int(round(v)) for v in np.clip(rgb, 0, 255)))


def hex_to_rgb(hex_colour: str) -> np.ndarray:
    return np.array([int(hex_colour[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)


def _luma(rgb) -> float:
    return float(0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2])


def extract_palette(image: Image.Image, k: int = 6) -> list[dict]:
    """Dominant colours with coverage, largest first (colour separation)."""
    small = np.asarray(image.convert('RGB').resize((96, 96), Image.Resampling.BILINEAR), dtype=np.float32).reshape(-1, 3)
    centres, labels = _kmeans(small, k)
    counts = np.bincount(labels, minlength=len(centres)).astype(np.float64)
    # Merge inks a printer could not tell apart (closer than ~25 RGB units) into one screen
    inks: list[list] = []
    for i in np.argsort(-counts):
        if counts[i] == 0:
            continue
        for ink in inks:
            if np.linalg.norm(ink[0] - centres[i]) < 25:
                ink[0] = (ink[0] * ink[1] + centres[i] * counts[i]) / (ink[1] + counts[i])
                ink[1] += counts[i]
                break
        else:
            inks.append([centres[i].astype(np.float64), counts[i]])
    inks.sort(key=lambda ink: -ink[1])
    total = sum(ink[1] for ink in inks)
    return [{'hex': _hex(c), 'coverage': round(float(n / total), 4)} for c, n in inks]


def recolour(image: Image.Image, palette: list[str]) -> Image.Image:
    """Colourway: cluster the design into len(palette) inks, then map inks to the new colours
    in order of lightness (dark ink -> darkest new colour). Each pixel keeps its offset from
    its ink's centre, so shading and texture inside a motif survive the recolour."""
    image = image.convert('RGB')
    rgb = np.asarray(image, dtype=np.float32)
    h, w_, _ = rgb.shape
    k = len(palette)
    sample = np.asarray(image.resize((96, 96), Image.Resampling.BILINEAR), dtype=np.float32).reshape(-1, 3)
    centres, _ = _kmeans(sample, k)
    src_order = sorted(range(len(centres)), key=lambda i: _luma(centres[i]))
    targets = sorted((hex_to_rgb(c) for c in palette), key=_luma)
    mapping = np.zeros_like(centres)
    for rank, i in enumerate(src_order):
        mapping[i] = targets[min(rank, len(targets) - 1)]
    flat = rgb.reshape(-1, 3)
    out = np.empty_like(flat)
    for start in range(0, len(flat), 65536):  # chunked to bound memory
        chunk = flat[start:start + 65536]
        # Soft assignment: an anti-aliased edge pixel between two inks stays between the two new inks
        d2 = ((chunk[:, None, :] - centres[None]) ** 2).sum(-1)
        w = np.exp(-(d2 - d2.min(1, keepdims=True)) / (2 * 30.0 ** 2))
        w /= w.sum(1, keepdims=True)
        out[start:start + 65536] = w @ mapping + (chunk - w @ centres) * 0.6
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8).reshape(h, w_, 3))


def repeat_tile(tile: Image.Image, layout: str, cols: int, rows: int) -> Image.Image:
    """Lay the tile out cols x rows in one of the standard textile repeat structures."""
    return _fill(tile, layout, tile.width * cols, tile.height * rows)


def _fill(tile: Image.Image, layout: str, width: int, height: int) -> Image.Image:
    """A width x height canvas filled with the repeat, starting at the top-left corner.
    Tiles that cross the edge are clipped by paste, so no larger canvas is ever built."""
    if layout not in LAYOUTS:
        raise ValueError('Unknown layout')
    tile = tile.convert('RGB')
    tw, th = tile.size
    cols, rows = -(-width // tw), -(-height // th)
    canvas = Image.new('RGB', (width, height))
    flipped_h = ImageOps.mirror(tile)
    flipped_v = ImageOps.flip(tile)
    flipped_hv = ImageOps.flip(flipped_h)
    for c in range(-1, cols + 1):
        for r in range(-1, rows + 1):
            x, y, t = c * tw, r * th, tile
            if layout == 'half_drop' and c % 2:
                y += th // 2
            elif layout == 'half_brick' and r % 2:
                x += tw // 2
            elif layout == 'mirror':
                t = [[tile, flipped_h], [flipped_v, flipped_hv]][r % 2][c % 2]
            canvas.paste(t, (x, y))
    return canvas


def print_file(tile: Image.Image, layout: str, width_cm: float, dpi: int) -> Image.Image:
    """A square print panel width_cm wide at dpi, filled with the chosen repeat.
    The design repeat is kept at 16 cm (a common repeat size), so a wider panel holds more repeats."""
    px = round(width_cm / 2.54 * dpi)
    if px > MAX_EXPORT_PX:
        raise ValueError(f'That is {px}px; the limit is {MAX_EXPORT_PX}px. Lower the width or DPI.')
    repeat_px = max(64, round(16 / 2.54 * dpi))
    panel = _fill(wrap_resize(tile, repeat_px), layout, px, px)
    panel.info['dpi'] = (dpi, dpi)
    return panel


def lock_palette(image: Image.Image, ground: str, motif: str) -> Image.Image:
    """Exact-colour lock: re-ink the design with the user's two colours plus a deeper outline
    shade of the darker one, so the printed colours are the ones the buyer asked for."""
    a, b = hex_to_rgb(ground), hex_to_rgb(motif)
    dark, light = (a, b) if _luma(a) <= _luma(b) else (b, a)
    # A two-ink design gets two inks; a richer one also gets a deep outline shade of the darker colour
    inks = sum(1 for c in extract_palette(image, 6) if c['coverage'] >= 0.05)
    palette = [_hex(dark), _hex(light)] if inks <= 2 else [_hex(dark * 0.55), _hex(dark), _hex(light)]
    return recolour(image, palette)


def _lab(rgb: np.ndarray) -> np.ndarray:
    """sRGB (0-255) -> CIE L*a*b* (D65)."""
    c = rgb / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    xyz = c @ np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]]).T
    xyz /= np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def colour_error(image: Image.Image, requested: list[str]) -> float:
    """Mean CIE76 Delta-E between each requested colour and the closest major ink (>=5% coverage)
    in the image. Below ~10 reads as the same colour family; below ~2.3 is a just-noticeable difference."""
    inks = [c for c in extract_palette(image, 6) if c['coverage'] >= 0.05]
    ink_lab = _lab(np.array([hex_to_rgb(c['hex']) for c in inks]))
    req_lab = _lab(np.array([hex_to_rgb(h) for h in requested]))
    return float(np.mean([np.min(np.linalg.norm(ink_lab - r, axis=1)) for r in req_lab]))
