import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActiveSqlSource,
  ActivityItem,
  AnalysisRun,
  BackendDatasetRecord,
  ChatSession,
  DashboardItem,
  DatabaseConnection,
  DatasetRecord,
  NavRoute,
  PythonCell,
  ReportItem,
  SqlExecutionRecord,
  ThemeMode,
  ToastItem,
  WorkspaceSettings,
} from '../types/platform';
import {
  DEFAULT_SETTINGS,
  SEED_ACTIVITIES,
  SEED_ANALYSES,
  SEED_CHAT_SESSIONS,
  SEED_CONNECTIONS,
  SEED_DASHBOARDS,
  SEED_DATASETS,
  SEED_PYTHON_CELLS,
  SEED_REPORTS,
  SEED_SQL_HISTORY,
} from '../data/seedData';
import { loadFromStorage, saveToStorage } from '../services/storage';
import {
  backendToPlatformDataset,
  deleteBackendDataset,
  listBackendDatasets,
} from '../services/datasetApi';
import { uid } from '../utils/formatters';

interface PlatformContextValue {
  activeRoute: NavRoute;
  setActiveRoute: (route: NavRoute) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (v: boolean) => void;
  newAnalysisModalOpen: boolean;
  setNewAnalysisModalOpen: (v: boolean) => void;
  selectedDatasetId: string;
  setSelectedDatasetId: (id: string) => void;

  /* Bases reais processadas pelo backend Python/Pandas */
  backendDatasets: BackendDatasetRecord[];
  backendLoading: boolean;
  backendError: string | null;
  activeExplorerDatasetId: string;
  setActiveExplorerDatasetId: (id: string) => void;
  refreshBackendDatasets: () => Promise<void>;
  upsertBackendDataset: (record: BackendDatasetRecord) => void;
  removeBackendDatasetById: (id: string) => Promise<void>;

  /* Catálogo unificado (reais da sessão + existentes do workspace) */
  datasets: DatasetRecord[];
  addDataset: (dataset: DatasetRecord) => void;
  removeDataset: (id: string) => void;

  analyses: AnalysisRun[];
  addAnalysis: (analysis: AnalysisRun) => void;

  chatSessions: ChatSession[];
  activeChatId: string;
  setActiveChatId: (id: string) => void;
  createChatSession: (datasetId?: string) => string;
  updateChatSession: (session: ChatSession) => void;
  deleteChatSession: (id: string) => void;

  activeTraceId: string;
  setActiveTraceId: (id: string) => void;

  activeSqlSource: ActiveSqlSource | null;
  setActiveSqlSource: (source: ActiveSqlSource | null) => void;

  sqlHistory: SqlExecutionRecord[];
  addSqlRecord: (record: SqlExecutionRecord) => void;

  pythonCells: PythonCell[];
  setPythonCells: React.Dispatch<React.SetStateAction<PythonCell[]>>;

  dashboards: DashboardItem[];
  addDashboard: (item: DashboardItem) => void;

  reports: ReportItem[];
  addReport: (report: ReportItem) => void;

  activities: ActivityItem[];
  logActivity: (item: Omit<ActivityItem, 'id' | 'timestamp'>) => void;

  connections: DatabaseConnection[];
  addConnection: (conn: DatabaseConnection) => void;

  settings: WorkspaceSettings;
  updateSettings: (partial: Partial<WorkspaceSettings>) => void;

  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;

  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;

  systemStatus: 'online' | 'processing' | 'error';
  setSystemStatus: (s: 'online' | 'processing' | 'error') => void;

  hasDemoData: boolean;
  loadDemoData: () => void;
  clearDemoData: () => void;

  setCloudSyncHandler: (
    handler:
      | ((item: {
          id: string;
          kind: 'analysis' | 'sql' | 'report' | 'dashboard' | 'activity';
          title: string;
          summary: string;
          route: string;
        }) => void)
      | null
  ) => void;
}

const DEMO_FLAG_KEY = 'data_ai_agent_demo_mode';
const DEMO_DATASET_IDS = new Set(SEED_DATASETS.map((d) => d.id));
const DEMO_ANALYSIS_IDS = new Set(SEED_ANALYSES.map((d) => d.id));
const DEMO_CHAT_IDS = new Set(SEED_CHAT_SESSIONS.map((d) => d.id));
const DEMO_SQL_IDS = new Set(SEED_SQL_HISTORY.map((d) => d.id));
const DEMO_PYTHON_IDS = new Set(SEED_PYTHON_CELLS.map((d) => d.id));
const DEMO_DASHBOARD_IDS = new Set(SEED_DASHBOARDS.map((d) => d.id));
const DEMO_REPORT_IDS = new Set(SEED_REPORTS.map((d) => d.id));
const DEMO_ACTIVITY_IDS = new Set(SEED_ACTIVITIES.map((d) => d.id));
const DEMO_CONNECTION_IDS = new Set(SEED_CONNECTIONS.map((d) => d.id));

function readDemoFlag(): boolean {
  try {
    return window.localStorage.getItem(DEMO_FLAG_KEY) === 'true';
  } catch {
    return false;
  }
}

const THEME_STORAGE_KEY = 'data_ai_agent_theme';

function readInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    const rawSettings = loadFromStorage('settings', DEFAULT_SETTINGS);
    if (rawSettings?.theme === 'light' || rawSettings?.theme === 'dark') {
      return rawSettings.theme;
    }
  } catch {
    // Fallback seguro para Dark Mode
  }
  return 'dark';
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

export const PlatformProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeRoute, setActiveRoute] = useState<NavRoute>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newAnalysisModalOpen, setNewAnalysisModalOpen] = useState(false);
  const [systemStatus, setSystemStatus] = useState<'online' | 'processing' | 'error'>('online');

  const [backendDatasets, setBackendDatasets] = useState<BackendDatasetRecord[]>([]);
  const [backendLoading, setBackendLoading] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [activeExplorerDatasetId, setActiveExplorerDatasetId] = useState<string>('');

  const [hasDemoData, setHasDemoData] = useState<boolean>(readDemoFlag);

  const [datasets, setDatasets] = useState<DatasetRecord[]>(() =>
    loadFromStorage<DatasetRecord[]>('datasets', []).filter(
      (d) => readDemoFlag() || !DEMO_DATASET_IDS.has(d.id)
    )
  );
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(
    () =>
      loadFromStorage<DatasetRecord[]>('datasets', []).find(
        (d) => readDemoFlag() || !DEMO_DATASET_IDS.has(d.id)
      )?.id ?? ''
  );
  const [analyses, setAnalyses] = useState<AnalysisRun[]>(() =>
    loadFromStorage<AnalysisRun[]>('analyses', []).filter(
      (d) => readDemoFlag() || !DEMO_ANALYSIS_IDS.has(d.id)
    )
  );
  const [chatSessions, setChatSessions] = useState<ChatSession[]>(() =>
    loadFromStorage<ChatSession[]>('chats', []).filter(
      (d) => readDemoFlag() || !DEMO_CHAT_IDS.has(d.id)
    )
  );
  const [activeChatId, setActiveChatId] = useState<string>(
    () =>
      loadFromStorage<ChatSession[]>('chats', []).find(
        (d) => readDemoFlag() || !DEMO_CHAT_IDS.has(d.id)
      )?.id ?? ''
  );
  const [activeTraceId, setActiveTraceId] = useState<string>('');
  const [activeSqlSource, setActiveSqlSource] = useState<ActiveSqlSource | null>(null);
  const [sqlHistory, setSqlHistory] = useState<SqlExecutionRecord[]>(() =>
    loadFromStorage<SqlExecutionRecord[]>('sql_history', []).filter(
      (d) => readDemoFlag() || !DEMO_SQL_IDS.has(d.id)
    )
  );
  const [pythonCells, setPythonCells] = useState<PythonCell[]>(() =>
    loadFromStorage<PythonCell[]>('python_cells', []).filter(
      (d) => readDemoFlag() || !DEMO_PYTHON_IDS.has(d.id)
    )
  );
  const [dashboards, setDashboards] = useState<DashboardItem[]>(() =>
    loadFromStorage<DashboardItem[]>('dashboards', []).filter(
      (d) => readDemoFlag() || !DEMO_DASHBOARD_IDS.has(d.id)
    )
  );
  const [reports, setReports] = useState<ReportItem[]>(() =>
    loadFromStorage<ReportItem[]>('reports', []).filter(
      (d) => readDemoFlag() || !DEMO_REPORT_IDS.has(d.id)
    )
  );
  const [activities, setActivities] = useState<ActivityItem[]>(() =>
    loadFromStorage<ActivityItem[]>('activities', []).filter(
      (d) => readDemoFlag() || !DEMO_ACTIVITY_IDS.has(d.id)
    )
  );
  const [connections, setConnections] = useState<DatabaseConnection[]>(() =>
    loadFromStorage<DatabaseConnection[]>('connections', []).filter(
      (d) => readDemoFlag() || !DEMO_CONNECTION_IDS.has(d.id)
    )
  );
  const [settings, setSettings] = useState<WorkspaceSettings>(() => {
    const loaded = { ...DEFAULT_SETTINGS, ...loadFromStorage('settings', DEFAULT_SETTINGS) };
    if (loaded.userRole?.trim().toLowerCase() === 'engenheiro de dados') {
      return { ...loaded, userRole: DEFAULT_SETTINGS.userRole };
    }
    return loaded;
  });
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const cloudSyncHandlerRef = useRef<
    | ((item: {
        id: string;
        kind: 'analysis' | 'sql' | 'report' | 'dashboard' | 'activity';
        title: string;
        summary: string;
        route: string;
      }) => void)
    | null
  >(null);

  const setCloudSyncHandler = useCallback(
    (
      handler:
        | ((item: {
            id: string;
            kind: 'analysis' | 'sql' | 'report' | 'dashboard' | 'activity';
            title: string;
            summary: string;
            route: string;
          }) => void)
        | null
    ) => {
      cloudSyncHandlerRef.current = handler;
    },
    []
  );

  const syncBackendIntoCatalog = useCallback((records: BackendDatasetRecord[]) => {
    const mapped = records.map(backendToPlatformDataset);
    const backendIds = new Set(mapped.map((m) => m.id));
    setDatasets((prev) => {
      const nonBackend = prev.filter((d) => !d.isBackendStored && !backendIds.has(d.id));
      return [...mapped, ...nonBackend];
    });
  }, []);

  const refreshBackendDatasets = useCallback(async () => {
    setBackendLoading(true);
    setBackendError(null);
    try {
      const list = await listBackendDatasets();
      setBackendDatasets(list);
      syncBackendIntoCatalog(list);
      setActiveExplorerDatasetId((prev) =>
        prev && list.some((item) => item.id === prev) ? prev : list[0]?.id ?? ''
      );
      if (list[0]) {
        setSelectedDatasetId((prev) => prev || list[0].id);
      }
    } catch (err) {
      setBackendError(
        err instanceof Error ? err.message : 'Não foi possível conectar ao servidor Python/Pandas.'
      );
    } finally {
      setBackendLoading(false);
    }
  }, [syncBackendIntoCatalog]);

  useEffect(() => {
    refreshBackendDatasets();
  }, [refreshBackendDatasets]);

  useEffect(() => {
    saveToStorage(
      'datasets',
      datasets.filter((d) => !d.isBackendStored)
    );
  }, [datasets]);

  useEffect(() => {
    saveToStorage('analyses', analyses);
  }, [analyses]);

  useEffect(() => {
    saveToStorage('chats', chatSessions);
  }, [chatSessions]);

  useEffect(() => {
    saveToStorage('sql_history', sqlHistory);
  }, [sqlHistory]);

  useEffect(() => {
    saveToStorage('python_cells', pythonCells);
  }, [pythonCells]);

  useEffect(() => {
    saveToStorage('dashboards', dashboards);
  }, [dashboards]);

  useEffect(() => {
    saveToStorage('reports', reports);
  }, [reports]);

  useEffect(() => {
    saveToStorage('activities', activities);
  }, [activities]);

  useEffect(() => {
    saveToStorage('connections', connections);
  }, [connections]);

  useEffect(() => {
    saveToStorage('settings', settings);
  }, [settings]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#020817' : '#F3F6FD');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Armazenamento indisponível
    }
  }, [theme]);

  const setTheme = useCallback((next: ThemeMode) => {
    const root = document.documentElement;
    root.classList.add('theme-transitioning');
    window.setTimeout(() => {
      root.classList.remove('theme-transitioning');
    }, 320);
    setThemeState(next);
    setSettings((prev) => (prev.theme === next ? prev : { ...prev, theme: next }));
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [setTheme, theme]);

  const loadDemoData = useCallback(() => {
    try {
      window.localStorage.setItem(DEMO_FLAG_KEY, 'true');
    } catch {
      // ignore
    }
    setHasDemoData(true);
    setDatasets((prev) => {
      const ids = new Set(prev.map((d) => d.id));
      return [...prev, ...SEED_DATASETS.filter((d) => !ids.has(d.id))];
    });
    setAnalyses((prev) => {
      const ids = new Set(prev.map((d) => d.id));
      return [...prev, ...SEED_ANALYSES.filter((d) => !ids.has(d.id))];
    });
    setChatSessions((prev) => {
      const ids = new Set(prev.map((d) => d.id));
      return [...prev, ...SEED_CHAT_SESSIONS.filter((d) => !ids.has(d.id))];
    });
    setSqlHistory((prev) => {
      const ids = new Set(prev.map((d) => d.id));
      return [...prev, ...SEED_SQL_HISTORY.filter((d) => !ids.has(d.id))];
    });
    setPythonCells((prev) => {
      const ids = new Set(prev.map((d) => d.id));
      return [...prev, ...SEED_PYTHON_CELLS.filter((d) => !ids.has(d.id))];
    });
    setDashboards((prev) => {
      const ids = new Set(prev.map((d) => d.id));
      return [...prev, ...SEED_DASHBOARDS.filter((d) => !ids.has(d.id))];
    });
    setReports((prev) => {
      const ids = new Set(prev.map((d) => d.id));
      return [...prev, ...SEED_REPORTS.filter((d) => !ids.has(d.id))];
    });
    setActivities((prev) => {
      const ids = new Set(prev.map((d) => d.id));
      return [...prev, ...SEED_ACTIVITIES.filter((d) => !ids.has(d.id))];
    });
    setConnections((prev) => {
      const ids = new Set(prev.map((d) => d.id));
      return [...prev, ...SEED_CONNECTIONS.filter((d) => !ids.has(d.id))];
    });
    setSelectedDatasetId((prev) => prev || SEED_DATASETS[0]?.id || '');
    setActiveChatId((prev) => prev || SEED_CHAT_SESSIONS[0]?.id || '');
  }, []);

  const clearDemoData = useCallback(() => {
    try {
      window.localStorage.removeItem(DEMO_FLAG_KEY);
    } catch {
      // ignore
    }
    setHasDemoData(false);
    setDatasets((prev) => prev.filter((d) => !DEMO_DATASET_IDS.has(d.id)));
    setAnalyses((prev) => prev.filter((d) => !DEMO_ANALYSIS_IDS.has(d.id)));
    setChatSessions((prev) => prev.filter((d) => !DEMO_CHAT_IDS.has(d.id)));
    setSqlHistory((prev) => prev.filter((d) => !DEMO_SQL_IDS.has(d.id)));
    setPythonCells((prev) => prev.filter((d) => !DEMO_PYTHON_IDS.has(d.id)));
    setDashboards((prev) => prev.filter((d) => !DEMO_DASHBOARD_IDS.has(d.id)));
    setReports((prev) => prev.filter((d) => !DEMO_REPORT_IDS.has(d.id)));
    setActivities((prev) => prev.filter((d) => !DEMO_ACTIVITY_IDS.has(d.id)));
    setConnections((prev) => prev.filter((d) => !DEMO_CONNECTION_IDS.has(d.id)));
    setSelectedDatasetId((prev) => (DEMO_DATASET_IDS.has(prev) ? '' : prev));
    setActiveChatId((prev) => (DEMO_CHAT_IDS.has(prev) ? '' : prev));
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = uid('toast');
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const logActivity = useCallback((item: Omit<ActivityItem, 'id' | 'timestamp'>) => {
    const id = uid('act');
    setActivities((prev) => [
      {
        ...item,
        id,
        timestamp: new Date().toISOString(),
      },
      ...prev.slice(0, 29),
    ]);
    const kind: 'analysis' | 'sql' | 'report' | 'dashboard' | 'activity' =
      item.type === 'analysis'
        ? item.route === 'dashboards'
          ? 'dashboard'
          : 'analysis'
        : item.type === 'sql'
        ? 'sql'
        : item.type === 'report'
        ? 'report'
        : 'activity';
    cloudSyncHandlerRef.current?.({
      id,
      kind,
      title: item.title,
      summary: item.description,
      route: item.route,
    });
  }, []);

  const upsertBackendDataset = useCallback(
    (record: BackendDatasetRecord) => {
      setBackendDatasets((prev) => {
        const filtered = prev.filter((d) => d.id !== record.id);
        const next = [record, ...filtered];
        syncBackendIntoCatalog(next);
        return next;
      });
      setActiveExplorerDatasetId(record.id);
      setSelectedDatasetId(record.id);
    },
    [syncBackendIntoCatalog]
  );

  const removeBackendDatasetById = useCallback(
    async (id: string) => {
      await deleteBackendDataset(id);
      setBackendDatasets((prev) => {
        const next = prev.filter((d) => d.id !== id);
        syncBackendIntoCatalog(next);
        setActiveExplorerDatasetId((cur) => (cur === id ? next[0]?.id ?? '' : cur));
        return next;
      });
      setDatasets((prev) => prev.filter((d) => d.id !== id));
      if (selectedDatasetId === id) {
        setSelectedDatasetId('');
      }
    },
    [selectedDatasetId, syncBackendIntoCatalog]
  );

  const addDataset = useCallback(
    (dataset: DatasetRecord) => {
      setDatasets((prev) => [dataset, ...prev]);
      setSelectedDatasetId(dataset.id);
      logActivity({
        type: 'import',
        title: `Base importada: ${dataset.name}`,
        description: `${dataset.rowCount.toLocaleString('pt-BR')} registros · ${dataset.columnCount} colunas`,
        route: 'database',
      });
    },
    [logActivity]
  );

  const removeDataset = useCallback(
    (id: string) => {
      const target = datasets.find((d) => d.id === id);
      if (target?.isBackendStored) {
        void removeBackendDatasetById(id);
        return;
      }
      setDatasets((prev) => {
        const next = prev.filter((d) => d.id !== id);
        if (selectedDatasetId === id) {
          setSelectedDatasetId(next[0]?.id ?? '');
        }
        return next;
      });
    },
    [datasets, removeBackendDatasetById, selectedDatasetId]
  );

  const addAnalysis = useCallback(
    (analysis: AnalysisRun) => {
      setAnalyses((prev) => [analysis, ...prev]);
      logActivity({
        type: 'analysis',
        title: `Análise executada: ${analysis.title}`,
        description: `${analysis.datasetName} · modo ${analysis.mode.toUpperCase()}`,
        route: 'analysis',
      });
    },
    [logActivity]
  );

  const createChatSession = useCallback(
    (datasetId?: string) => {
      const id = uid('chat');
      const newSession: ChatSession = {
        id,
        title: 'Nova conversa',
        datasetId: datasetId ?? selectedDatasetId,
        updatedAt: new Date().toISOString(),
        messages: [],
      };
      setChatSessions((prev) => [newSession, ...prev]);
      setActiveChatId(id);
      return id;
    },
    [selectedDatasetId]
  );

  const updateChatSession = useCallback((session: ChatSession) => {
    setChatSessions((prev) => prev.map((s) => (s.id === session.id ? session : s)));
  }, []);

  const deleteChatSession = useCallback(
    (id: string) => {
      setChatSessions((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (activeChatId === id) {
          setActiveChatId(next[0]?.id ?? '');
        }
        return next;
      });
    },
    [activeChatId]
  );

  const addSqlRecord = useCallback(
    (record: SqlExecutionRecord) => {
      setSqlHistory((prev) => [record, ...prev.slice(0, 29)]);
      if (record.status === 'success') {
        logActivity({
          type: 'sql',
          title: 'Consulta SQL executada',
          description: `${record.rowCount} linhas em ${record.executionMs} ms`,
          route: 'sql',
        });
      }
    },
    [logActivity]
  );

  const addDashboard = useCallback(
    (item: DashboardItem) => {
      setDashboards((prev) => [item, ...prev]);
      logActivity({
        type: 'analysis',
        title: `Dashboard criado: ${item.title}`,
        description: `${item.category} · ${item.datasetName}`,
        route: 'dashboards',
      });
    },
    [logActivity]
  );

  const addReport = useCallback(
    (report: ReportItem) => {
      setReports((prev) => [report, ...prev]);
      logActivity({
        type: 'report',
        title: `Relatório gerado: ${report.title}`,
        description: `${report.format} · ${report.datasetName}`,
        route: 'reports',
      });
    },
    [logActivity]
  );

  const addConnection = useCallback((conn: DatabaseConnection) => {
    setConnections((prev) => [conn, ...prev]);
  }, []);

  const updateSettings = useCallback((partial: Partial<WorkspaceSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
  }, []);

  const contextValue = useMemo<PlatformContextValue>(
    () => ({
      activeRoute,
      setActiveRoute,
      sidebarCollapsed,
      setSidebarCollapsed,
      mobileMenuOpen,
      setMobileMenuOpen,
      newAnalysisModalOpen,
      setNewAnalysisModalOpen,
      selectedDatasetId,
      setSelectedDatasetId,
      backendDatasets,
      backendLoading,
      backendError,
      activeExplorerDatasetId,
      setActiveExplorerDatasetId,
      refreshBackendDatasets,
      upsertBackendDataset,
      removeBackendDatasetById,
      datasets,
      addDataset,
      removeDataset,
      analyses,
      addAnalysis,
      chatSessions,
      activeChatId,
      setActiveChatId,
      createChatSession,
      updateChatSession,
      deleteChatSession,
      activeTraceId,
      setActiveTraceId,
      activeSqlSource,
      setActiveSqlSource,
      sqlHistory,
      addSqlRecord,
      pythonCells,
      setPythonCells,
      dashboards,
      addDashboard,
      reports,
      addReport,
      activities,
      logActivity,
      connections,
      addConnection,
      settings,
      updateSettings,
      theme,
      setTheme,
      toggleTheme,
      toasts,
      pushToast,
      dismissToast,
      systemStatus,
      setSystemStatus,
      hasDemoData,
      loadDemoData,
      clearDemoData,
      setCloudSyncHandler,
    }),
    [
      activeRoute,
      sidebarCollapsed,
      mobileMenuOpen,
      newAnalysisModalOpen,
      selectedDatasetId,
      backendDatasets,
      backendLoading,
      backendError,
      activeExplorerDatasetId,
      refreshBackendDatasets,
      upsertBackendDataset,
      removeBackendDatasetById,
      datasets,
      addDataset,
      removeDataset,
      analyses,
      addAnalysis,
      chatSessions,
      activeChatId,
      createChatSession,
      updateChatSession,
      deleteChatSession,
      activeTraceId,
      activeSqlSource,
      sqlHistory,
      addSqlRecord,
      pythonCells,
      dashboards,
      addDashboard,
      reports,
      addReport,
      activities,
      logActivity,
      connections,
      addConnection,
      settings,
      updateSettings,
      theme,
      setTheme,
      toggleTheme,
      toasts,
      pushToast,
      dismissToast,
      systemStatus,
      hasDemoData,
      loadDemoData,
      clearDemoData,
      setCloudSyncHandler,
    ]
  );

  return <PlatformContext.Provider value={contextValue}>{children}</PlatformContext.Provider>;
};

export function usePlatform(): PlatformContextValue {
  const ctx = useContext(PlatformContext);
  if (!ctx) throw new Error('usePlatform deve ser usado dentro de PlatformProvider');
  return ctx;
}
