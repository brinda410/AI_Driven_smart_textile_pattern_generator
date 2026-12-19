# One container: React build served by the Flask API on the same origin.
FROM node:20-alpine AS web
WORKDIR /web
COPY textile_generator_frontend/package*.json ./
RUN npm ci
COPY textile_generator_frontend/ ./
RUN npm run build

FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 FLASK_ENV=production HOST=0.0.0.0 PORT=8000 \
    HF_HOME=/data/hf DATABASE_URL=sqlite:////data/textile.db DEMO_LOGIN=true
WORKDIR /app/textile_generator_backend
COPY textile_generator_backend/requirements.txt .
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir -r requirements.txt
COPY textile_generator_backend/ .
COPY --from=web /web/dist /app/textile_generator_frontend/dist
RUN useradd -m app && mkdir -p /data uploads && chown -R app /data uploads
USER app
VOLUME /data
EXPOSE 8000
HEALTHCHECK CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8000/api/health')"
CMD ["python", "app.py"]
