# Prompt de contexto — DATA AI AGENT

> Use este documento como prompt de onboarding para uma IA ou desenvolvedor que vá trabalhar no projeto.

## 1. O que é a aplicação

O **DATA AI AGENT** é uma plataforma web de análise de dados assistida por inteligência artificial. Ela permite importar bases reais (CSV, XLSX, XLS), auditar a qualidade dos dados, conversar com a base em linguagem natural, executar consultas SQL e código Python em ambiente controlado, gerar dashboards de BI e produzir relatórios executivos.

O princípio central é **rigor com dados reais**: a IA não deve inventar números, rankings, tendências ou conclusões. Todo valor citado precisa vir dos cálculos executados pelo backend ou dos metadados reais da base.

## 2. Stack técnica

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, Framer Motion e Recharts.
- **Backend:** Node.js + Express + TypeScript (`server.ts`), executado com `tsx` em desenvolvimento e empacotado com `esbuild` em produção (`server.js`).
- **Motor de dados:** scripts Python 3 com Pandas, NumPy, SciPy, SQLAlchemy, SQLite, PostgreSQL/Supabase, OpenPyXL, XLrd e ReportLab.
- **IA:** SDK oficial `@google/genai` (Gemini) e integrações HTTP nativas com Anthropic (Claude), DeepSeek e OpenAI (ChatGPT).
- **Persistência:** arquivos por sessão em `data/sessions/` e configurações não sensíveis em `data/ai/`; credenciais de banco criptografadas em repouso.

## 3. Arquitetura multi-IA (Strategy Pattern)

A camada `server/ai/` segue SOLID com Strategy de verdade:

- `interfaces/aiProviderStrategy.ts` — contrato `AIProviderStrategy` (`generateResponse`, `analyzeData`, `generateSQL`, `generatePython`, `interpretResults`, `checkConnection`, `getCapabilities`).
- `providers/` — `GeminiStrategy`, `ClaudeStrategy`, `DeepSeekStrategy`, `OpenAIStrategy` e uma base compartilhada.
- `context/aiContext.ts` — `AIContext`, que delega à estratégia selecionada em runtime.
- `factory/aiProviderFactory.ts` e `registry/providerRegistry.ts` — criação e registro extensível de provedores.
- `router/intelligentRouter.ts` — seleção por capacidades, regras, atribuição de agente, prioridade, latência, custo e disponibilidade.
- `fallback/fallbackManager.ts` — fallback somente no modo automático, registrando todas as tentativas e o provedor de origem.
- `schemas/` — requisições e respostas normalizadas (`provider`, `model`, `response_text`, `status`, `execution_time`, `token_usage`, `estimated_cost`, `tool_calls`, `error_message`).
- `service/aiService.ts` — orquestra tudo e expõe `generateJsonWithAI` para os agentes e helpers existentes.
- `api/aiRoutes.ts` e `api/providerRoutes.ts` — rotas `/api/ai/*`.

As chaves de API ficam **apenas em variáveis de ambiente do servidor**: `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY` e `OPENAI_API_KEY`. Nunca são aceitas pela interface, nunca vão para localStorage nem para o banco.

## 4. Funcionalidades principais

1. **Importação e perfil da base:** upload, perfil de qualidade, nulos, duplicidades, tipos, inconsistências e prévia.
2. **Explorador de dados:** schema, estatísticas numéricas e categóricas, filtros e linha a linha.
3. **Chat com IA:** perguntas em linguagem natural com ferramentas Python/Pandas reais (metadados, agregações, séries temporais, qualidade, correlações).
4. **Processo multiagente:** Orquestrador planeja; Agentes SQL, Python e Visualização executam; Agente Analista audita os resultados e redige a resposta final, podendo pedir reexecução.
5. **Consultas SQL:** validação somente leitura, execução, geração e explicação por IA, histórico.
6. **Laboratório Python:** sandbox AST isolado, sem rede, com limites de tempo/memória, geração de código por IA.
7. **Dashboard Inteligente (BI):** KPIs, tendências, anomalias, gráficos e recomendações por IA.
8. **Relatórios executivos:** narrativa gerada a partir de números reais, com exportação PDF/CSV/Markdown.
9. **Central de IA:** status real de cada provedor, teste de conexão, consumo, custo, escolha manual/automática de provedor e comparador lado a lado.
10. **Configuração de IA:** modelos, prioridade, limites diários, orçamento, política de privacidade, fallback, atribuição por agente e regras de roteamento.
11. **Histórico e configurações gerais** do workspace.

## 5. Segurança

- Cookie de sessão assinado (HMAC), HttpOnly, Secure e SameSite=None.
- Verificação CSRF via cabeçalho `X-Requested-With: XMLHttpRequest`.
- Rate limiting de chat e de chamadas de IA.
- Timeout e tratamento padronizado de erros dos provedores.
- Sandbox Python com validação AST, sem rede e com limites de recursos.
- Nenhum segredo no frontend, em localStorage ou em logs.
- Políticas de privacidade configuráveis antes de enviar dados a provedores externos.

## 6. Rotas de referência

**API principal:** `/api/health`, `/api/datasets/*`, `/api/chat*`, `/api/agents/*`, `/api/db/*`, `/api/python/*`, `/api/bi/*`, `/api/reports*`.

**API de IA:** `/api/ai/status`, `/api/ai/providers`, `/api/ai/providers/:id/test`, `/api/ai/config`, `/api/ai/capabilities`, `/api/ai/usage`, `/api/ai/execute`, `/api/ai/compare`, `/api/ai/routing-preview`.

**Páginas:** Visão geral, Nova análise, Importar dados, Explorador, Banco de dados, Chat com IA, Central de IA, Processo da análise, Consultas SQL, Laboratório Python, Dashboard Inteligente, Relatórios, Histórico, Configuração de IA e Configurações.

## 7. Implantação

- **Frontend na Vercel:** build Vite em `dist/`; `/api/*` é reescrito para o backend no Render (`vercel.json`).
- **Backend no Render:** container Docker descrito em `render.yaml`, com health check em `/api/health`; chaves de IA configuradas no ambiente do Render.
- **Docker:** `Dockerfile` instala Python + bibliotecas de dados, executa `npm run build` e inicia com `npm start`.

## 8. Regras para evolução

- Preservar todas as funcionalidades existentes; não reconstruir o projeto do zero nem duplicar recursos.
- Manter o Strategy Pattern verdadeiro, com interface, implementações concretas e injeção de dependência.
- Aplicar SOLID, especialmente responsabilidade única, aberto/fechado e inversão de dependência.
- Nunca colocar a lógica dos quatro provedores no mesmo arquivo.
- Mocks apenas em testes automatizados; nunca simular conexões reais na aplicação.
- Ferramentas de SQL, Python e visualização permanecem sob controle do backend, validadas e autorizadas pelo sistema.
- Antes de concluir uma tarefa: rodar `npm run lint`, `npm test` e `npm run build`.
