/**
 * Configuração de integração da plataforma.
 * Preparada para alternar entre o modo local (Etapa 1 - Frontend)
 * e endpoints reais de backend (Express + Gemini + Python + SQL) nas próximas etapas.
 */
export const PLATFORM_CONFIG = {
  appName: 'DATA AI AGENT',
  stageLabel: 'Frontend pronto para integração',
  defaultUser: {
    name: 'Washington Santos',
    email: 'washingtonjesus.santos@ucsal.edu.br',
    role: 'Engenheiro de Dados',
    organization: 'Data AI Lab',
    avatarUrl: '/src/assets/images/avatar_data_analyst_1797806583433.jpg',
  },
  endpoints: {
    apiBaseUrl: '/api',
    analysis: '/api/analysis',
    chat: '/api/chat',
    sql: '/api/sql/execute',
    python: '/api/python/execute',
    upload: '/api/datasets/import',
    reports: '/api/reports',
  },
  integrations: [
    {
      id: 'gemini',
      name: 'Google Gemini',
      role: 'Análise em linguagem natural, insights e geração de SQL/Python',
      envVar: 'GEMINI_API_KEY',
      targetRoute: '/api/chat e /api/analysis',
      stageStatus: 'Arquitetura pronta (configurar no servidor)',
    },
    {
      id: 'backend',
      name: 'API Backend (Node/Express)',
      role: 'Orquestração segura, persistência e proxy de chaves',
      envVar: 'PORT / APP_URL',
      targetRoute: 'server.ts',
      stageStatus: 'Pronto para acoplamento',
    },
    {
      id: 'sql',
      name: 'Motor SQL',
      role: 'Execução de consultas parametrizadas e leitura de schemas',
      envVar: 'DATABASE_URL',
      targetRoute: '/api/sql/execute',
      stageStatus: 'Executor local de preview ativo',
    },
    {
      id: 'python',
      name: 'Kernel Python (Pandas / NumPy)',
      role: 'Estatística avançada, séries temporais e notebooks analíticos',
      envVar: 'PYTHON_KERNEL_URL',
      targetRoute: '/api/python/execute',
      stageStatus: 'Simulador local de preview ativo',
    },
  ],
} as const;
