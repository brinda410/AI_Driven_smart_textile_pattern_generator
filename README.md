<div align="center">

# Smart Textile · AI Pattern Studio

**Seamless, print-ready textile design with generative AI, from a text prompt to a mill-ready repeat file.**

![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![PyTorch](https://img.shields.io/badge/PyTorch-2.16-EE4C2C?logo=pytorch&logoColor=white)
![Diffusers](https://img.shields.io/badge/Diffusers-SD--Turbo-FFD21E?logo=huggingface&logoColor=black)
![Flask](https://img.shields.io/badge/Flask-3.1-000000?logo=flask&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![three.js](https://img.shields.io/badge/three.js-3D-000000?logo=threedotjs&logoColor=white)
![Tests](https://img.shields.io/badge/tests-75%20passing-2ea44f)
![Vulnerabilities](https://img.shields.io/badge/known%20vulnerabilities-0-2ea44f)
![License](https://img.shields.io/badge/license-MIT-blue)

### [🌐 Live demo: smart-textile.onrender.com](https://smart-textile.onrender.com)

[![Live demo](https://img.shields.io/badge/Live%20demo-smart--textile.onrender.com-46E3B7?logo=render&logoColor=white&style=for-the-badge)](https://smart-textile.onrender.com)

<sub>Free hosting: the first visit can take about a minute to wake the server. Click <b>Try it instantly as a guest</b>. The live site generates with <b>FLUX.1 schnell on Cloudflare's GPUs</b> (free tier, about 3 s per design) plus seam repair; the research model, SD-Turbo with circular padding, runs locally or via <code>run_public.bat</code> (see Deployment).</sub>

![Studio](docs/images/studio.jpg)

</div>

Smart Textile generates **seamless, tileable Indian textile patterns** (Bandhani, Batik, Ikat, Block Print, Paisley) from a prompt, two colours and an optional reference image. A distilled diffusion model runs **locally**, and every convolution in it wraps around the canvas, so the tile repeats without a visible seam. It then takes the design through the steps a textile mill needs: colour separation, colourways, half-drop repeats, print files at a chosen DPI, and a 3D preview of the fabric on a saree, curtain or table.

Every quality claim below is **measured**, with the scripts and raw data in the repository.

## Results at a glance

| What | Result | How it was measured |
|---|---|---|
| **Seam artefacts** | **2.94 → 1.03** seam score (−65%). Our method wins **20/20** paired runs, **p < 0.00001**. | Same prompt and seed with and without circular padding ([`evaluate.py`](textile_generator_backend/evaluate.py), [results](textile_generator_backend/eval/results.md)) |
| **Colour accuracy** | CIE ΔE **19.9 → 8.4** (−58%), better in **10/10** designs | Distance from the buyer's requested colours to the design's inks ([quality](textile_generator_backend/eval/quality.md)) |
| **Prompt fidelity** | CLIP score **32.9** seamless vs **32.0** baseline. Seamless costs nothing. | Independent CLIP ViT-B/32 judge |
| **Live site (cloud AI)** | FLUX seam score **2.42 → 0.34** after repair, better in **20/20**, **p < 0.00001**. ΔE **21.5 → 10.2** with colour lock. **3.2 s** per design | FLUX.1 schnell on Cloudflare + seam repair ([cloud results](textile_generator_backend/eval/cloud_results.md)) |
| **Latency** | **~21 s** per design on a laptop CPU, well under 1 s on a GPU | 1-step SD-Turbo, 512×512, float32 |
| **Quality gates** | **75** automated tests (59 backend + 16 frontend), **0** known vulnerabilities | pytest, Vitest, `pip-audit`, `npm audit` |

## Demo

| Seamless 3×3 repeat | Saree on a dress form | Physics tablecloth |
|---|---|---|
| ![repeat](docs/images/repeat.jpg) | ![saree](docs/images/3d_saree.jpg) | ![table](docs/images/3d_table.jpg) |

| From design to mill: rating, colour separation, colourways, print export, HD |
|---|
| ![production tools](docs/images/production.jpg) |

**Why it matters.** Below, the same prompt and seed are repeated 2×2. Ordinary zero padding leaves a visible grid; circular padding gives a continuous fabric.

![tiling comparison](textile_generator_backend/eval/tiling_comparison.jpg)

## Architecture

### System overview

```mermaid
flowchart LR
    subgraph Client["Browser · React 18 + TypeScript"]
        UI["Studio · History<br/>Production tools"]
        T3D["three.js 3D preview<br/>(lazy-loaded)"]
    end

    subgraph API["Flask 3 API · Waitress"]
        AUTH["Auth<br/>JWT cookie · CSRF<br/>lockout · rate limits"]
        GEN["Generation routes<br/>validation · ownership"]
        JOB["Background job<br/>one model lock"]
        TOOLS["Textile tools<br/>separation · colourways<br/>repeat export"]
        BANDIT["Thompson-sampling<br/>bandit"]
    end

    subgraph ML["ML core · PyTorch + diffusers"]
        SD["SD-Turbo<br/>circular padding<br/>(UNet + VAE)"]
        LOCK["Exact-colour lock"]
        HD["HD ×2 upscaler"]
        SCORE["Seam score<br/>CLIP judge"]
    end

    subgraph Store["Storage"]
        DB[("SQLite<br/>users · generations<br/>token blocklist")]
        FILES[("uploads/<br/>PNG, UUID names")]
        HF[("Hugging Face<br/>model cache")]
    end

    UI -- "same origin, HTTPS<br/>httpOnly cookie" --> AUTH
    UI --> GEN
    UI --> TOOLS
    GEN --> BANDIT
    GEN --> JOB
    JOB --> SD --> LOCK --> SCORE
    GEN --> HD
    SD -.weights.- HF
    JOB --> DB
    JOB --> FILES
    TOOLS --> FILES
    T3D -. texture .- FILES
```

### Lifecycle of one design

Generation takes 20 to 50 seconds on a CPU, longer than most proxy timeouts. So `POST /generate` returns `202 Accepted` at once and the client polls for the result.

```mermaid
sequenceDiagram
    autonumber
    actor U as Designer
    participant S as React SPA
    participant A as Flask API
    participant B as Bandit
    participant W as Worker thread
    participant M as SD-Turbo
    participant D as SQLite + files

    U->>S: prompt, style, colours, Generate
    S->>A: POST /api/generate (cookie + CSRF header)
    A->>A: validate input, rate limit
    A->>B: choose design direction for this style
    B-->>A: e.g. "heritage" (Thompson sample)
    A->>D: insert Generation(status=processing)
    A->>W: start job
    A-->>S: 202 {id}
    loop every 2 s
        S->>A: GET /api/status/{id}
        A-->>S: processing
    end
    W->>M: prompt (≤ 77 tokens), seed, 1 step, circular padding
    M-->>W: 512×512 tile
    W->>W: exact-colour lock, seam score, CLIP score
    W->>D: save PNG, status=completed + metrics
    S->>A: GET /api/status/{id}
    A-->>S: completed, image URL, seam, CLIP, time
    U->>S: 👍 / 👎
    S->>A: POST /api/generations/{id}/rating
    A->>B: posterior Beta(1+likes, 1+dislikes) updated
```

### ML pipeline

```mermaid
flowchart LR
    P["Prompt + style + motif<br/>+ colours + direction"] --> PB["Prompt builder<br/>ordered for CLIP's<br/>77-token limit"]
    PB --> TE["CLIP text encoder"]
    TE --> UNET["UNet · 1 denoising step<br/>circular padding"]
    N["Seeded noise"] --> UNET
    UNET --> VAE["VAE decoder<br/>circular padding"]
    VAE --> T["512×512 seamless tile"]
    T --> CL["Exact-colour lock<br/>ink mapping in Lab space"]
    CL --> Q["Seam score + CLIP score"]
    CL -. on request .-> UP["HD ×2: wrap-padded Lanczos<br/>+ img2img strength 0.3"]
    LORA["Textile LoRA<br/>(optional, LORA_PATH)"] -.-> UNET
```

### Data model

```mermaid
erDiagram
    USERS ||--o{ GENERATIONS : owns
    GENERATIONS ||--o{ GENERATIONS : "colourway / HD of (parent_id)"
    USERS {
        int id PK
        string username UK
        string email UK
        string password_hash "scrypt"
        int failed_logins
        datetime locked_until
    }
    GENERATIONS {
        int id PK
        int user_id FK
        text prompt
        string style
        string color_1
        string color_2
        int seed
        string status "processing | completed | failed"
        string model_used "what really produced the image"
        float seam_score
        float clip_score
        int gen_time_ms
        string variant "bandit's design direction"
        int rating "1 | -1"
        int parent_id
        int size
    }
    TOKEN_BLOCKLIST {
        int id PK
        string jti UK "revoked on logout"
    }
```

## Key design decisions

| Decision | Alternatives considered | Why this one |
|---|---|---|
| **SD-Turbo, 1 step** | SDXL or SD 1.5 at 25 to 50 steps | Runs on a laptop CPU in about 20 s, so no GPU is needed to demo or use it. 512 px tiles are enough for repeats, and HD ×2 covers large prints. |
| **Circular padding in every `Conv2d` (UNet + VAE)** | Blending seams afterwards, inpainting the edges, mirror tiling | It fixes the cause, not the symptom. The network sees the canvas as a torus, so edges are generated as neighbours. No extra compute, no mirror symmetry, and the effect is measured (−65%). |
| **Exact-colour lock as a post-process** | Colour words in the prompt only; ControlNet | Diffusion models only understand colour *words*. Re-inking in Lab space hits the buyer's exact colours (ΔE 19.9 → 8.4), keeps the shading, and is deterministic. |
| **Thompson sampling over prompt directions** | Fine-tuning on ratings; RLHF | It learns from a handful of 👍/👎 with no GPU and no retraining, balances exploring and exploiting, and shows what it has learned at `GET /api/learning`. |
| **Async job + polling** | Synchronous request; WebSockets | CPU generation is longer than typical proxy timeouts. Polling is simple and stateless. A model lock runs one generation at a time, so memory use stays bounded. |
| **JWT in an `httpOnly`, `SameSite=Strict` cookie + CSRF token** | Bearer token in `localStorage` | Injected JavaScript (XSS) can't read the token, and the double-submit CSRF token blocks cross-site requests. |
| **One origin: Flask serves the React build** | Separate frontend and API hosts | No CORS in production, strict cookies work, and it's one container to deploy. |
| **SQLite + SQLAlchemy** | PostgreSQL | No setup for a single node. Moving to Postgres only means changing `DATABASE_URL`. |
| **Independent CLIP judge** | Scoring with the generator's own text encoder | SD-Turbo uses OpenCLIP ViT-H. Judging with OpenAI CLIP ViT-B/32 means the model isn't grading its own work. |

## Features

### Generation
- **Five techniques** with motif sub-types, **12 curated palettes** in heritage and market groups, and **8 design starters** that set a complete product brief (bridal saree, summer kurta, festive dupatta, home cushion, resort scarf, menswear shirt, upholstery, kids wear).
- **Reference image** mode: image-to-image at strength 0.6, still seamless.
- **Variety by design.** Random seeds plus five design directions (heritage, luxury, contemporary, botanical, dense), so repeated prompts don't give the same image.

### Learning from feedback
Each (style, direction) pair keeps a Beta posterior over 👍/👎 ratings. The next design's direction is chosen by **Thompson sampling**: draw one sample from each posterior and take the highest. Directions people like get chosen more and more often, while rarely tried ones are still explored. A test simulates users who prefer one direction and checks the bandit picks it in more than 90% of draws ([`learning.py`](textile_generator_backend/app/utils/learning.py)).

### From design to mill ([`textile_tools.py`](textile_generator_backend/app/utils/textile_tools.py))

| Tool | What it does | Why a mill needs it |
|---|---|---|
| **Colour separation** | k-means finds the inks and their coverage, merging shades a printer can't tell apart. | One ink is one screen, so this gives the screen count and print cost. |
| **Colourways** | Re-colours a design into any palette. Inks are mapped by lightness with soft assignment, so shading and edges survive. | Mills sell one design in several colourways. |
| **Print-ready repeat** | Block, half-drop, half-brick or mirror repeat at a width in cm and 72, 150 or 300 DPI, with the DPI embedded in the file. | Goes straight to a digital textile printer. Half-drop hides grid lines on large panels. |
| **HD ×2** | Resizes with wrap-around padding (so resizing can't add a seam), then SD-Turbo redraws fine detail at 1024 px. | A 16 cm repeat at 150 DPI needs 945 px. |
| **Seam check** | Offsets the tile by half so its edges meet in the middle, next to the measured seam score. | A seam on fabric means a rejected print run. |
| **3D preview** | three.js with physics: a Verlet cloth curtain on a rod, and a tablecloth dropped onto a table with collision. Also a saree with pleats and a zari-bordered pallu, a kurta and a cushion. Soft shadows and a woven-thread bump map. | The buyer sees the print on the product before sampling. |

## Evaluation

All numbers come from `python evaluate.py` on a laptop CPU (SD-Turbo, 1 step, 512×512). The raw CSVs are committed next to the reports.

**Seam score** ([`metrics.py`](textile_generator_backend/app/utils/metrics.py)) = mean pixel jump across the wrap-around edge ÷ mean jump between neighbouring pixels inside the tile. 1.0 means the seam is statistically invisible; above about 1.5 a line shows when the tile repeats.

| Style | Zero padding (baseline) | Circular padding (ours) | Reduction |
|---|---|---|---|
| Bandhani | 2.79 ± 0.59 | 0.97 ± 0.02 | 65% |
| Batik | 2.69 ± 0.36 | 1.03 ± 0.16 | 62% |
| Ikat | 4.49 ± 0.30 | 1.02 ± 0.05 | 77% |
| Block print | 2.52 ± 0.16 | 1.13 ± 0.10 | 55% |
| Paisley | 2.22 ± 0.41 | 0.98 ± 0.10 | 56% |
| **All (20 pairs)** | **2.94 ± 0.89** | **1.03 ± 0.10** | **65%** |

Circular padding won all 20 paired runs. A paired sign-flip permutation test gives p < 0.00001; with all 20 pairs favouring it, the exact one-sided value is 2⁻²⁰ ≈ 1 × 10⁻⁶.

`python evaluate.py --quality --seeds 2`, on 10 designs with one curated palette per style:

| Question | Measure | Result |
|---|---|---|
| Does the design come out in the buyer's colours? | CIE ΔE to the requested colours (lower is better) | Model alone **19.9 ± 4.9** → with exact-colour lock **8.4 ± 2.7**, better in 10/10 |
| Does seamless tiling hurt prompt fidelity? | CLIP score (higher is better) | Zero padding **32.0 ± 2.8**, circular **32.9 ± 1.8**, circular + lock **32.5 ± 1.9** |

### Live-site mode: FLUX on Cloudflare + seam repair

`python evaluate.py --cloud --seeds 4`, on 20 designs (same prompts and palettes as above). FLUX has no circular padding, so every tile goes through seam repair (image quilting), then colour lock.

| Style | Raw FLUX | After seam repair + colour lock | Calmest interior line of the raw image |
|---|---|---|---|
| Bandhani | 2.09 ± 0.65 | 0.24 ± 0.16 | 0.32 ± 0.22 |
| Batik | 2.08 ± 0.76 | 0.53 ± 0.23 | 0.61 ± 0.15 |
| Ikat | 3.00 ± 1.49 | 0.44 ± 0.12 | 0.52 ± 0.15 |
| Block print | 2.58 ± 1.70 | 0.21 ± 0.10 | 0.27 ± 0.10 |
| Paisley | 2.36 ± 1.57 | 0.30 ± 0.14 | 0.34 ± 0.14 |
| **All (20)** | **2.42 ± 1.22** | **0.34 ± 0.19** | **0.41 ± 0.19** |

The repair lowered the seam score in **20/20** designs (paired sign-flip permutation test, p < 0.00001). Colour lock lowered ΔE in 18/20 designs, from **21.5 ± 14.5 to 10.2 ± 5.0**. The API call takes **3.2 s** and the repair **57 ms** on CPU.

**How to read the scores below 1.0.** The repair moves the wrap-around edge onto the calmest interior column and row, and those lines naturally step less than the image average. The last column is that floor, the best a perfect repair can reach. So the repaired numbers mean "as smooth as the image's own calmest line", not "smoother than the image", and the two methods' seam scores aren't directly comparable. **Known weakness:** designs built on long straight grid lines (tiled squares, borders) can show a slightly misaligned line where the repair cuts across them. The seam score doesn't catch this, but it's visible in the 2×2 repeats in [`cloud_tiling_comparison.jpg`](textile_generator_backend/eval/cloud_tiling_comparison.jpg). Circular padding has no such issue, which is why it stays the research method.

## Security (OWASP Top 10)

| Risk | What is done |
|---|---|
| A01 Broken access control | Every generation, image and history route requires login and checks ownership (no IDOR). Image names are random UUIDs. |
| A02 Cryptographic failures | Passwords hashed with scrypt. JWT in an `HttpOnly`, `SameSite=Strict` cookie (`Secure` in production), never in `localStorage`. Secrets come from the environment. |
| A03 Injection | Allow-lists for styles and patterns, hex colour checks, length and range limits. SQLAlchemy is parameterised. Uploaded images are decoded and re-encoded, never used as paths. |
| A04 Insecure design | Request size cap, image type, size and pixel-count limits (decompression-bomb guard), one generation at a time. |
| A05 Misconfiguration | CORS restricted to the frontend origin. CSP, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy and Permissions-Policy. Generic errors with no stack traces. Production WSGI server. |
| A06 Vulnerable components | Pinned versions. `pip-audit` and `npm audit` report 0 known vulnerabilities. |
| A07 Auth failures | Password policy. Lockout after 5 failures for 15 minutes. Rate limits per client IP, with opt-in `TRUSTED_PROXIES` so limits stay per visitor behind a hosting proxy without letting clients spoof their IP. Identical responses for unknown user and wrong password. Logout revokes the token server-side. CSRF double-submit token. |
| A08 Integrity | One origin for UI and API. SD-Turbo weights loaded as `safetensors`. The CLIP judge is loaded with PyTorch's `weights_only` loader, which cannot run code. |
| A09 Logging | An `audit` logger records sign-up, login success and failure, lockout and logout, with IP. |
| A10 SSRF | The server makes no outbound requests based on user input. |

## API

All routes are under `/api`, use the session cookie, and need the `X-CSRF-TOKEN` header on state-changing requests.

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/register`, `/login`, `/logout` | Account and session (rate-limited, lockout) |
| `GET` | `/me`, `/health`, `/styles` | Current user, model status, style catalogue |
| `POST` | `/generate` | Start a design → `202 {id}` |
| `GET` | `/status/{id}` | Poll status, image URL and metrics |
| `GET` | `/history`, `/stats` | Your designs and aggregate metrics |
| `DELETE` | `/generations/{id}` | Delete a design (owner only) |
| `POST` | `/generations/{id}/rating` | 👍 / 👎, feeds the bandit |
| `GET` | `/learning` | What the bandit has learned, per style |
| `GET` | `/generations/{id}/palette` | Colour separation (inks, coverage, screens) |
| `POST` | `/generations/{id}/colourway` | Re-colour into a new palette |
| `GET` | `/generations/{id}/export` | Print file: `layout`, `width_cm`, `dpi` |
| `POST` | `/generations/{id}/hd` | HD ×2 version for print |

## Getting started

**Windows, one click:** `run_project.bat` creates the environment on first run, starts both servers and opens http://localhost:5173.

**Manual:**

```bash
cd textile_generator_backend
python -m venv .venv && .venv\Scripts\activate        # macOS/Linux: source .venv/bin/activate
pip install torch==2.16.0 --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
python app.py                                         # API on http://127.0.0.1:8000

cd ../textile_generator_frontend
npm ci && npm run dev                                 # UI on http://localhost:5173
```

The model (`stabilityai/sd-turbo`, about 2.6 GB) downloads once on the first generation. Set `GENERATOR_BACKEND=procedural` in `.env` to run without it; that mode is a non-ML renderer and its results are labelled as such.

**Tests:**

```bash
cd textile_generator_backend && python -m pytest -q     # 59 tests
cd textile_generator_frontend && npm test               # 16 tests
```

The backend tests cover:
- auth, lockout, CSRF, access control, validation, headers, CORS, rate limits and proxy handling
- the seam metric and circular padding
- colour separation, colourways and colour-lock accuracy
- HD upscaling that stays seamless
- repeat layouts and print size
- the learning loop

The frontend tests cover history, the production tools and palette contrast.

## Deployment

### Docker (anywhere)

```bash
docker build -t smart-textile .
docker run -p 8000:8000 -v textile-data:/data \
  -e SECRET_KEY=... -e JWT_SECRET_KEY=... -e COOKIE_SECURE=false smart-textile
```

One container: a Node stage builds the React app, and the Python stage serves it with the API as a non-root user, with a health check. Behind HTTPS, drop `COOKIE_SECURE=false`.

### Render (one click, free)

[`render.yaml`](render.yaml) is a Render Blueprint.

1. In the [Render dashboard](https://dashboard.render.com), choose **New → Blueprint** and select this repository.
2. Click **Apply**. Render builds the Dockerfile, generates `SECRET_KEY` and `JWT_SECRET_KEY`, and sets `TRUSTED_PROXIES=1`.
3. Open `https://<service-name>.onrender.com`.

> **The free plan has 512 MB of RAM**, and SD-Turbo needs about 4 GB. So the live site sends generation to **FLUX.1 schnell on Cloudflare Workers AI** (`GENERATOR_BACKEND=cloudflare`), which has a free daily allowance and needs no card. Set `CF_ACCOUNT_ID` and `CF_API_TOKEN` (a token with the Workers AI template) in the service's Environment.
>
> FLUX has no circular padding, so each tile goes through **seam repair** (`app/utils/seamless.py`). The tile is shifted so its new edges are the calmest interior column and row, then the old edges are covered by the original image, cut along minimum-error paths (image quilting, Efros & Freeman 2001). In a 5-style check, raw FLUX tiles scored 1.8 to 2.9 and repaired tiles 0.2 to 0.7, with no visible seam in 2×2 repeats. Because the shift picks the calmest line, the score flatters the repair a little, so look at the repeat too. If the allowance runs out or the token is missing, generation falls back to the labelled procedural renderer.
>
> On an instance with at least 4 GB of RAM you can instead run the research model itself: `GENERATOR_BACKEND=diffusion` and `CLIP_SCORE=true`.
>
> Free services sleep after 15 minutes without traffic, so the first visit after that takes about a minute. There's no persistent disk on the free plan, so accounts reset on each deploy.

### Public link to the full AI, from your own machine (free)

**Full AI demo: https://removal-marrow-glove.ngrok-free.dev** (online while the author's laptop runs it)

`run_public.bat` builds the site, starts the full SD-Turbo app with one-click guest login, and publishes it at a
permanent free [ngrok](https://ngrok.com) address. Visitors click **Visit Site** on ngrok's one-time notice, then
**Try it instantly as a guest**. The first design takes a few minutes on a laptop CPU while the model loads, then
about 20 to 50 seconds each.

One-time setup: `winget install --id Ngrok.Ngrok -e`, then `ngrok config add-authtoken <token>` from the ngrok
dashboard. Put your own free dev domain in `DOMAIN=` at the top of `run_public.bat`, and run `run_project.bat`
once to install dependencies.

## Project structure

```
├── textile_generator_backend/
│   ├── app/
│   │   ├── routes/          auth.py · generation.py (API, background jobs)
│   │   ├── models/          SQLAlchemy models + forward migrations
│   │   └── utils/           generator.py (SD-Turbo, circular padding, HD)
│   │                        textile_tools.py (separation, colourways, repeats, colour lock)
│   │                        learning.py (Thompson sampling) · metrics.py (seam score)
│   │                        clip_score.py (independent CLIP judge)
│   ├── tests/               59 pytest tests
│   ├── eval/                measured results (Markdown + CSV + images)
│   └── evaluate.py          seam ablation and quality evaluation
├── textile_generator_frontend/
│   └── src/
│       ├── components/      generator (studio, preview, 3D, production tools), auth, history
│       ├── hooks/ services/ state and typed API client
│       └── test/            16 Vitest tests
├── research/
│   ├── train_lora.py        LoRA fine-tuning on the 4,065-image dataset
│   └── texturegan/          CLIP-conditioned GAN prototype + caption index
├── Dockerfile · render.yaml · run_project.bat
```

## Research

- **Fine-tuning (LoRA).** [`research/train_lora.py`](research/train_lora.py) fine-tunes SD-Turbo on our 4,065 captioned textile images (abstract 1,885 · batik 1,626 · bandhani 554). The 869M-parameter UNet stays frozen; rank-16 adapters in its attention layers give **3.3M trainable parameters and a 13 MB file**, trained with circular padding on. It has been smoke-tested end to end on CPU (train, save, load into the app, generate). A full GPU run is planned, so no fine-tuned quality numbers are claimed yet.
- **TextureGAN prototype.** [`research/texturegan/`](research/texturegan) holds our CLIP-conditioned generator design (text embedding, optional image embedding, two colours and noise → 512×512, with circular-padded convolutions). It isn't trained to a usable quality, so the app doesn't use it.

## Limitations and roadmap

- **GPU fine-tuning.** The LoRA hasn't had a full GPU run yet; next is training it and re-running the evaluation before and after.
- **Human evaluation.** Quality is measured automatically (seam, ΔE, CLIP). A blind study with designers is the next step.
- **Scale.** One generation runs at a time with SQLite on a single node. Multiple workers would need a job queue (for example Redis + RQ) and Postgres.
- **Seam repair on grids.** On the live site, designs built on long straight grid lines can show a slightly misaligned line where the repair cuts. A hosted model that supports circular padding, or a repair that detects the repeat period, would remove it.
- **CPU latency.** About 21 s per design on a laptop CPU, and HD ×2 takes about 3 minutes. On a GPU these take under a second and a few seconds.
- **Licence.** SD-Turbo weights are under Stability AI's own licence (free for research and non-commercial use). Check its terms before any commercial use.

## License

Code is under the [MIT License](LICENSE). The model weights keep their own licences.
