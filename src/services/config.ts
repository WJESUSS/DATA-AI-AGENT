import avatarAnalyst from '../assets/images/avatar_data_analyst_1797806583433.jpg';

/**
 * Configuração de integração da plataforma DATA AI AGENT.
 * Endpoints reais de backend (Express + Gemini + Python/Pandas/SciPy + SQLAlchemy + ReportLab/OpenPyXL).
 */
export const PLATFORM_CONFIG = {
  appName: 'DATA AI AGENT',
  stageLabel: 'Plataforma integrada',
  defaultUser: {
    name: 'Washington Santos',
    email: 'washingtonjesus.santos@ucsal.edu.br',
    role: 'Analista de Dados',
    organization: 'Data AI Lab',
    avatarUrl: avatarAnalyst,
  },
  endpoints: {
    apiBaseUrl: '/api',
    analysis: '/api/agents/run',
    chat: '/api/chat',
    sql: '/api/db/sql/execute',
    python: '/api/python/execute',
    upload: '/api/datasets/upload',
    reports: '/api/reports',
  },
  integrations: [
    {
      id: 'gemini',
      name: 'Google Gemini',
      role: 'Análise em linguagem natural, insights, BI inteligente, SQL/Python e relatórios executivos',
      envVar: 'GEMINI_API_KEY',
      targetRoute: '/api/chat, /api/agents/run e /api/bi/ai-chart',
      stageStatus: 'Proxy seguro no servidor',
    },
    {
      id: 'backend',
      name: 'API Backend (Node/Express)',
      role: 'Sessões assinadas, proteção CSRF, persistência isolada e proxy de credenciais',
      envVar: 'PORT / SESSION_SECRET',
      targetRoute: 'server.ts',
      stageStatus: 'Ativo e integrado',
    },
    {
      id: 'sql',
      name: 'Motor SQL (SQLAlchemy / PostgreSQL / SQLite)',
      role: 'Consultas parametrizadas somente leitura, Supabase/PostgreSQL e leitura de schemas',
      envVar: 'DB_ENCRYPTION_KEY',
      targetRoute: '/api/db/*',
      stageStatus: 'Ativo com validação estrita',
    },
    {
      id: 'python',
      name: 'Sandbox Python (Pandas / NumPy / SciPy / ReportLab)',
      role: 'Estatística avançada, séries temporais, sandbox AST isolado e exportação PDF/Excel',
      envVar: 'python3',
      targetRoute: '/api/python/*, /api/bi/* e /api/reports/*',
      stageStatus: 'Ativo em subprocesso isolado',
    },
  ],
} as const;
