# Live-site mode: @cf/black-forest-labs/flux-1-schnell on Cloudflare Workers AI + seam repair (4 designs/style, 20 total)

Seam score: lower is better; about 1.0 means the wrap-around edge is as smooth as an average interior step, above 1.5 a line shows when the tile repeats.

| Style | Raw FLUX | After seam repair + colour lock | Calmest interior line of the raw image |
|---|---|---|---|
| bandhani | 2.09 ± 0.65 | 0.24 ± 0.16 | 0.32 ± 0.22 |
| batik | 2.08 ± 0.76 | 0.53 ± 0.23 | 0.61 ± 0.15 |
| ikat | 3.00 ± 1.49 | 0.44 ± 0.12 | 0.52 ± 0.15 |
| block_print | 2.58 ± 1.70 | 0.21 ± 0.10 | 0.27 ± 0.10 |
| paisley | 2.36 ± 1.57 | 0.30 ± 0.14 | 0.34 ± 0.14 |
| **All (20)** | 2.42 ± 1.22 | 0.34 ± 0.19 | 0.41 ± 0.19 |

Seam repair lowered the seam score in **20/20** designs. Paired sign-flip permutation test, 100,000 permutations: p < 0.00001.

How to read the last column: the repair moves the wrap-around edge onto the calmest interior column and row, whose step is naturally below the image average. That line is the floor a perfect repair can reach, so the repaired scores below 1.0 mean "as smooth as that interior line", not "smoother than the image". Check the 2×2 repeats in `cloud_tiling_comparison.jpg` as well.

## Colour accuracy

| | FLUX only (colour words in prompt) | With exact-colour lock |
|---|---|---|
| ΔE (CIE76) | 21.45 ± 14.48 | 10.22 ± 5.01 |

Colour lock lowered ΔE in **18/20** designs.

Time: 3.2 s per design for the API call, 57 ms for seam repair on CPU.
