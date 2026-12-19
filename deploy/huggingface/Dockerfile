# Hugging Face Spaces (free CPU: 2 vCPU, 16 GB RAM): the full AI app, models baked into the image.
FROM node:20-alpine AS web
WORKDIR /web
COPY textile_generator_frontend/package*.json ./
RUN npm ci
COPY textile_generator_frontend/ ./
RUN npm run build

FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 FLASK_ENV=production HOST=0.0.0.0 PORT=7860 \
    HF_HOME=/app/hf-cache DATABASE_URL=sqlite:////tmp/textile.db \
    GENERATOR_BACKEND=diffusion CLIP_SCORE=true DEMO_LOGIN=true TRUSTED_PROXIES=1 \
    COOKIE_SAMESITE=None FRAME_ANCESTORS=https://huggingface.co
WORKDIR /app/textile_generator_backend
COPY textile_generator_backend/requirements.txt .
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir -r requirements.txt
# Download SD-Turbo and CLIP at build time so the first visitor does not wait for them.
RUN python -c "from diffusers import AutoPipelineForText2Image as P; P.from_pretrained('stabilityai/sd-turbo', variant='fp16'); \
from transformers import CLIPModel, CLIPProcessor; CLIPModel.from_pretrained('openai/clip-vit-base-patch32'); CLIPProcessor.from_pretrained('openai/clip-vit-base-patch32')"
COPY textile_generator_backend/ .
COPY --from=web /web/dist /app/textile_generator_frontend/dist
RUN useradd -m -u 1000 app && mkdir -p uploads && chown -R app uploads /app/hf-cache
USER app
EXPOSE 7860
CMD ["python", "app.py"]
