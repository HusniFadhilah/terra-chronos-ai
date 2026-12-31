FROM node:22-slim AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web ./
RUN npm run build

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 libexpat1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt
COPY terra ./terra
COPY api ./api
COPY models ./models
COPY --from=web /web/out ./web/out
EXPOSE 8000 3000
CMD ["sh", "-c", "python -m http.server 3000 -d web/out & exec uvicorn api.main:app --host 0.0.0.0 --port 8000"]
