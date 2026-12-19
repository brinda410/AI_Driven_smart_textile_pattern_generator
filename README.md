# Smart Textile · AI Pattern Studio

Generate **seamless, tileable Indian textile patterns** (Bandhani, Batik, Ikat, Block Print, Paisley) from a text prompt, two colours and an optional reference image. A distilled diffusion model runs **locally** and makes the tile repeat without a visible seam. Every result is **measured** for that.

![tiling comparison](textile_generator_backend/eval/tiling_comparison.png)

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

## Evaluation

`python evaluate.py --seeds 3` generates every style with the same prompt and seed twice, once with zero padding (baseline) and once with circular padding (ours). It writes `eval/results.md`, `eval/results.csv` and `eval/tiling_comparison.png`.

See [`eval/results.md`](textile_generator_backend/eval/results.md) for the measured numbers.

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
| A08 Integrity | Frontend and API served from one origin. Model weights loaded as `safetensors`. |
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

**Tests:** `cd textile_generator_backend && python -m pytest -q` runs 28 tests covering auth, lockout, CSRF, access control, validation, headers, CORS, rate limits, the seam metric and circular padding.

## Project layout

```
textile_generator_backend/   Flask API, generator, metrics, tests, evaluate.py
textile_generator_frontend/  React + TypeScript + Tailwind UI
research/texturegan/         CLIP-conditioned GAN prototype + 4,065-caption dataset index
```

## Research prototype: TextureGAN

`research/texturegan/` contains our CLIP-conditioned generator design (text embedding + optional image embedding + two colours + noise → 512×512, with circular-padded convolutions). It also holds the caption index for 4,065 images (abstract 1,885 · batik 1,626 · bandhani 554). Training it to a usable quality needs more GPU time than we had, so **the app does not use it**, and no trained weights or metrics are claimed for it.

## Limitations

- SD-Turbo is trained at 512×512. On a CPU one image takes a few seconds per step, and a GPU is much faster.
- Colours are passed to the model as nearest colour words, so palette matching is approximate.
- Model licence: SD-Turbo weights are under Stability AI's own licence (free for research and non-commercial use). Check its terms before any commercial use.
