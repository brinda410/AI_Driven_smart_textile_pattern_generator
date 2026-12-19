# Smart Textile · AI Pattern Studio

Generate **seamless, tileable Indian textile patterns** (Bandhani, Batik, Ikat, Block Print, Paisley) from a text prompt, two colours and an optional reference image. A distilled diffusion model runs **locally** and makes the tile repeat without a visible seam. Every result is **measured** for that.

![tiling comparison](textile_generator_backend/eval/tiling_comparison.jpg)

## How it works

```
React + Vite (login, studio, history) ──same origin──▶ Flask API (JWT cookie auth, SQLite)
                                                         │
                                       background thread │ prompt builder (style + pattern + colour words)
                                                         ▼
                                  Stable Diffusion Turbo (diffusers, 1-4 steps, 512×512)
                                  └─ every Conv2d in UNet + VAE switched to circular padding
                                                         │
                                         seam score + time + model recorded per image
```

**Why circular padding makes tiles seamless.** A convolution with zero padding sees black beyond the canvas edge, so the left and right edges are generated independently, and a seam shows when the tile repeats. With `padding_mode='circular'` the canvas is treated as a torus: the right edge's neighbourhood *is* the left edge, during both denoising (UNet) and decoding (VAE). See `set_seamless()` in [`generator.py`](textile_generator_backend/app/utils/generator.py).

**Seam score** ([`metrics.py`](textile_generator_backend/app/utils/metrics.py)) = mean pixel jump across the wrap-around edge ÷ mean jump between ordinary neighbouring pixels. A score of 1.0 means the seam is statistically invisible, and above roughly 1.5 a line shows when the tile repeats.

**Reference image.** With a reference image, the same pipeline runs image-to-image (strength 0.6), so the output keeps the reference's palette and layout and stays seamless.

## Colour accuracy, HD and prompt match

- **Exact-colour lock.** A diffusion model only reads colour *words*, so "#3b0764" comes out as some navy. With the lock on (default), the design is re-inked after generation with exactly the buyer's colours. Each ink keeps its shading, and a two-ink design stays two-ink. Accuracy is measured as CIE ΔE in [`eval/quality.md`](textile_generator_backend/eval/quality.md).
- **HD ×2 for print.** The tile is enlarged to 1024 px with *wrap-around* padding, so resizing can't create a seam. SD-Turbo then redraws fine detail in a light image-to-image pass (strength 0.3), with circular padding still on. Without it, a 16 cm repeat at 150 DPI stretches a 512 px tile 1.85×, and the export panel shows that warning.
- **CLIP prompt match.** Every AI result is scored by an *independent* judge, OpenAI CLIP ViT-B/32, not the encoder that conditioned the generator: `100 × cos(image, text)`, the CLIPScore of Hessel et al. 2021.
- **Prompt budget.** CLIP reads only 77 tokens and silently drops the rest, so prompt parts are ordered by importance: the user's words, then colours, technique, motif, then design direction.

## Learning from feedback

Every generation is made with one of five **design directions** (heritage, luxury, contemporary, botanical, dense), each a set of aesthetic prompt modifiers. Users rate results 👍 / 👎. For each (style, direction) the ratings form a Beta posterior `Beta(1 + likes, 1 + dislikes)`, and the direction for the next design is chosen by **Thompson sampling**: draw one sample from each posterior and take the highest. Directions people like get chosen more and more often, while rarely tried ones still get explored. No retraining of the diffusion model is needed, and what has been learned is shown live in the studio and at `GET /api/learning`. See [`learning.py`](textile_generator_backend/app/utils/learning.py). A test simulates users who prefer one direction and checks that the bandit picks it in more than 90% of draws.

## From design to mill

These are the steps a textile unit takes after a design is approved, built into the studio ([`textile_tools.py`](textile_generator_backend/app/utils/textile_tools.py)):

| Tool | What it does | Why it matters |
|---|---|---|
| **Colour separation** | k-means finds the dominant inks and their coverage, merging shades a printer could not tell apart. | Each ink is one screen in screen or rotary printing, so this gives the screen count and print cost. |
| **Colourways** | Re-colours a design into any of 12 curated palettes. Inks are mapped by lightness with soft assignment, so shading and anti-aliased edges survive. | Mills sell one design in several colourways. |
| **Print-ready repeat** | Exports block, half-drop, half-brick or mirror repeat at a chosen width (cm) and DPI, with the DPI embedded. | Ready for a digital textile printer's RIP. Half-drop hides grid lines on large panels. |
| **Seam check** | Shifts the tile by half so its edges meet in the centre (a designer's "offset" check), next to the measured seam score. | A seam on fabric means a rejected print run. |
| **3D preview** | three.js, with physics where cloth moves freely: a Verlet-simulated curtain swaying on a rod, and a tablecloth dropped onto a table that settles into corner folds (cloth-to-table collision). Also a saree with pleats and a body-hugging pallu with zari borders, a kurta and a cushion on a dress form. Studio lighting, soft shadows, woven-thread bump map. | Lets the buyer see the print on the product before sampling. |

**Design starters** set a complete brief (prompt, technique, motif, palette) for a real product: bridal saree, summer kurta, festive dupatta, home cushion, resort scarf, menswear shirt, upholstery, kids wear. Palettes come in two groups: heritage dye families and current market colour stories.

## Evaluation

`python evaluate.py --seeds 4` generates every style with the same prompt and seed twice, once with zero padding (baseline) and once with circular padding (ours), and measures the seam score of each. Measured on SD-Turbo, 1 step, 512×512, laptop CPU ([raw CSV](textile_generator_backend/eval/results.csv)):

| Style | Zero padding (baseline) | Circular padding (ours) | Reduction |
|---|---|---|---|
| Bandhani | 2.79 ± 0.59 | 0.97 ± 0.02 | 65% |
| Batik | 2.69 ± 0.36 | 1.03 ± 0.16 | 62% |
| Ikat | 4.49 ± 0.30 | 1.02 ± 0.05 | 77% |
| Block print | 2.52 ± 0.16 | 1.13 ± 0.10 | 55% |
| Paisley | 2.22 ± 0.41 | 0.98 ± 0.10 | 56% |
| **All (20 pairs)** | **2.94 ± 0.89** | **1.03 ± 0.10** | **65%** |

- Circular padding gave the lower seam score in **20 of 20** paired runs.
- A paired sign-flip permutation test gives **p < 0.00001**. With all 20 pairs favouring it, the exact one-sided value is 2⁻²⁰ ≈ 1×10⁻⁶.
- Our tiles score about 1.0, so the repeat edge is statistically as smooth as the inside of the image.
- Mean time is 21.3 s per image on a laptop CPU.

`python evaluate.py --quality --seeds 2` answers two more questions on 10 designs (one curated palette per style; [`eval/quality.md`](textile_generator_backend/eval/quality.md), [raw CSV](textile_generator_backend/eval/quality.csv)):

| Question | Measure | Result |
|---|---|---|
| Does the design come out in the buyer's colours? | CIE ΔE to the requested colours (lower is better) | Model alone **19.9 ± 4.9** → with exact-colour lock **8.4 ± 2.7**. That's 58% lower, and better in 10/10 designs. |
| Does seamless tiling hurt prompt fidelity? | CLIP score from an independent ViT-B/32 judge (higher is better) | Zero padding **32.0 ± 2.8**, circular padding **32.9 ± 1.8**, circular + lock **32.5 ± 1.9**. No loss. |

## Security (OWASP Top 10)

| Risk | What is done |
|---|---|
| A01 Broken access control | Every generation, image, status and history route requires login and checks ownership (no IDOR). Image names are random UUIDs. |
| A02 Cryptographic failures | Passwords hashed with scrypt. JWT in an `HttpOnly`, `SameSite=Strict` cookie (`Secure` in production), never in `localStorage`. Secrets come from the environment and are never committed. |
| A03 Injection | All input validated: hex colours, style/pattern allow-lists, prompt length, integer seed range. SQLAlchemy is parameterised. Reference images are decoded and re-encoded, never used as file paths. |
| A04 Insecure design | Request size cap, image type/size/pixel-count limits (decompression-bomb guard), one generation at a time. |
| A05 Misconfiguration | CORS restricted to the frontend origin. CSP, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy and Permissions-Policy headers set. Generic error messages with no stack traces. Debug server off (Waitress). |
| A06 Vulnerable components | Pinned versions. `pip-audit` and `npm audit` both report **0 known vulnerabilities**. |
| A07 Auth failures | Password policy (8+ chars, mixed case, digit, not the username). Lockout after 5 failures for 15 minutes. Rate limits (10 logins/min, 10 sign-ups/hour). Identical errors and timing for wrong user vs wrong password. Logout revokes the token server-side. CSRF double-submit token on every state-changing request. |
| A08 Integrity | Frontend and API served from one origin. SD-Turbo weights loaded as `safetensors`. The CLIP judge ships only as `pytorch_model.bin`, loaded by transformers with PyTorch's `weights_only` loader, which cannot execute code. |
| A09 Logging | `audit` logger records sign-up, login success/failure, lockout and logout, with IP. |
| A10 SSRF | The server makes no outbound requests based on user input. The old third-party image API call was removed. |

## Run it

**Windows, one click:** `run_project.bat` creates the environment on first run, starts both servers and opens http://localhost:5173.

**Manual:**

```bash
cd textile_generator_backend
python -m venv .venv && .venv\Scripts\activate
pip install torch==2.16.0 --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
python app.py                      # API on http://127.0.0.1:8000

cd ../textile_generator_frontend
npm ci && npm run dev              # UI on http://localhost:5173
```

On the first generation the model (`stabilityai/sd-turbo`, ~2.6 GB) is downloaded once from Hugging Face and cached. Set `GENERATOR_BACKEND=procedural` in `textile_generator_backend/.env` to run without the model. That mode is a non-ML motif renderer, and its results are clearly labelled as such.

**Docker (deployment):**

```bash
docker build -t smart-textile .
docker run -p 8000:8000 -v textile-data:/data \
  -e SECRET_KEY=... -e JWT_SECRET_KEY=... -e COOKIE_SECURE=false smart-textile
```

Behind HTTPS, drop `COOKIE_SECURE=false`.

**Tests:**
- `cd textile_generator_backend && python -m pytest -q` runs 50 backend tests covering:
  - auth, lockout, CSRF, access control, validation, security headers, CORS and rate limits
  - the seam metric and circular padding
  - colour separation, colourways and colour-lock accuracy
  - HD upscaling that stays seamless
  - the four repeat layouts, print size and DPI
  - the learning loop
- `cd textile_generator_frontend && npm test` runs 16 frontend tests (Vitest and Testing Library) covering:
  - history delete and confirm
  - production tools: rating, colourways, export limits and the HD warning
  - palette contrast checks

## Project layout

```
textile_generator_backend/   Flask API, generator, metrics, tests, evaluate.py
textile_generator_frontend/  React + TypeScript + Tailwind UI
research/texturegan/         CLIP-conditioned GAN prototype + 4,065-caption dataset index
```

## Fine-tuning on our dataset (LoRA)

[`research/train_lora.py`](research/train_lora.py) fine-tunes SD-Turbo on our 4,065 captioned textile images with LoRA. The 869M-parameter UNet is frozen, and rank-16 adapters train in its attention layers: **3.3M trainable parameters, a 13 MB file**. Training runs with circular padding on, so the adapter learns under the same convolution behaviour as inference.

- It reads `research/texturegan/all_image_captions.csv` directly on Kaggle (free T4 GPU, about 1 h for 2,000 steps).
- To use the result, put the output folder next to the app and set `LORA_PATH=<folder>` in `.env`. Results are then labelled `+ <lora name>`.
- The script has been smoke-tested end to end on CPU: train, save, load into the app and generate. The full training run is still to be done on a GPU, so no fine-tuned quality numbers are claimed yet.

## Research prototype: TextureGAN

`research/texturegan/` contains our CLIP-conditioned generator design (text embedding + optional image embedding + two colours + noise → 512×512, with circular-padded convolutions). It also holds the caption index for 4,065 images (abstract 1,885 · batik 1,626 · bandhani 554). Training it to a usable quality needs more GPU time than we had, so **the app does not use it**, and no trained weights or metrics are claimed for it.

## Limitations

- SD-Turbo is trained at 512×512. On a laptop CPU one image takes about 25 s (1 step, float32); a GPU takes well under a second.
- Colours are passed to the model as nearest colour words, so palette matching is approximate.
- Model licence: SD-Turbo weights are under Stability AI's own licence (free for research and non-commercial use). Check its terms before any commercial use.
