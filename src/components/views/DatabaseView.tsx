import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  Eye,
  KeyRound,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  TableProperties,
  TerminalSquare,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import {
  createDbConnection,
  deleteDbConnection,
  inspectDbSchema,
  listDbConnections,
  testDbConnection,
  updateDbConnectionPermissions,
} from '../../services/databaseApi';
import {
  DatabaseSchemaInfo,
  DatasetRecord,
  DbEngineType,
  DbPermissionRole,
  DbSslMode,
  PublicDbConnection,
  SchemaTableInfo,
} from '../../types/platform';
import {
  downloadTextFile,
  formatNumber,
  formatRelativeTime,
  rowsToCsv,
} from '../../utils/formatters';
import {
  Button,
  EmptyState,
  ErrorBanner,
  Modal,
  Panel,
  SectionHeader,
} from '../ui/Primitives';

const ROLE_LABELS: Record<DbPermissionRole, string> = {
  viewer: 'Visualizador',
  analyst: 'Analista',
  admin: 'Administrador',
};

const CONN_STATUS_META: Record<
  PublicDbConnection['status'],
  { label: string; className: string }
> = {
  connected: { label: 'Conectado', className: 'text-emerald-400' },
  error: { label: 'Erro', className: 'text-rose-400' },
  pending: { label: 'Pendente', className: 'text-amber-300' },
};

export const DatabaseView: React.FC = () => {
  const {
    datasets,
    removeDataset,
    setActiveRoute,
    setActiveSqlSource,
    pushToast,
  } = usePlatform();

  /* Conexões reais PostgreSQL / Supabase (SQLAlchemy) */
  const [pgConnections, setPgConnections] = useState<PublicDbConnection[]>([]);
  const [connLoading, setConnLoading] = useState(true);
  const [connListError, setConnListError] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);

  /* Modal Nova Conexão */
  const [connModalOpen, setConnModalOpen] = useState(false);
  const [inputMode, setInputMode] = useState<'fields' | 'uri'>('fields');
  const [connName, setConnName] = useState('');
  const [connEngine, setConnEngine] = useState<DbEngineType>('postgresql');
  const [connUri, setConnUri] = useState('');
  const [connHost, setConnHost] = useState('');
  const [connPort, setConnPort] = useState('5432');
  const [connDb, setConnDb] = useState('');
  const [connSchema, setConnSchema] = useState('public');
  const [connUser, setConnUser] = useState('');
  const [connPass, setConnPass] = useState('');
  const [connSsl, setConnSsl] = useState<DbSslMode>('require');
  const [connRole, setConnRole] = useState<DbPermissionRole>('analyst');
  const [connOnlySelect, setConnOnlySelect] = useState(true);
  const [connMaxRows, setConnMaxRows] = useState('200');
  const [connTimeout, setConnTimeout] = useState('8');
  const [connAllowAi, setConnAllowAi] = useState(true);
  const [savingConn, setSavingConn] = useState(false);
  const [connFormError, setConnFormError] = useState<string | null>(null);

  /* Modal Schema / Tabelas / Relacionamentos */
  const [schemaConn, setSchemaConn] = useState<PublicDbConnection | null>(null);
  const [schemaData, setSchemaData] = useState<DatabaseSchemaInfo | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [selectedTableName, setSelectedTableName] = useState<string>('');
  const [draftAllowedTables, setDraftAllowedTables] = useState<string[]>([]);
  const [savingAllowed, setSavingAllowed] = useState(false);

  /* Modal Permissões */
  const [permConn, setPermConn] = useState<PublicDbConnection | null>(null);
  const [permRole, setPermRole] = useState<DbPermissionRole>('analyst');
  const [permOnlySelect, setPermOnlySelect] = useState(true);
  const [permMaxRows, setPermMaxRows] = useState('200');
  const [permTimeout, setPermTimeout] = useState('8');
  const [permAllowAi, setPermAllowAi] = useState(true);
  const [savingPerm, setSavingPerm] = useState(false);

  /* Catálogo de bases da sessão */
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [previewDataset, setPreviewDataset] = useState<DatasetRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DatasetRecord | null>(null);
  const [deleteConnTarget, setDeleteConnTarget] = useState<PublicDbConnection | null>(null);

  const loadConnections = useCallback(async () => {
    setConnLoading(true);
    setConnListError(null);
    try {
      const list = await listDbConnections();
      setPgConnections(list);
    } catch (err) {
      setConnListError(
        err instanceof Error ? err.message : 'Falha ao carregar conexões do servidor.'
      );
    } finally {
      setConnLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConnections();
  }, [loadConnections]);

  const filtered = useMemo(() => {
    return datasets.filter((d) => {
      const matchesSource = sourceFilter === 'all' || d.sourceType === sourceFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.schemaName.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q);
      return matchesSource && matchesSearch;
    });
  }, [datasets, search, sourceFilter]);

  const selectedTable: SchemaTableInfo | undefined = useMemo(() => {
    if (!schemaData) return undefined;
    return (
      schemaData.tables.find((t) => t.name === selectedTableName) || schemaData.tables[0]
    );
  }, [schemaData, selectedTableName]);

  const resetConnForm = () => {
    setConnName('');
    setConnEngine('postgresql');
    setConnUri('');
    setConnHost('');
    setConnPort('5432');
    setConnDb('');
    setConnSchema('public');
    setConnUser('');
    setConnPass('');
    setConnSsl('require');
    setConnRole('analyst');
    setConnOnlySelect(true);
    setConnMaxRows('200');
    setConnTimeout('8');
    setConnAllowAi(true);
    setConnFormError(null);
  };

  const handleCreateConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnFormError(null);

    if (!connName.trim()) {
      setConnFormError('Informe um nome amigável para identificar a conexão.');
      return;
    }
    if (inputMode === 'uri' && !connUri.trim()) {
      setConnFormError('Cole a URI PostgreSQL/Supabase (postgresql://...).');
      return;
    }
    if (inputMode === 'fields' && (!connHost.trim() || !connDb.trim() || !connUser.trim())) {
      setConnFormError('Preencha host, database e usuário.');
      return;
    }

    setSavingConn(true);
    try {
      const created = await createDbConnection({
        name: connName.trim(),
        engine: connEngine,
        schema: connSchema.trim() || 'public',
        ...(inputMode === 'uri'
          ? { uri: connUri.trim() }
          : {
              host: connHost.trim(),
              port: Number(connPort || 5432),
              database: connDb.trim(),
              username: connUser.trim(),
              password: connPass,
              sslMode: connSsl,
            }),
        testOnSave: true,
        permissions: {
          role: connRole,
          allowOnlySelect: connOnlySelect,
          maxRows: Number(connMaxRows || 200),
          timeoutSec: Number(connTimeout || 8),
          allowAiAccess: connAllowAi,
        },
      });
      setPgConnections((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
      setConnModalOpen(false);
      resetConnForm();
      pushToast({
        type: created.status === 'connected' ? 'success' : 'info',
        title:
          created.status === 'connected'
            ? 'Conexão validada e salva'
            : 'Perfil salvo com aviso',
        message:
          created.status === 'connected'
            ? `${created.tableCount ?? 0} tabela(s) localizada(s) via SQLAlchemy.`
            : created.lastError || 'Verifique os dados de rede ou credenciais.',
      });
    } catch (err) {
      setConnFormError(err instanceof Error ? err.message : 'Erro ao salvar conexão.');
    } finally {
      setSavingConn(false);
    }
  };

  const handleTestConnection = async (conn: PublicDbConnection) => {
    setTestingId(conn.id);
    try {
      const res = await testDbConnection(conn.id);
      setPgConnections((prev) =>
        prev.map((c) => (c.id === conn.id ? res.connection : c))
      );
      pushToast({
        type: 'success',
        title: 'Conexão ativa',
        message: `${conn.name} respondeu em ${res.latencyMs ?? 0} ms (${res.tableCount ?? 0} tabelas).`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao conectar.';
      pushToast({ type: 'error', title: 'Falha no teste', message: msg });
      await loadConnections();
    } finally {
      setTestingId(null);
    }
  };

  const handleOpenSchema = async (conn: PublicDbConnection) => {
    setSchemaConn(conn);
    setSchemaData(null);
    setSchemaError(null);
    setSchemaLoading(true);
    setDraftAllowedTables(conn.allowedTables || []);
    try {
      const res = await inspectDbSchema({
        sourceType: 'external',
        sourceId: conn.id,
        onlyAuthorized: false,
      });
      setSchemaData(res.schemaInfo);
      setSelectedTableName(res.schemaInfo.tables[0]?.name || '');
      if (res.connection) {
        setPgConnections((prev) =>
          prev.map((c) => (c.id === conn.id ? res.connection! : c))
        );
      }
    } catch (err) {
      setSchemaError(
        err instanceof Error ? err.message : 'Erro ao inspecionar tabelas via SQLAlchemy.'
      );
    } finally {
      setSchemaLoading(false);
    }
  };

  const handleToggleAuthorizedTable = (tableName: string) => {
    if (!schemaData) return;
    setDraftAllowedTables((prev) => {
      // Se estava vazio (=todas autorizadas), inicia lista explícita com todas exceto a desmarcada
      if (prev.length === 0) {
        return schemaData.tables.map((t) => t.name).filter((n) => n !== tableName);
      }
      return prev.includes(tableName)
        ? prev.filter((n) => n !== tableName)
        : [...prev, tableName];
    });
  };

  const handleSaveAllowedTables = async () => {
    if (!schemaConn) return;
    setSavingAllowed(true);
    try {
      const updated = await updateDbConnectionPermissions(schemaConn.id, {
        allowedTables: draftAllowedTables,
      });
      setPgConnections((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setSchemaConn(updated);
      pushToast({
        type: 'success',
        title: 'Tabelas autorizadas atualizadas',
        message:
          updated.allowedTables.length === 0
            ? 'Todas as tabelas do schema estão liberadas para consulta.'
            : `${updated.allowedTables.length} tabela(s) autorizada(s) para SQL e IA.`,
      });
    } catch (err) {
      setSchemaError(err instanceof Error ? err.message : 'Erro ao salvar permissões.');
    } finally {
      setSavingAllowed(false);
    }
  };

  const handleOpenPermissions = (conn: PublicDbConnection) => {
    setPermConn(conn);
    setPermRole(conn.permissions.role);
    setPermOnlySelect(conn.permissions.allowOnlySelect);
    setPermMaxRows(String(conn.permissions.maxRows));
    setPermTimeout(String(conn.permissions.timeoutSec));
    setPermAllowAi(conn.permissions.allowAiAccess);
  };

  const handleSavePermissions = async () => {
    if (!permConn) return;
    setSavingPerm(true);
    try {
      const updated = await updateDbConnectionPermissions(permConn.id, {
        permissions: {
          role: permRole,
          allowOnlySelect: permOnlySelect,
          maxRows: Number(permMaxRows || 200),
          timeoutSec: Number(permTimeout || 8),
          allowAiAccess: permAllowAi,
        },
      });
      setPgConnections((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setPermConn(null);
      pushToast({
        type: 'success',
        title: 'Permissões atualizadas',
        message: `${updated.name} · ${ROLE_LABELS[updated.permissions.role]}`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Erro ao atualizar',
        message: err instanceof Error ? err.message : 'Tente novamente.',
      });
    } finally {
      setSavingPerm(false);
    }
  };

  const handleConfirmDeleteConn = async () => {
    if (!deleteConnTarget) return;
    try {
      await deleteDbConnection(deleteConnTarget.id);
      setPgConnections((prev) => prev.filter((c) => c.id !== deleteConnTarget.id));
      pushToast({
        type: 'info',
        title: 'Conexão removida',
        message: deleteConnTarget.name,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Erro ao remover',
        message: err instanceof Error ? err.message : 'Falha ao excluir conexão.',
      });
    } finally {
      setDeleteConnTarget(null);
    }
  };

  const handleExport = (ds: DatasetRecord) => {
    const csv = rowsToCsv(
      ds.columns.map((c) => c.name),
      ds.rows
    );
    downloadTextFile(
      `${ds.name.toLowerCase().replace(/\s+/g, '_')}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    pushToast({ type: 'success', title: 'Exportação concluída', message: `${ds.name}.csv` });
  };

  const openQueryOnDataset = (ds: DatasetRecord) => {
    const safeTbl = ds.name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase();
    const cols = ds.columns
      .slice(0, 6)
      .map((c) => (/\s/.test(c.name) ? `"${c.name}"` : c.name))
      .join(', ');
    setActiveSqlSource({
      sourceType: 'dataset',
      sourceId: ds.isBackendStored ? ds.id : '',
      initialQuery: `SELECT ${cols || '*'}\nFROM ${safeTbl || 'dados'}\nLIMIT 25;`,
    });
    setActiveRoute('sql');
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Banco de dados"
        description="Conecte bancos PostgreSQL e Supabase via SQLAlchemy com credenciais criptografadas no servidor, inspecione tabelas e relacionamentos e defina permissões por conexão."
        action={
          <>
            <Button variant="secondary" size="sm" onClick={loadConnections} disabled={connLoading}>
              <RefreshCw className={`w-3.5 h-3.5 ${connLoading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </Button>
            <Button size="sm" onClick={() => setConnModalOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Conectar banco</span>
            </Button>
          </>
        }
      />

      {connListError && <ErrorBanner message={connListError} onDismiss={() => setConnListError(null)} />}

      {/* Conexões PostgreSQL / Supabase reais */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white">
            Conexões PostgreSQL &amp; Supabase ({pgConnections.length})
          </h2>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#6E7484]">
            <Lock className="w-3.5 h-3.5 text-[#00E5FF]" />
            Credenciais criptografadas com AES-256-GCM no servidor (nunca exibidas na interface)
          </span>
        </div>

        {connLoading ? (
          <Panel className="p-6 text-xs text-[#A0A5B0]">Carregando conexões da sessão...</Panel>
        ) : pgConnections.length === 0 ? (
          <EmptyState
            icon={<Database className="w-5 h-5" />}
            title="Nenhum banco PostgreSQL ou Supabase conectado"
            description="Cadastre uma conexão real usando campos separados ou URI segura. Você também pode executar consultas SQLAlchemy sobre seus arquivos CSV/XLSX/XLS importados."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <Button size="sm" onClick={() => setConnModalOpen(true)}>
                  <Plus className="w-4 h-4" />
                  <span>Conectar PostgreSQL / Supabase</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setActiveRoute('import')}>
                  <Upload className="w-4 h-4" />
                  <span>Importar CSV / Excel</span>
                </Button>
              </div>
            }
          />
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {pgConnections.map((conn) => {
              const st = CONN_STATUS_META[conn.status];
              return (
                <Panel key={conn.id} className="p-5 flex flex-col justify-between gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-white truncate">{conn.name}</p>
                        <span className="text-[11px] text-[#00E5FF] font-medium uppercase">
                          {conn.engine}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#A0A5B0] font-mono truncate">
                        {conn.host}:{conn.port} / {conn.database} ({conn.schema})
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6E7484] tabular-nums">
                        <span className={`font-medium ${st.className}`}>{st.label}</span>
                        <span>SSL: {conn.sslMode}</span>
                        <span>Perfil: {ROLE_LABELS[conn.permissions.role]}</span>
                        <span>
                          {conn.permissions.allowOnlySelect ? 'Somente SELECT' : 'Personalizado'}
                        </span>
                        <span>Máx.: {conn.permissions.maxRows} linhas</span>
                        <span>
                          {conn.allowedTables.length === 0
                            ? `${conn.tableCount ?? '—'} tabela(s)`
                            : `${conn.allowedTables.length} autorizada(s)`}
                        </span>
                      </div>
                      {conn.lastError && (
                        <p className="mt-2 text-xs text-rose-300 leading-relaxed">
                          {conn.lastError}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={testingId === conn.id}
                        onClick={() => handleTestConnection(conn)}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Testar</span>
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenSchema(conn)}
                      >
                        <TableProperties className="w-3.5 h-3.5" />
                        <span>Tabelas &amp; Schema</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleOpenPermissions(conn)}
                      >
                        <Shield className="w-3.5 h-3.5" />
                        <span>Permissões</span>
                      </Button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        onClick={() => {
                          setActiveSqlSource({ sourceType: 'external', sourceId: conn.id });
                          setActiveRoute('sql');
                        }}
                      >
                        <TerminalSquare className="w-3.5 h-3.5" />
                        <span>SQL</span>
                      </Button>
                      <button
                        type="button"
                        onClick={() => setDeleteConnTarget(conn)}
                        aria-label="Remover conexão"
                        className="p-2 rounded-lg text-[#6E7484] hover:text-rose-400 hover:bg-white/[0.06] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </Panel>
              );
            })}
          </div>
        )}
      </div>

      {/* Catálogo de bases importadas / locais */}
      <div className="space-y-4 pt-2 border-t border-white/[0.08]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Bases catalogadas na sessão</h2>
            <p className="text-xs text-[#6E7484]">
              Arquivos CSV, XLSX e XLS importados podem ser consultados diretamente com SQLAlchemy na página Consultas SQL.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setActiveRoute('import')}>
            <Upload className="w-3.5 h-3.5" />
            <span>Importar arquivo</span>
          </Button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#6E7484] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar base ou schema..."
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#11131C] border border-white/[0.1] text-sm text-white placeholder:text-[#6E7484] focus:outline-none focus:border-[#00E5FF]"
            />
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#11131C] border border-white/[0.08] overflow-x-auto">
            {[
              { id: 'all', label: 'Todas' },
              { id: 'csv', label: 'CSV' },
              { id: 'xlsx', label: 'XLSX' },
              { id: 'xls', label: 'XLS' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSourceFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                  sourceFilter === tab.id
                    ? 'bg-[#1C2030] text-white'
                    : 'text-[#A0A5B0] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Database className="w-5 h-5" />}
            title="Nenhuma base encontrada"
            description="Ajuste o filtro ou importe um arquivo CSV, XLSX ou XLS."
          />
        ) : (
          <Panel className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-white/[0.08] text-xs text-[#A0A5B0]">
                  <th className="px-5 py-3 font-medium">Base / Schema</th>
                  <th className="px-4 py-3 font-medium">Origem</th>
                  <th className="px-4 py-3 font-medium text-right">Registros</th>
                  <th className="px-4 py-3 font-medium text-right">Colunas</th>
                  <th className="px-4 py-3 font-medium text-right">Tamanho</th>
                  <th className="px-4 py-3 font-medium">Atualizado</th>
                  <th className="px-5 py-3 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filtered.map((ds) => (
                  <tr key={ds.id} className="hover:bg-white/[0.025] transition-colors">
                    <td className="px-5 py-3.5 min-w-[220px]">
                      <p className="font-medium text-white">{ds.name}</p>
                      <p className="text-xs text-[#6E7484] font-mono mt-0.5">{ds.schemaName}</p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#A0A5B0] uppercase">
                      {ds.sourceType}
                    </td>
                    <td className="px-4 py-3.5 text-right text-white tabular-nums font-mono text-xs">
                      {formatNumber(ds.rowCount)}
                    </td>
                    <td className="px-4 py-3.5 text-right text-[#A0A5B0] tabular-nums font-mono text-xs">
                      {ds.columnCount}
                    </td>
                    <td className="px-4 py-3.5 text-right text-[#A0A5B0] tabular-nums text-xs">
                      {ds.sizeLabel}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#6E7484] whitespace-nowrap">
                      {formatRelativeTime(ds.updatedAt)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openQueryOnDataset(ds)}
                          title="Consultar no Editor SQL"
                          className="p-1.5 rounded-md text-[#A0A5B0] hover:text-[#00E5FF] hover:bg-white/[0.06] cursor-pointer"
                        >
                          <TerminalSquare className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewDataset(ds)}
                          title="Inspecionar"
                          className="p-1.5 rounded-md text-[#A0A5B0] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExport(ds)}
                          title="Exportar CSV"
                          className="p-1.5 rounded-md text-[#A0A5B0] hover:text-[#00E5FF] hover:bg-white/[0.06] cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(ds)}
                          title="Remover"
                          className="p-1.5 rounded-md text-[#A0A5B0] hover:text-rose-400 hover:bg-white/[0.06] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}
      </div>

      {/* Modal: Nova Conexão PostgreSQL / Supabase */}
      <Modal
        open={connModalOpen}
        onClose={() => !savingConn && setConnModalOpen(false)}
        title="Conectar PostgreSQL ou Supabase"
        description="As credenciais são enviadas com segurança ao backend, criptografadas com AES-256-GCM e nunca retornadas para o navegador."
        size="lg"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setConnModalOpen(false)} disabled={savingConn}>
              Cancelar
            </Button>
            <Button size="sm" loading={savingConn} onClick={handleCreateConnection}>
              Salvar e testar conexão
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateConnection} className="space-y-4">
          {connFormError && (
            <ErrorBanner message={connFormError} onDismiss={() => setConnFormError(null)} />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Nome da conexão</label>
              <input
                value={connName}
                onChange={(e) => setConnName(e.target.value)}
                placeholder="Ex.: Supabase Produção (Leitura)"
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Banco / Provedor</label>
              <select
                value={connEngine}
                onChange={(e) => {
                  const val = e.target.value as DbEngineType;
                  setConnEngine(val);
                  if (val === 'supabase') setConnSsl('require');
                }}
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
              >
                <option value="postgresql">PostgreSQL</option>
                <option value="supabase">Supabase (PostgreSQL)</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0A0B10] border border-white/[0.08] w-fit">
            <button
              type="button"
              onClick={() => setInputMode('fields')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                inputMode === 'fields' ? 'bg-[#1C2030] text-white' : 'text-[#A0A5B0] hover:text-white'
              }`}
            >
              Campos separados
            </button>
            <button
              type="button"
              onClick={() => setInputMode('uri')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                inputMode === 'uri' ? 'bg-[#1C2030] text-white' : 'text-[#A0A5B0] hover:text-white'
              }`}
            >
              URI de conexão
            </button>
          </div>

          {inputMode === 'uri' ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-[#A0A5B0] mb-1">
                  String de conexão (postgresql://...)
                </label>
                <input
                  type="password"
                  value={connUri}
                  onChange={(e) => setConnUri(e.target.value)}
                  autoComplete="new-password"
                  placeholder="postgresql://usuario:senha@db.xxx.supabase.co:5432/postgres"
                  className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm font-mono text-white focus:outline-none focus:border-[#00E5FF]"
                />
              </div>
              <div className="max-w-xs">
                <label className="block text-xs text-[#A0A5B0] mb-1">Schema padrão</label>
                <input
                  value={connSchema}
                  onChange={(e) => setConnSchema(e.target.value)}
                  placeholder="public"
                  className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm font-mono text-white focus:outline-none focus:border-[#00E5FF]"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-3">
                  <label className="block text-xs text-[#A0A5B0] mb-1">Host / Endpoint</label>
                  <input
                    value={connHost}
                    onChange={(e) => setConnHost(e.target.value)}
                    placeholder={
                      connEngine === 'supabase'
                        ? 'db.seuprojeto.supabase.co'
                        : 'seu-banco.exemplo.com'
                    }
                    className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm font-mono text-white focus:outline-none focus:border-[#00E5FF]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A0A5B0] mb-1">Porta</label>
                  <input
                    type="number"
                    value={connPort}
                    onChange={(e) => setConnPort(e.target.value)}
                    placeholder="5432"
                    className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm font-mono text-white focus:outline-none focus:border-[#00E5FF] tabular-nums"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[#A0A5B0] mb-1">Database</label>
                  <input
                    value={connDb}
                    onChange={(e) => setConnDb(e.target.value)}
                    placeholder="postgres"
                    className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm font-mono text-white focus:outline-none focus:border-[#00E5FF]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A0A5B0] mb-1">Schema</label>
                  <input
                    value={connSchema}
                    onChange={(e) => setConnSchema(e.target.value)}
                    placeholder="public"
                    className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm font-mono text-white focus:outline-none focus:border-[#00E5FF]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A0A5B0] mb-1">SSL Mode</label>
                  <select
                    value={connSsl}
                    onChange={(e) => setConnSsl(e.target.value as DbSslMode)}
                    className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
                  >
                    <option value="require">require (recomendado)</option>
                    <option value="verify-ca">verify-ca</option>
                    <option value="verify-full">verify-full</option>
                    <option value="prefer">prefer</option>
                    <option value="disable">disable</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#A0A5B0] mb-1">Usuário</label>
                  <input
                    value={connUser}
                    onChange={(e) => setConnUser(e.target.value)}
                    autoComplete="off"
                    placeholder="readonly_user"
                    className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm font-mono text-white focus:outline-none focus:border-[#00E5FF]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A0A5B0] mb-1">Senha</label>
                  <input
                    type="password"
                    value={connPass}
                    onChange={(e) => setConnPass(e.target.value)}
                    autoComplete="new-password"
                    placeholder="••••••••"
                    className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-white/[0.08] space-y-3">
            <p className="text-xs font-semibold text-white">Permissões e limites de execução</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[#A0A5B0] mb-1">Perfil de acesso</label>
                <select
                  value={connRole}
                  onChange={(e) => setConnRole(e.target.value as DbPermissionRole)}
                  className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF]"
                >
                  <option value="viewer">Visualizador (máx. 100 linhas)</option>
                  <option value="analyst">Analista (máx. 500 linhas)</option>
                  <option value="admin">Administrador (máx. 500 linhas)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#A0A5B0] mb-1">Limite de linhas</label>
                <input
                  type="number"
                  min={1}
                  max={connRole === 'viewer' ? 100 : 500}
                  value={connMaxRows}
                  onChange={(e) => setConnMaxRows(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs font-mono text-white tabular-nums focus:outline-none focus:border-[#00E5FF]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#A0A5B0] mb-1">Timeout (segundos)</label>
                <input
                  type="number"
                  min={2}
                  max={15}
                  value={connTimeout}
                  onChange={(e) => setConnTimeout(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs font-mono text-white tabular-nums focus:outline-none focus:border-[#00E5FF]"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-5 pt-1 text-xs text-[#D7DBE3]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={connOnlySelect}
                  onChange={(e) => setConnOnlySelect(e.target.checked)}
                  className="accent-[#00E5FF]"
                />
                <span>Permitir somente SELECT (recomendado)</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={connAllowAi}
                  onChange={(e) => setConnAllowAi(e.target.checked)}
                  className="accent-[#00E5FF]"
                />
                <span>Autorizar geração de SQL com IA</span>
              </label>
            </div>
          </div>
        </form>
      </Modal>

      {/* Modal: Explorador de Schema (Tabelas, Colunas, PK/FK, Relacionamentos e Autorização) */}
      <Modal
        open={Boolean(schemaConn)}
        onClose={() => setSchemaConn(null)}
        title={`Schema — ${schemaConn?.name ?? ''}`}
        description="Inspeção real via SQLAlchemy Inspector. Marque quais tabelas estão autorizadas para consultas SQL e para a IA."
        size="xl"
        footer={
          schemaConn && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setSchemaConn(null)}>
                Fechar
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={savingAllowed}
                onClick={handleSaveAllowedTables}
                disabled={!schemaData}
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Salvar tabelas autorizadas</span>
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  const tablePart = selectedTable ? `SELECT *\nFROM "${selectedTable.name}"\nLIMIT 25;` : '';
                  setActiveSqlSource({
                    sourceType: 'external',
                    sourceId: schemaConn.id,
                    initialQuery: tablePart || undefined,
                  });
                  setSchemaConn(null);
                  setActiveRoute('sql');
                }}
              >
                <TerminalSquare className="w-3.5 h-3.5" />
                <span>Consultar no Editor SQL</span>
              </Button>
            </>
          )
        }
      >
        {schemaLoading ? (
          <p className="py-8 text-center text-xs text-[#A0A5B0]">
            Inspecionando tabelas, colunas e relacionamentos com SQLAlchemy...
          </p>
        ) : schemaError ? (
          <ErrorBanner message={schemaError} />
        ) : schemaData ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              {/* Lista de tabelas com toggle de autorização */}
              <div className="md:col-span-5 rounded-lg border border-white/[0.08] bg-[#0A0B10] overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-white/[0.08] flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    Tabelas e Views ({schemaData.tables.length})
                  </span>
                  <span className="text-[11px] text-[#6E7484]">
                    {draftAllowedTables.length === 0
                      ? 'Todas liberadas'
                      : `${draftAllowedTables.length} autorizada(s)`}
                  </span>
                </div>
                <div className="max-h-[320px] overflow-y-auto divide-y divide-white/[0.05]">
                  {schemaData.tables.length === 0 ? (
                    <p className="p-3.5 text-xs text-[#6E7484]">
                      Nenhuma tabela encontrada no schema "{schemaData.schema}".
                    </p>
                  ) : (
                    schemaData.tables.map((tbl) => {
                      const isChecked =
                        draftAllowedTables.length === 0 || draftAllowedTables.includes(tbl.name);
                      const isSelected = selectedTable?.name === tbl.name;
                      return (
                        <div
                          key={tbl.name}
                          className={`px-3 py-2 flex items-center gap-2.5 text-xs ${
                            isSelected ? 'bg-[#00E5FF]/[0.08]' : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleAuthorizedTable(tbl.name)}
                            aria-label={`Autorizar tabela ${tbl.name}`}
                            className="accent-[#00E5FF] shrink-0 cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() => setSelectedTableName(tbl.name)}
                            className="flex-1 min-w-0 text-left cursor-pointer"
                          >
                            <p className="font-mono text-white truncate">{tbl.name}</p>
                            <p className="text-[10.5px] text-[#6E7484] tabular-nums">
                              {tbl.type} · {tbl.columnCount} col.
                            </p>
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Estrutura da tabela selecionada */}
              <div className="md:col-span-7 space-y-3">
                {selectedTable && (
                  <div className="rounded-lg border border-white/[0.08] bg-[#0A0B10] overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-white/[0.08] flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-white">
                        {selectedTable.name}
                      </span>
                      <span className="text-[11px] text-[#6E7484]">
                        {selectedTable.columns.length} colunas
                      </span>
                    </div>
                    <div className="max-h-[260px] overflow-y-auto">
                      <table className="w-full text-xs text-left">
                        <thead>
                          <tr className="border-b border-white/[0.06] text-[#A0A5B0]">
                            <th className="px-3 py-2 font-medium">Coluna</th>
                            <th className="px-3 py-2 font-medium">Tipo</th>
                            <th className="px-3 py-2 font-medium">Chave</th>
                            <th className="px-3 py-2 font-medium">Nulo</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05]">
                          {selectedTable.columns.map((c) => (
                            <tr key={c.name}>
                              <td className="px-3 py-2 font-mono text-white">{c.name}</td>
                              <td className="px-3 py-2 font-mono text-[#A0A5B0]">{c.type}</td>
                              <td className="px-3 py-2 text-[11px]">
                                {c.primaryKey ? (
                                  <span className="inline-flex items-center gap-1 text-[#00E5FF]">
                                    <KeyRound className="w-3 h-3" /> PK
                                  </span>
                                ) : c.foreignKey ? (
                                  <span className="inline-flex items-center gap-1 text-[#7C5CFF]">
                                    <Link2 className="w-3 h-3" /> FK
                                  </span>
                                ) : (
                                  <span className="text-[#6E7484]">—</span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-[#6E7484]">
                                {c.nullable ? 'Sim' : 'Não'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Relacionamentos identificados */}
                <div className="rounded-lg border border-white/[0.08] bg-[#0A0B10] p-3.5">
                  <p className="text-xs font-semibold text-white mb-2 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#7C5CFF]" />
                    Relacionamentos (Foreign Keys) ({schemaData.relationships.length})
                  </p>
                  {schemaData.relationships.length === 0 ? (
                    <p className="text-xs text-[#6E7484]">
                      Nenhuma chave estrangeira detectada neste schema.
                    </p>
                  ) : (
                    <ul className="space-y-1.5 text-xs font-mono text-[#D7DBE3] max-h-[120px] overflow-y-auto">
                      {schemaData.relationships.map((rel) => (
                        <li key={rel.name} className="truncate">
                          <span className="text-white">{rel.fromTable}</span>
                          <span className="text-[#00E5FF]">({rel.fromColumns.join(', ')})</span>
                          <span className="mx-1.5 text-[#6E7484]">→</span>
                          <span className="text-white">{rel.toTable}</span>
                          <span className="text-[#7C5CFF]">({rel.toColumns.join(', ')})</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Modal: Permissões da conexão */}
      <Modal
        open={Boolean(permConn)}
        onClose={() => !savingPerm && setPermConn(null)}
        title={`Permissões — ${permConn?.name ?? ''}`}
        description="Defina o nível de acesso, limite de linhas, timeout e permissão para a IA nesta conexão."
        size="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setPermConn(null)}>
              Cancelar
            </Button>
            <Button size="sm" loading={savingPerm} onClick={handleSavePermissions}>
              Salvar permissões
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs text-[#A0A5B0] mb-1">Perfil de usuário</label>
            <select
              value={permRole}
              onChange={(e) => setPermRole(e.target.value as DbPermissionRole)}
              className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
            >
              <option value="viewer">Visualizador (máx. 100 linhas)</option>
              <option value="analyst">Analista (máx. 500 linhas)</option>
              <option value="admin">Administrador (máx. 500 linhas)</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Máx. linhas por consulta</label>
              <input
                type="number"
                min={1}
                max={permRole === 'viewer' ? 100 : 500}
                value={permMaxRows}
                onChange={(e) => setPermMaxRows(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm font-mono text-white tabular-nums focus:outline-none focus:border-[#00E5FF]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Timeout (segundos)</label>
              <input
                type="number"
                min={2}
                max={15}
                value={permTimeout}
                onChange={(e) => setPermTimeout(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm font-mono text-white tabular-nums focus:outline-none focus:border-[#00E5FF]"
              />
            </div>
          </div>
          <div className="space-y-2.5 text-xs text-[#D7DBE3]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={permOnlySelect}
                onChange={(e) => setPermOnlySelect(e.target.checked)}
                className="accent-[#00E5FF]"
              />
              <span>Permitir somente SELECT (bloqueia alterações e exclusões)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={permAllowAi}
                onChange={(e) => setPermAllowAi(e.target.checked)}
                className="accent-[#00E5FF]"
              />
              <span>Autorizar geração de SQL com IA (apenas tabelas liberadas)</span>
            </label>
          </div>
        </div>
      </Modal>

      {/* Modal: Inspeção de base CSV/Excel */}
      <Modal
        open={Boolean(previewDataset)}
        onClose={() => setPreviewDataset(null)}
        title={previewDataset?.name ?? ''}
        description={previewDataset?.description}
        size="xl"
        footer={
          previewDataset && (
            <>
              <Button variant="ghost" size="sm" onClick={() => handleExport(previewDataset)}>
                Exportar CSV
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  openQueryOnDataset(previewDataset);
                  setPreviewDataset(null);
                }}
              >
                Abrir no editor SQL
              </Button>
            </>
          )
        }
      >
        {previewDataset && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#0A0B10] border border-white/[0.06]">
                <p className="text-[#6E7484]">Registros</p>
                <p className="mt-1 font-mono text-white tabular-nums text-sm">
                  {formatNumber(previewDataset.rowCount)}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#0A0B10] border border-white/[0.06]">
                <p className="text-[#6E7484]">Colunas</p>
                <p className="mt-1 font-mono text-white tabular-nums text-sm">
                  {previewDataset.columnCount}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#0A0B10] border border-white/[0.06]">
                <p className="text-[#6E7484]">Tamanho</p>
                <p className="mt-1 text-white text-sm">{previewDataset.sizeLabel}</p>
              </div>
              <div className="p-3 rounded-lg bg-[#0A0B10] border border-white/[0.06]">
                <p className="text-[#6E7484]">Schema</p>
                <p className="mt-1 font-mono text-white text-xs truncate">
                  {previewDataset.schemaName}
                </p>
              </div>
            </div>
            <div className="rounded-lg border border-white/[0.08] overflow-x-auto bg-[#0A0B10]">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#A0A5B0]">
                    {previewDataset.columns.map((c) => (
                      <th key={c.name} className="px-3 py-2 font-medium whitespace-nowrap">
                        {c.name}{' '}
                        <span className="text-[#6E7484] font-normal">({c.type})</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {previewDataset.rows.slice(0, 8).map((row, idx) => (
                    <tr key={idx}>
                      {previewDataset.columns.map((c) => (
                        <td
                          key={c.name}
                          className="px-3 py-2 text-[#D7DBE3] tabular-nums whitespace-nowrap"
                        >
                          {row[c.name] === null ? '—' : String(row[c.name])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Remover conexão */}
      <Modal
        open={Boolean(deleteConnTarget)}
        onClose={() => setDeleteConnTarget(null)}
        title="Remover conexão"
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDeleteConnTarget(null)}>
              Cancelar
            </Button>
            <Button variant="danger" size="sm" onClick={handleConfirmDeleteConn}>
              Remover
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#C7CBD4] leading-relaxed">
          Deseja remover a conexão <strong className="text-white">{deleteConnTarget?.name}</strong> e apagar suas credenciais criptografadas da sessão?
        </p>
      </Modal>

      {/* Modal: Remover base local */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Remover base de dados"
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                if (deleteTarget) {
                  removeDataset(deleteTarget.id);
                  pushToast({
                    type: 'info',
                    title: 'Base removida',
                    message: deleteTarget.name,
                  });
                }
                setDeleteTarget(null);
              }}
            >
              Confirmar remoção
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#C7CBD4] leading-relaxed">
          Deseja remover <strong className="text-white">{deleteTarget?.name}</strong> do catálogo?
        </p>
      </Modal>

      {/* Mantém referência visual limpa para ícones usados em futuras extensões */}
      <span className="hidden" aria-hidden="true">
        <XCircle />
      </span>
    </div>
  );
};
