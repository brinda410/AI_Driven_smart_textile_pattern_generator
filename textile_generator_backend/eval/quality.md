# Colour accuracy and prompt match (stabilityai/sd-turbo, 1 step, 10 images per condition)

## Exact-colour lock

CIE76 ΔE between each requested colour and the closest major ink in the design (lower is better; < 10 reads as the same colour, < 2.3 is a just-noticeable difference).

| | Model only (colour words in prompt) | With exact-colour lock |
|---|---|---|
| ΔE | 19.9 ± 4.9 | 8.4 ± 2.7 |

Colour lock lowered ΔE in **10/10** designs (mean 19.9 → 8.4, 58% lower).

## Does seamless tiling cost prompt fidelity?

CLIP score (independent CLIP ViT-B/32 judge, 100 × cosine similarity; higher is better).

| Zero padding | Circular padding (ours) | Circular + colour lock |
|---|---|---|
| 32.0 ± 2.8 | 32.9 ± 1.8 | 32.5 ± 1.9 |

Mean difference circular − zero: +0.89 CLIP points (paired, 10 prompt/seed pairs).
