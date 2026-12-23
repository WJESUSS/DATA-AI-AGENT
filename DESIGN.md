# DESIGN.md — DATA AI AGENT

Fonte da verdade visual do DATA AI AGENT. Todo componente e tela deve usar os tokens
definidos em `src/index.css` e os componentes de `src/components/ui/`.

## 1. Direção visual

Centro de comando de IA: superfícies em grafite/naval profundo no tema escuro,
superfícies claras e limpas no tema claro, com ciano e violeta como acentos e
glassmorfismo moderado. Sem excesso de neon, sombras pesadas ou animações longas.

Princípios:
- Clareza e leitura vêm antes do efeito visual.
- Nenhum número ou dado é inventado/calculado no frontend; valores vêm do backend.
- Toda análise mostra origem, período e método quando aplicável.
- Preservar rotas, lógica de dados e funcionalidades existentes.

## 2. Tokens de cor (`src/index.css`)

Nunca usar cores hardcoded em novos componentes; usar os tokens CSS/Tailwind.

### Tema claro (`:root`)

| Token | Valor | Uso |
|---|---|---|
| `--bg-canvas` | `#F3F6FD` | Fundo da aplicação |
| `--bg-card` | `#FFFFFF` | Cartões e modais |
| `--bg-surface` | `#FFFFFF` | Superfícies |
| `--bg-surface-elevated` | `#F5F8FF` | Superfícies elevadas |
| `--bg-surface-hover` | `#EBF1FC` | Hover de superfícies |
| `--bg-surface-inset` | `#EEF3FC` | Inputs e áreas rebaixadas |
| `--text-primary` | `#0B1830` | Texto principal |
| `--text-secondary` | `#475569` | Texto secundário |
| `--text-subtle` | `#64748B` | Texto auxiliar |
| `--brand-blue` | `#087BFF` | Ação primária / destaque |
| `--brand-blue-hover` | `#0066E0` | Hover azul |
| `--brand-purple` | `#7C2FFF` | Destaque secundário |
| `--brand-purple-hover` | `#641BFF` | Hover violeta |
| `--brand-cyan` | `#0095B8` | Destaque técnico |
| `--brand-cyan-hover` | `#007E9C` | Hover ciano |
| `--border-subtle` | `rgba(11,24,48,0.10)` | Bordas padrão |
| `--border-strong` | `rgba(0,149,184,0.42)` | Bordas em foco/hover |
| `--status-success` | `#00A876` | Sucesso |
| `--status-danger` | `#E11D48` | Erro/perigo |
| `--status-warning` | `#D98A00` | Alerta |

### Tema escuro (`.dark`)

| Token | Valor | Uso |
|---|---|---|
| `--bg-canvas` | `#020817` | Fundo da aplicação |
| `--bg-card` | `#0B1830` | Cartões e modais |
| `--bg-surface` | `#061126` | Superfícies |
| `--bg-surface-elevated` | `#10213D` | Superfícies elevadas |
| `--bg-surface-hover` | `#132744` | Hover de superfícies |
| `--bg-surface-inset` | `#071329` | Inputs e áreas rebaixadas |
| `--text-primary` | `#FFFFFF` | Texto principal |
| `--text-secondary` | `#A8B7D0` | Texto secundário |
| `--text-subtle` | `#7B8EAE` | Texto auxiliar |
| `--brand-blue` | `#087BFF` | Ação primária / destaque |
| `--brand-blue-hover` | `#2E91FF` | Hover azul |
| `--brand-purple` | `#8B35FF` | Destaque secundário |
| `--brand-purple-hover` | `#A05CFF` | Hover violeta |
| `--brand-cyan` | `#00D9FF` | Destaque técnico |
| `--brand-cyan-hover` | `#47E5FF` | Hover ciano |
| `--border-subtle` | `rgba(0,217,255,0.16)` | Bordas padrão |
| `--border-strong` | `rgba(0,217,255,0.48)` | Bordas em foco/hover |
| `--status-success` | `#00E5A0` | Sucesso |
| `--status-danger` | `#FF4560` | Erro/perigo |
| `--status-warning` | `#FFB020` | Alerta |

Tokens de gráfico: `--chart-grid`, `--chart-axis`, `--chart-cursor`,
`--chart-tooltip-bg`, `--chart-dot-stroke` (definidos nos dois temas).
Tokens de código: `--code-bg`, `--code-header-bg`, `--code-ink`.

Cores semânticas sempre acompanhadas de ícone ou texto (nunca só cor).

## 3. Tipografia

- Display/títulos: `Plus Jakarta Sans` (`font-display`), pesos 700/800.
- Corpo/interface: `DM Sans` (`font-sans`).
- Código/SQL: `JetBrains Mono` (`font-mono`).
- Títulos com `letter-spacing: -0.025em` e `text-wrap: balance`.
- Números em KPIs, tabelas e métricas usam `tabular-nums`.

Escala usada:
- Título de página: `text-2xl sm:text-3xl font-bold`
- Título de seção: `text-sm sm:text-base font-semibold`
- Texto de apoio: `text-xs` / `text-[11px]`
- Rótulos e microcopy em português do Brasil, voz ativa, botões com verbo
  ("Executar consulta", "Importar dados").
- Pontuação tipográfica: `…`, aspas `“ ”`, espaços não quebráveis em atalhos.

## 4. Espaçamento e layout

- Escala base do Tailwind 4 (múltiplos de 4 px).
- Conteúdo principal: `max-w-[1440px] mx-auto`, padding `px-4 sm:px-6 lg:px-8`,
  `py-6`.
- Header: altura `h-16`; Sidebar desktop: `244px` expandida / `74px` recolhida;
  drawer mobile `264px` (máx. 85vw).
- Agrupamento por proximidade; evitar caixas dentro de caixas.
- Breakpoints de verificação obrigatória: `375`, `768`, `1440` px.
- Alvos de toque: mínimo `44px` em telas pequenas.
- Safe areas e `overflow-x` contido; sem rolagem horizontal indevida.

## 5. Raios, bordas, sombras e vidro

- Raios: `rounded-lg` (8px) controles, `rounded-xl` (12px) painéis, `rounded-2xl`
  (16px) cartões de destaque, `rounded-full` badges/avatares.
- Painéis: `.glass-panel` (blur 20px, saturate 145%, borda `--panel-border`,
  `--panel-shadow`); hover com `.glass-panel-hover` (`--panel-shadow-hover`).
- Botão primário: `.neon-btn`; ação secundária de destaque: `.gradient-btn`;
  banner de destaque: `.gradient-banner` (contraste AA com texto branco).
- Não criar novas sombras/cores fora dos tokens; reutilizar classes existentes.

## 6. Movimento

- Framer Motion com propósito: entrada de cards, transição de página, feedback.
- Duração curta: 140–260ms; curva padrão `cubic-bezier(0.16, 1, 0.3, 1)`.
- Animar apenas `transform`, `opacity`, `box-shadow`, `border-color`, `color`.
- Nunca `transition: all`; listar propriedades.
- Respeitar `prefers-reduced-motion` (já implementado em `src/index.css` e
  `MotionConfig reducedMotion="user"`).

## 7. Componentes compartilhados

Reutilizar antes de criar:
- `src/components/ui/Primitives.tsx`: `Button`, `Panel`, `SectionHeader`,
  `StatCard`, `Modal`, `EmptyState`, `ErrorBanner`, `CodeBlock`, `SkeletonLine`,
  `ToastContainer`.
- `src/components/ui/FuturisticUI.tsx`: `FuturisticCard`, `GlassCard`,
  `NeonButton`, `GradientButton`, `MetricCard`, `DatabaseStatus`,
  `ThemeSwitcher`, `NotificationPanel`.
- `src/components/charts/AnalyticsCharts.tsx` e `BiChartRenderer.tsx`.
- Layout: `Header`, `Sidebar`, `AmbientBackdrop`.

Regras:
- Ícones de `lucide-react`; decorativos com `aria-hidden="true"`.
- Botões só com ícone precisam de `aria-label`; ícones não recebem foco.
- Modais compactos, foco preso, Esc fecha e devolve foco; `overscroll-contain`.

## 8. Telas de dados

- KPIs: valor grande, rótulo curto, variação com período explícito, ícone + cor.
- Gráficos Recharts: máximo 5 séries, cores dos tokens, eixos legíveis, tooltip
  com valor exato e unidade, legenda acessível, `accessibilityLayer`.
- Tabelas: cabeçalho fixo, números à direita com `tabular-nums`, ordenação/filtro
  visíveis, paginação/virtualização, contagem de linhas e tempo de execução.
- Respostas de IA: resultado em destaque + bloco recolhível com fonte, período,
  filtros, método, consulta e limitações.
- Status de provedores: "não configurada", "configurada", "ativa" (com data do
  último teste) e "com falha"; nunca mostrar ativa sem teste real.

## 9. Estados

- Carregando: esqueleto com o formato do conteúdo final, nunca spinner genérico
  como único conteúdo; anunciar com `role="status"` / `aria-busy`.
- Vazio: explicar o motivo e oferecer o próximo passo real.
- Erro: dizer o que aconteceu, o que fazer e permitir tentar de novo; sem jargão
  técnico nem dados sensíveis.
- Confirmação para ações destrutivas e aviso de alterações não salvas.
- Foco visível em todos os controles (`focus-visible`), sem `outline-none` sem
  substituto.

## 10. Escopo e guardrails

- Não alterar arquivos de configuração, backend, rotas ou regra de negócio ao
  fazer ajustes visuais.
- Não alterar as telas de configuração (`Configurações` e `Configuração de IA`)
  quando a tarefa pedir melhoria de interface sem mexer na configuração.
- Sem dados fictícios; estados vazios honestos.
- Sem segredos/chaves em componentes, `localStorage` ou `console.log`.
- Toda mudança visual deve ser conferida em tema claro e escuro, em 375/768/1440,
  com `lint`, `test` e `build` passando.
