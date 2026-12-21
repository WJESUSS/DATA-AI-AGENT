---
title: DATA AI AGENT
emoji: 📊
colorFrom: blue
colorTo: purple
sdk: docker
app_port: 7860
pinned: false
---

# DATA AI AGENT

Plataforma de análise de dados com inteligência artificial, processamento real em **Python (Pandas, NumPy, SciPy)**, **SQL (SQLAlchemy / PostgreSQL / Supabase)** e **Gemini API**.

## Configuração no Hugging Face Spaces (Gratuito)

1. Crie um novo Space em [huggingface.co/new-space](https://huggingface.co/new-space) escolhendo o SDK **Docker** (template **Blank**).
2. Suba os arquivos deste repositório para o Space (conectando via Git ou enviando manualmente pela aba **Files**).
3. Em **Settings → Variables and secrets**, adicione:
   - `GEMINI_API_KEY` *(Secret)* — sua chave da API Gemini.
   - `SESSION_SECRET` *(Secret, opcional)* — string aleatória longa para manter sessões válidas entre reinícios.
   - `DB_ENCRYPTION_KEY` *(Secret, opcional)* — chave para criptografar credenciais de banco salvas.
4. Aguarde o build concluir: o aplicativo ficará disponível automaticamente na porta `7860`.

> **Nota:** no plano gratuito do Hugging Face Spaces, arquivos gravados localmente em `/app/data/sessions` são temporários e podem ser apagados quando o Space reinicia.
