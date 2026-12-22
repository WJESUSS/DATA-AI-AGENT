# ---------- Estágio 1: build do frontend e bundle do servidor ----------
FROM node:22-bookworm-slim AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund --legacy-peer-deps

COPY . .
RUN npm run build && npm prune --omit=dev --legacy-peer-deps

# ---------- Estágio 2: runtime enxuto (Python 3.12 + Node) ----------
FROM python:3.12-slim-bookworm AS runtime

ENV NODE_ENV=production \
    PORT=7860 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONNOUSERSITE=1 \
    OPENBLAS_NUM_THREADS=1 \
    OMP_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    NUMEXPR_NUM_THREADS=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libstdc++6 bubblewrap \
    && rm -rf /var/lib/apt/lists/*

# Node vem do estágio de build; ambos os estágios usam Debian bookworm.
COPY --from=builder /usr/local/bin/node /usr/local/bin/node

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && useradd --create-home --uid 1000 appuser

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.js ./server.js
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/firebase-applet-config.json ./firebase-applet-config.json
COPY python ./python

RUN mkdir -p /app/data/sessions && chown -R appuser:appuser /app

USER appuser
EXPOSE 7860

CMD ["node", "server.js"]
