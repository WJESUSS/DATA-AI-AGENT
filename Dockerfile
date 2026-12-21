FROM node:22-bookworm-slim

# Instala Python 3.11 e exatamente as bibliotecas de dados/SQL usadas pelo backend
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    python3 \
    python3-pandas \
    python3-numpy \
    python3-scipy \
    python3-openpyxl \
    python3-xlrd \
    python3-sqlalchemy \
    python3-psycopg2 \
    python3-reportlab \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copia manifesto e instala dependências Node (incluindo devDependencies para o build)
COPY package.json ./
RUN npm install --no-audit --no-fund --legacy-peer-deps

# Copia o restante da aplicação (respeitando .dockerignore)
COPY . .

# Compila frontend (dist/) e servidor (server.js)
RUN npm run build

# Usuário não-root exigido/recomendado pelo Hugging Face Spaces (UID 1000)
# Como node:22-bookworm-slim já possui o usuário 'node' com UID 1000, reutilizamos com segurança
RUN mkdir -p /app/data/sessions \
    && chown -R node:node /app

ENV NODE_ENV=production
ENV PORT=7860
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONNOUSERSITE=1
ENV OPENBLAS_NUM_THREADS=1
ENV OMP_NUM_THREADS=1
ENV MKL_NUM_THREADS=1
ENV NUMEXPR_NUM_THREADS=1

USER node
EXPOSE 7860

CMD ["npm", "start"]
