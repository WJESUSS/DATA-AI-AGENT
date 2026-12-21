# Auditoria Fase 0 — DATA AI AGENT

Data: 21/12/2026
Escopo: auditoria completa sem alterar código de produção.
Observação: o arquivo `DATA-AI-AGENT-contexto-fixo.md` não existe neste repositório. Usei como contexto o próprio código e o `docs/PROMPT_DATA_AI_AGENT.md`.

## 1. Mapa do projeto

```
DATA-AI-AGENT/
├── server.ts                  # Express: sessão, CSRF, rotas /api, orquestração HTTP
├── server/
│   ├── ai/                    # Camada multi-IA (Strategy, Factory, Registry, Router, Fallback)
│   ├── geminiAgent.ts         # Agente de chat com tool calling Gemini + ferramentas Pandas
│   ├── orchestrator.ts        # Multiagente: Orquestrador, SQL, Python, Visualização, Analista
│   ├── sqlAiHelper.ts         # Geração/explicação de SQL por IA
│   ├── pythonAiHelper.ts      # Geração de código Python por IA
│   ├── biAiHelper.ts          # Recomendação de gráfico por IA
│   ├── reportAiHelper.ts      # Narrativa executiva por IA
│   └── dbStore.ts             # Credenciais de banco (AES-256-GCM) e histórico SQL
├── python/                    # Motores reais executados em subprocesso
│   ├── data_processor.py      # Ingestão CSV/XLSX/XLS, perfil, limpeza
│   ├── sql_engine.py          # SQLite em memória (agente SQL)
│   ├── db_engine.py           # SQLAlchemy: SQLite, PostgreSQL/Supabase
│   ├── analytics_tools.py     # Ferramentas estatísticas dos agentes
│   ├── bi_engine.py           # KPIs, tendências, anomalias, 8 tipos de gráfico
│   ├── report_exporter.py     # PDF/Excel/Markdown
│   └── python_sandbox.py      # Sandbox AST + limites de SO
├── src/                       # React 19 + Vite + Tailwind 4
├── scripts/
│   ├── smoke_api.mjs          # Teste HTTP ponta a ponta
│   └── audit_tests.py         # Testes dos motores Python e salvaguardas
├── Dockerfile                 # node:22-bookworm + Python + npm build
├── render.yaml                # Backend no Render (docker, free, sem disco)
└── vercel.json                # Frontend na Vercel com proxy /api para o Render
```

Dependências Node (principais): react, react-dom, vite, tailwindcss, framer-motion, recharts, express, multer, cookie-parser, @google/genai, sqlalchemy via Python, dotenv.
Dependências Python: pandas, numpy, scipy, sqlalchemy, psycopg2, openpyxl, xlrd, reportlab.

Páginas do frontend: Visão geral, Nova análise, Importar dados, Explorador, Banco de dados, Chat com IA, Central de IA, Processo da análise, Consultas SQL, Laboratório Python, Dashboard Inteligente, Relatórios, Histórico, Configuração de IA e Configurações.

Rotas da API (agrupadas): `/api/health`, `/api/datasets/*`, `/api/chat*`, `/api/agents/*`, `/api/db/*`, `/api/python/*`, `/api/bi/*`, `/api/reports*`, `/api/ai/*`.

## 2. Inventário de funcionalidades

| Funcionalidade | Implementação principal |
|---|---|
| Sessão anônima assinada (cookie HMAC) | `server.ts:71-112` |
| CSRF por cabeçalho/origem | `server.ts:115-140` |
| Upload e ingestão CSV/XLSX/XLS | `server.ts:367-470`, `python/data_processor.py` |
| Perfil e qualidade da base | `python/data_processor.py`, `server.ts:471-510` |
| Transformação e reset da base | `server.ts:546-644` |
| Explorador de dados | `src/components/views/DataExplorerView.tsx` |
| Chat com IA e tool calling | `server.ts:820-950`, `server/geminiAgent.ts` |
| Multiagente (5 agentes) | `server.ts:1101-1385`, `server/orchestrator.ts` |
| SQL validado/executado | `server.ts:1653-1940`, `python/db_engine.py`, `python/sql_engine.py` |
| Geração/explicação de SQL por IA | `server.ts:1806-1930`, `server/sqlAiHelper.ts` |
| Sandbox Python | `server.ts:2014-2180`, `python/python_sandbox.py` |
| Geração de código Python por IA | `server.ts:2148-2180`, `server/pythonAiHelper.ts` |
| BI (overview, gráficos, dashboards) | `server.ts:2291-2470`, `python/bi_engine.py` |
| Relatórios executivos e exportação | `server.ts:2656-2890`, `python/report_exporter.py` |
| Conexões a bancos | `server.ts:1388-1650`, `server/dbStore.ts` |
| Camada multi-IA | `server/ai/**` |
| Configuração de IA | `src/components/views/AIConfigView.tsx`, `server/ai/config/providerSettingsStore.ts` |
| Central de IA e comparador | `src/components/views/AICenterView.tsx` |
| Testes dos motores Python | `scripts/audit_tests.py` |
| Testes HTTP ponta a ponta | `scripts/smoke_api.mjs` |

## 3. Problemas encontrados

### Críticos

**C1 — Sem autenticação, usuários, RBAC ou workspace.**
`getOrCreateSession` cria uma sessão anônima (`server.ts:100-112`); não existe login nem verificação de identidade. Quem obtiver o cookie acessa a sessão. Não há como auditar "quem fez o quê" nem isolar workspaces.
Recomendação: Fase 2 com autenticação, `workspace_id` e RBAC no backend.

**C2 — Dados de usuário apenas em disco local efêmero.**
Sessões e arquivos em `DATA_ROOT` (`server.ts:51`); chats, traces, histórico SQL/Python, dashboards e relatórios gravados em JSON por sessão (`server.ts:731, 971, 2011, 2277, 2486`); configuração e consumo de IA em `data/ai/` (`providerSettingsStore.ts`, `usageTracker.ts`). O Render free não tem disco persistente (`render.yaml`): tudo se perde em restart/redeploy.
Recomendação: banco gerenciado para metadados, object storage para arquivos e migrações versionadas.

**C3 — Sandbox Python não é isolamento em nível de SO.**
O código roda em subprocesso com o mesmo usuário do servidor (`server.ts:2014-2040`). Há allowlist AST, bloqueio de dunders e builtins perigosos, `RLIMIT_CPU/FSIZE/DATA` e `SIGALRM` (`python_sandbox.py:225-239`), além de bloqueio de rede por monkeypatch em `socket` (`python_sandbox.py:373-383`) e execução em diretório temporário (`python_sandbox.py:380-391`). Porém: não há namespaces, seccomp, cgroup ou usuário dedicado; `RLIMIT_FSIZE=0` impede escrita, mas não leitura; o monkeypatch de rede é contornável em teoria por bibliotecas permitidas; o AST não cobre toda a superfície de pandas/numpy/scipy.
Recomendação: container/jail dedicado sem rede, filesystem read-only, seccomp, cgroups e auditoria de syscalls.

**C4 — `SESSION_SECRET` aleatório quando ausente.**
`server.ts:48` gera um segredo novo a cada processo. Sessões deixam de valer a cada reinício e múltiplas instâncias não compartilham sessão. `render.yaml` gera o segredo, mas Docker/local sem env quebra silenciosamente.
Recomendação: exigir `SESSION_SECRET` em produção (falhar no boot se ausente).

### Altos

**A1 — CSRF sem token por sessão.**
A verificação aceita o cabeçalho `X-Requested-With: XMLHttpRequest` ou origem igual ao host (`server.ts:115-140`), com cookie `SameSite=None; Partitioned` (`server.ts:90-97`). Falta token real e avaliação de `SameSite`.
**A2 — Persistência JSON sem migrações, transações ou locks.**
Read-modify-write concorrente nos arquivos de sessão (`server.ts:731, 971, 2011, 2277, 2486`) e no `dbStore`. Sem versionamento de schema.
**A3 — Validação SQL baseada em regex, não em parser/allowlist.**
`db_engine.py:136-206` e `sql_engine.py:23-51` removem comentários/strings e aplicam blocklist. Existem boas defesas: transação `READ ONLY` e `statement_timeout` no PostgreSQL (`db_engine.py:543-560`), authorizer no SQLite (`db_engine.py:278-282, 535-541`), allowlist de tabelas e guarda SSRF (`db_engine.py:209-241`). Lacunas: funções com efeitos colaterais, sintaxes exóticas e `allowOnlySelect=false` (por configuração) permitem escrita.
**A4 — Ingestão XLSX/XLS sem limites de descompressão/memória.**
Upload limitado a 25 MB (`server.ts:367-424`), mas um ZIP pequeno pode expandir muito no Pandas. Sem `RLIMIT_AS` no processo de ingestão.
**A5 — Sem fila de jobs.**
Análises multiagente, BI e relatórios rodam dentro da requisição HTTP, sem progresso, cancelamento ou recuperação.
**A6 — Chat não usa a camada multi-IA.**
`runDataAgent` chama Gemini diretamente (`server.ts:898`, `server/geminiAgent.ts:220-237`). A escolha de provedor feita na Central de IA não se aplica ao chat.
**A7 — Rate limiting em memória.**
Chat (`server.ts:62-66`) e rotas de IA (`aiRoutes.ts`) usam mapas por processo: reiniciam no restart e não valem entre instâncias.
**A8 — Sem mascaramento de PII nem defesa explícita contra prompt injection.**
Dados de planilhas e textos do usuário vão aos provedores externos sem política de mascaramento.
**A9 — Sem CSP/Helmet.**
Apenas `nosniff` e `Referrer-Policy` (`server.ts:315-320`).

### Médios

- **M1** Dependências Python do Docker via `apt` sem versão fixa (`Dockerfile:3-14`); sem lock file Python.
- **M2** `package-lock.json` não versionado, mas o Docker executa `npm install` (`Dockerfile:21`); convivência com `bun.lock` reduz reprodutibilidade.
- **M3** `server.js` (artefato de build) versionado.
- **M4** Caches de cliente Gemini duplicados (`geminiAgent.ts` e `GeminiStrategy`), além de prompts espalhados por vários helpers.
- **M5** Orçamento e limites de IA em disco efêmero; custo estimado usa tabela configurável, não preços oficiais.
- **M6** Roteador usa heurística de falhas, mas não há circuit breaker formal com janela de recuperação.
- **M7** Bundle do frontend com 1,23 MB (aviso do Vite) e avatar de 660 KB.
- **M8** Sem logs estruturados ou ID de requisição; mensagens de erro cruas de provedores são devolvidas ao cliente.
- **M9** `npm test` cobre apenas `server/ai`; `smoke_api.mjs` e `audit_tests.py` não estão no CI nem no `package.json`.
- **M10** Cookie `Secure` em desenvolvimento HTTP: funciona em localhost, mas não em acesso LAN via http.

### Baixos

- **B1** `@types/*` em `dependencies` (`package.json`).
- **B2** Imagem de avatar grande no bundle.
- **B3** `main.py` raiz é código de exemplo do PyCharm, fora do app.
- **B4** `trust proxy=1` fixo (`server.ts:315`); revisar conforme topologia.
- **B5** `DB_ENCRYPTION_KEY` cai para `SESSION_SECRET` quando ausente (`server.ts:49`); separar chaves é melhor.
- **B6** `.env` local contém chave real (ignorado pelo git); rotacionar se houver vazamento.

## 4. Estado atual de lint, test e build

Comandos executados em 21/12/2026:

- `npm run lint` (`tsc --noEmit`): **exit 0**, sem erros.
- `npm test` (node:test + tsx): **24 testes, 24 passando, 0 falhas**.
- `npm run build` (vite + esbuild): **exit 0**; `dist` com bundle JS de 1.233,47 kB (gzip 343,97 kB) e `server.js` de 226,7 kB.
- `node scripts/smoke_api.mjs http://127.0.0.1:3000`: **10/10 checagens passando** (health/headers, CSRF, path traversal, upload CSV, SQL real + bloqueio destrutivo, sandbox Python + bloqueio de `import os`, BI, relatório executivo PDF/XLSX, cleanup). O Gemini estava `configured=false`, então fluxos dependentes de IA não foram exercitados.
- `python scripts/audit_tests.py`: **9 testes, todos ok em 43 s** (CSV, XLSX multiaba, transformação/reset, SQL somente leitura, SSRF/IPv6-mapped, sandbox AST/timeout, ferramentas analíticas, BI com 8 gráficos e filtros, exportação PDF/XLSX).

## 5. Avaliação da sandbox Python e da validação SQL

### Sandbox Python

Protege hoje: imports fora da allowlist, dunders, builtins perigosos, `eval/exec/open/getattr`, leitura/escrita via métodos conhecidos de pandas/numpy, CPU e memória por `RLIMIT`, escrita em disco (`RLIMIT_FSIZE=0`), tempo por `SIGALRM`, rede no nível Python, diretório de trabalho temporário e saída truncada.

Não protege: leitura arbitrária de arquivos por caminhos não cobertos pelo AST; acesso a segredos do processo/arquivo `.env`; rede via bibliotecas nativas; fork/exec via bibliotecas; inspeção de `/proc`; negação de serviço além dos limites definidos; isolamento entre execuções (mesmo usuário e host).

### Validação SQL

Protege hoje: múltiplos statements, comandos de escrita por blocklist, tabelas fora da allowlist, transação somente leitura e timeout no PostgreSQL, authorizer no SQLite, limite de linhas, parâmetros nomeados e bloqueio de hosts internos para conexões externas.

Não protege: funções com efeitos colaterais, sintaxes que driblem a regex, `allowOnlySelect=false`, ausência de parser/allowlist formal e de validação do plano de execução.

## 6. Onde o app grava e o que se perde no deploy do Render

Grava localmente em:
- `data/sessions/<session_id>/<dataset_id>/` → `upload.*`, `original.csv`, `current.csv`, `metadata.json`;
- `data/sessions/<session_id>/` → chats, traces, histórico SQL e Python, dashboards BI, relatórios, conexões de banco;
- `data/ai/providers.json` e `data/ai/usage.json` → configuração e consumo da camada multi-IA;
- diretórios temporários `dataai_rep_*` para exportação (removidos ao final).

No Render free, reinício ou redeploy apaga tudo isso (o Dockerfile só cria `/app/data/sessions` em `Dockerfile:30-33`). Variáveis de ambiente e segredos do Render sobrevivem. Sem banco gerenciado e object storage, uploads, histórico, configurações e credenciais de banco criptografadas serão perdidos.

## 7. Proposta de ajuste da ordem das fases

A ordem proposta é boa. Ajustes sugeridos:

1. **Fase 0.5 (antes da Fase 1):** colocar `smoke_api.mjs`, `audit_tests.py` e `npm test` em um comando único e no CI, criando a rede de segurança antes de qualquer refatoração.
2. **Fase 1:** decidir e provisionar banco gerenciado + object storage antes de escrever migrações; incluir benchmark Parquet/DuckDB para o volume atual. Adicionar `SESSION_SECRET` obrigatório e Helmet/CSP.
3. **Fase 2:** antecipar mascaramento de PII para antes de multiusuário com dados reais.
4. **Fase 5:** formalizar circuit breaker com janela de recuperação no roteador.
5. **Fase 6a:** logs estruturados, ID de requisição e métricas podem entrar já na Fase 1/2; fila de jobs antes dos evals da Fase 5, pois avaliação por provedor é demorada.
6. Manter analytics (7), dashboards/relatórios (8) e refinamento/E2E (9) no final.

## 8. Testes de caracterização

Não foram necessários novos testes: o repositório já possui três suítes de caracterização, todas executadas com sucesso:

| Suíte | Cobertura | Resultado |
|---|---|---|
| `scripts/smoke_api.mjs` | rotas HTTP, sessão, CSRF, upload, perfil, SQL, sandbox, BI, relatórios | 10/10 |
| `scripts/audit_tests.py` | motores Python, SQL, SSRF, sandbox, BI, exportação | 9/9 |
| `server/ai/tests/*.test.ts` | Strategy, Factory, Registry, roteador, fallback, normalização, comparação | 24/24 |

Lacunas de caracterização: chat e multiagente com IA real (dependem de chave), isolamento multiusuário (não existe), jobs/streaming (não existe) e comportamento em reinício (persistência). Recomenda-se congelar essas suítes no CI antes das próximas fases e adicionar snapshots de resposta para os fluxos que mudarem.

## Critérios de aceite da Fase 0

- Diagnóstico entregue: **sim** (este documento).
- Testes de caracterização passando: **sim** (10/10 HTTP, 9/9 Python, 24/24 multi-IA).
- Nenhum código de produção alterado: **sim** (apenas este documento foi criado).
