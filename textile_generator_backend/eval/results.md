# Seam score ablation (stabilityai/sd-turbo, 1 step, 512x512, 4 seeds/style, cpu)

Lower is better; 1.0 means the wrap-around edge is as smooth as any interior pixel step.

| Style | Zero padding (baseline) | Circular padding (ours) | Reduction |
|---|---|---|---|
| bandhani | 2.79 ± 0.59 | 0.97 ± 0.02 | 65% |
| batik | 2.69 ± 0.36 | 1.03 ± 0.16 | 62% |
| ikat | 4.49 ± 0.30 | 1.02 ± 0.05 | 77% |
| block_print | 2.52 ± 0.16 | 1.13 ± 0.10 | 55% |
| paisley | 2.22 ± 0.41 | 0.98 ± 0.10 | 56% |
| **All (20 pairs)** | 2.94 ± 0.89 | 1.03 ± 0.10 | 65% |

Circular padding gave the lower seam score in **20/20** paired runs (same prompt and seed). Paired sign-flip permutation test, 100,000 permutations: p < 0.00001.

Mean generation time: 21.3 s per image on cpu (1 denoising step).
