import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  KeyRound,
  Link2,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import {
  deleteSqlHistoryItem,
  executeSqlQuery,
  explainSqlWithAiApi,
  fetchSqlHistory,
  generateSqlWithAiApi,
  inspectDbSchema,
  listDbConnections,
  validateSqlQuery,
} from '../../services/databaseApi';
import {
  DatabaseSchemaInfo,
  ExplainedSqlResult,
  PublicDbConnection,
  SqlHistoryRecord,
  SqlValidationResult,
} from '../../types/platform';
import { formatFriendlySqlError } from '../../utils/sqlErrorFormatter';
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
  GradientButton,
  Panel,
  SectionHeader,
} from '../ui/Primitives';
import { SQLCodeEditor } from '../ui/SQLCodeEditor';

const PARAM_EXTRACT_RE = /(?<![:'"\\]):([a-zA-Z_][a-zA-Z0-9_]*)/g;

function extractSqlParams(sql: string): string[] {
  const withoutComments = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/::[a-zA-Z_][a-zA-Z0-9_]*/g, ' ');
  const seen = new Set<string>();
  const out: string[] = [];
  let match: RegExpExecArray | null;
  PARAM_EXTRACT_RE.lastIndex = 0;
  while ((match = PARAM_EXTRACT_RE.exec(withoutComments)) !== null) {
    if (!seen.has(match[1])) {
      seen.add(match[1]);
      out.push(match[1]);
    }
  }
  return out;
}

export const SqlView: React.FC = () => {
  const {
    backendDatasets,
    activeSqlSource,
    setActiveSqlSource,
    setActiveRoute,
    logActivity,
    pushToast,
    setSystemStatus,
  } = usePlatform();

  const [connections, setConnections] = useState<PublicDbConnection[]>([]);
  const [sourceKey, setSourceKey] = useState<string>('');
  const [schemaInfo, setSchemaInfo] = useState<DatabaseSchemaInfo | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [expandedTable, setExpandedTable] = useState<string>('');

  const [query, setQuery] = useState<string>('');
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [maxRows, setMaxRows] = useState<number>(100);

  const [aiPrompt, setAiPrompt] = useState<string>('');
  const [generatingSql, setGeneratingSql] = useState(false);
  const [validating, setValidating] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [running, setRunning] = useState(false);

  const [validation, setValidation] = useState<SqlValidationResult | null>(null);
  const [result, setResult] = useState<SqlHistoryRecord | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [aiExplanation, setAiExplanation] = useState<ExplainedSqlResult | null>(null);
  const [resultFilter, setResultFilter] = useState('');

  const [history, setHistory] = useState<SqlHistoryRecord[]>([]);
  const [sqlTab, setSqlTab] = useState<'editor' | 'results' | 'explain'>('editor');

  const parsedSource = useMemo<{ sourceType: 'external' | 'dataset'; sourceId: string }>(() => {
    if (sourceKey.startsWith('ext:')) {
      return { sourceType: 'external', sourceId: sourceKey.slice(4) };
    }
    if (sourceKey.startsWith('ds:')) {
      return { sourceType: 'dataset', sourceId: sourceKey.slice(3) };
    }
    return { sourceType: 'dataset', sourceId: '' };
  }, [sourceKey]);

  const activeConn = useMemo(
    () =>
      parsedSource.sourceType === 'external'
        ? connections.find((c) => c.id === parsedSource.sourceId)
        : undefined,
    [connections, parsedSource]
  );

  const detectedParams = useMemo(() => extractSqlParams(query), [query]);

  const filteredRows = useMemo(() => {
    if (!result) return [];
    const term = resultFilter.trim().toLowerCase();
    if (!term) return result.rows;
    return result.rows.filter((r) =>
      r.some((cell) => String(cell ?? '').toLowerCase().includes(term))
    );
  }, [result, resultFilter]);

  const loadBootstrap = useCallback(async () => {
    try {
      const [conns, hist] = await Promise.all([listDbConnections(), fetchSqlHistory()]);
      setConnections(conns);
      setHistory(hist);
      if (activeSqlSource) {
        const key =
          activeSqlSource.sourceType === 'external'
            ? `ext:${activeSqlSource.sourceId}`
            : `ds:${activeSqlSource.sourceId}`;
        setSourceKey(key);
        if (activeSqlSource.initialQuery) {
          setQuery(activeSqlSource.initialQuery);
        }
        setActiveSqlSource(null);
      } else if (conns.length > 0) {
        setSourceKey((prev) => prev || `ext:${conns[0].id}`);
      } else if (backendDatasets.length > 0) {
        setSourceKey((prev) => prev || `ds:${backendDatasets[0].id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao inicializar módulo SQL.');
    }
  }, [activeSqlSource, backendDatasets, setActiveSqlSource]);

  useEffect(() => {
    loadBootstrap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!sourceKey && backendDatasets.length > 0 && connections.length === 0) {
      setSourceKey(`ds:${backendDatasets[0].id}`);
    }
  }, [sourceKey, backendDatasets, connections.length]);

  const loadSchema = useCallback(async (signal?: AbortSignal) => {
    if (!sourceKey && backendDatasets.length === 0) {
      setSchemaInfo(null);
      return;
    }
    setSchemaLoading(true);
    setSchemaError(null);
    try {
      const res = await inspectDbSchema({
        sourceType: parsedSource.sourceType,
        sourceId: parsedSource.sourceId || undefined,
        onlyAuthorized: true,
        signal,
      });
      if (signal?.aborted) return;
      setSchemaInfo(res.schemaInfo);
      const firstTable = res.schemaInfo.tables[0];
      if (firstTable) {
        setExpandedTable(firstTable.name);
        setQuery((prev) => {
          if (prev.trim()) return prev;
          const cols = firstTable.columns
            .slice(0, 6)
            .map((c) => (/\s/.test(c.name) ? `"${c.name}"` : c.name))
            .join(', ');
          const tblRef = /\s/.test(firstTable.name) ? `"${firstTable.name}"` : firstTable.name;
          return `SELECT ${cols || '*'}\nFROM ${tblRef}\nLIMIT 25;`;
        });
      }
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) return;
      setSchemaError(
        err instanceof Error ? err.message : 'Erro ao inspecionar schema da fonte selecionada.'
      );
      setSchemaInfo(null);
    } finally {
      if (!signal?.aborted) setSchemaLoading(false);
    }
  }, [sourceKey, parsedSource, backendDatasets.length]);

  useEffect(() => {
    if (!sourceKey) return;
    const controller = new AbortController();
    void loadSchema(controller.signal);
    return () => {
      controller.abort();
    };
  }, [sourceKey, loadSchema]);

  const handleGenerateWithAi = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = aiPrompt.trim();
    if (!q) {
      setError('Descreva em português a consulta que você quer gerar.');
      return;
    }
    setGeneratingSql(true);
    setError(null);
    setSystemStatus('processing');
    try {
      const gen = await generateSqlWithAiApi({
        question: q,
        sourceType: parsedSource.sourceType,
        sourceId: parsedSource.sourceId || undefined,
      });
      if (gen.sql) {
        setQuery(gen.sql);
      }
      if (gen.paramsSuggested.length > 0) {
        setParamValues((prev) => {
          const next = { ...prev };
          for (const p of gen.paramsSuggested) {
            if (!next[p.name]) next[p.name] = p.example || '';
          }
          return next;
        });
      }
      setAiExplanation({
        summary: gen.warning ? `${gen.warning} ${gen.explanation}` : gen.explanation,
        steps: gen.paramsSuggested.map(
          (p) => `Parâmetro :${p.name} — ${p.description} (ex.: ${p.example})`
        ),
        tablesAndRelations: gen.tablesUsed,
        performanceTips: [],
        securityNotes: ['Consulta gerada usando apenas tabelas e colunas autorizadas.'],
      });
      pushToast({
        type: 'success',
        title: 'SQL gerado com IA',
        message: gen.tablesUsed.length
          ? `Tabelas usadas: ${gen.tablesUsed.join(', ')}`
          : 'Revise a consulta antes de executar.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar SQL com IA.');
    } finally {
      setGeneratingSql(false);
      setSystemStatus('online');
    }
  };

  const handleValidate = async () => {
    setValidating(true);
    setError(null);
    try {
      const res = await validateSqlQuery({
        sql: query,
        sourceType: parsedSource.sourceType,
        sourceId: parsedSource.sourceId || undefined,
      });
      setValidation(res);
      if (res.valid) {
        pushToast({
          type: 'success',
          title: 'Consulta válida',
          message: `${res.tables.length} tabela(s) · ${res.params.length} parâmetro(s) detectado(s).`,
        });
      } else {
        setError(res.errors.join(' '));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao validar SQL.');
    } finally {
      setValidating(false);
    }
  };

  const handleExplain = async () => {
    if (!query.trim()) {
      setError('Digite uma consulta SQL antes de pedir explicação.');
      return;
    }
    setExplaining(true);
    setError(null);
    setSystemStatus('processing');
    try {
      const res = await explainSqlWithAiApi({
        sql: query,
        sourceType: parsedSource.sourceType,
        sourceId: parsedSource.sourceId || undefined,
      });
      setAiExplanation(res.explanation);
      if (res.validation) setValidation(res.validation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao explicar consulta.');
    } finally {
      setExplaining(false);
      setSystemStatus('online');
    }
  };

  const handleExecute = async () => {
    if (!query.trim()) {
      setError('Digite uma consulta SQL para executar.');
      return;
    }
    setRunning(true);
    setError(null);
    setWarnings([]);
    setResultFilter('');
    setSystemStatus('processing');
    try {
      const activeParams: Record<string, string> = {};
      for (const p of detectedParams) {
        if (paramValues[p] !== undefined && paramValues[p] !== '') {
          activeParams[p] = paramValues[p];
        }
      }

      const res = await executeSqlQuery({
        sql: query,
        sourceType: parsedSource.sourceType,
        sourceId: parsedSource.sourceId || undefined,
        params: activeParams,
        maxRows,
      });
      setResult(res.result);
      setWarnings(res.warnings);
      setValidation({
        valid: true,
        errors: [],
        warnings: res.warnings,
        params: detectedParams,
        tables: [],
      });
      setHistory((prev) => [res.result, ...prev.filter((h) => h.id !== res.result.id)]);
      logActivity({
        type: 'sql',
        title: `SQL executado (${res.result.sourceName})`,
        description: `${res.result.rowCount} linhas em ${res.result.executionMs} ms`,
        route: 'sql',
      });
      pushToast({
        type: 'success',
        title: 'Consulta executada',
        message: `${res.result.rowCount} registro(s) em ${res.result.executionMs} ms`,
      });
    } catch (err) {
      const typed = err as Error & {
        validation?: SqlValidationResult;
        result?: SqlHistoryRecord;
      };
      setError(
        formatFriendlySqlError(typed.message || 'Erro ao executar consulta SQL.')
      );
      if (typed.validation) setValidation(typed.validation);
      if (typed.result) {
        setHistory((prev) => [typed.result!, ...prev.filter((h) => h.id !== typed.result!.id)]);
      }
    } finally {
      setRunning(false);
      setSystemStatus('online');
    }
  };

  const handleDeleteHistory = async (id: string) => {
    try {
      await deleteSqlHistoryItem(id);
      setHistory((prev) => prev.filter((h) => h.id !== id));
    } catch {
      // ignore
    }
  };

  const handleExportCsv = () => {
    if (!result || result.columns.length === 0) return;
    const csv = rowsToCsv(result.columns, result.rows);
    downloadTextFile('consulta_sql.csv', csv, 'text/csv;charset=utf-8');
  };

  const hasAnySource = connections.length > 0 || backendDatasets.length > 0;

  return (
    <div className="space-y-5">
      <SectionHeader
        title="SQL Studio"
        icon={<TerminalSquare className="w-6 h-6" />}
        accent="cyan"
        description="Editor SQL real com SQLAlchemy, PostgreSQL, Supabase e bases da sessão. Validação somente SELECT, parâmetros nomeados (:param), limite de linhas e explicação com IA."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setActiveRoute('database')}>
              <Database className="w-3.5 h-3.5 text-brand-cyan" />
              <span>Conexões</span>
            </Button>
            <GradientButton size="sm" loading={running} onClick={handleExecute} disabled={!hasAnySource}>
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Executar SQL</span>
            </GradientButton>
          </div>
        }
      />

      {!hasAnySource ? (
        <EmptyState
          icon={<Database className="w-5 h-5" />}
          title="Conecte um banco ou importe uma base real"
          description="Conecte um banco PostgreSQL/Supabase ou importe um arquivo CSV/XLSX/XLS para executar consultas SQL reais com SQLAlchemy e IA."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <Button size="sm" onClick={() => setActiveRoute('database')}>
                Conectar PostgreSQL / Supabase
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setActiveRoute('import')}>
                <Upload className="w-3.5 h-3.5" />
                <span>Importar CSV / Excel</span>
              </Button>
            </div>
          }
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Coluna esquerda: Fonte, Schema Autorizado, Relacionamentos & Histórico */}
          <div className="xl:col-span-3 space-y-4">
            <Panel className="p-4 space-y-4">
              <div>
                <label htmlFor="sql-source" className="block text-xs font-medium text-ink-muted mb-1.5">
                  Fonte de dados ativa
                </label>
                <select
                  id="sql-source"
                  value={sourceKey}
                  onChange={(e) => setSourceKey(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue"
                >
                  {connections.length > 0 && (
                    <optgroup label="PostgreSQL / Supabase">
                      {connections.map((c) => (
                        <option key={c.id} value={`ext:${c.id}`}>
                          {c.name} ({c.engine})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {backendDatasets.length > 0 && (
                    <optgroup label="Bases da sessão (SQLAlchemy)">
                      {backendDatasets.map((d) => (
                        <option key={d.id} value={`ds:${d.id}`}>
                          {d.name} ({formatNumber(d.profile.rowCount)})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>

              {schemaError && <ErrorBanner message={schemaError} />}

              <div>
                <p className="text-xs font-semibold text-ink mb-2">
                  Tabelas autorizadas ({schemaInfo?.tables.length ?? 0})
                </p>
                {schemaLoading ? (
                  <p className="text-xs text-ink-subtle">Carregando schema…</p>
                ) : !schemaInfo || schemaInfo.tables.length === 0 ? (
                  <p className="text-xs text-ink-subtle">Nenhuma tabela autorizada disponível.</p>
                ) : (
                  <div className="space-y-1.5 max-h-[280px] overflow-y-auto pr-1">
                    {schemaInfo.tables.map((tbl) => {
                      const open = expandedTable === tbl.name;
                      return (
                        <div
                          key={tbl.name}
                          className="rounded-lg border border-line bg-surface-inset overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => setExpandedTable(open ? '' : tbl.name)}
                            aria-expanded={open}
                            className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-xs hover:bg-fill-subtle cursor-pointer"
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              {open ? (
                                <ChevronDown className="w-3.5 h-3.5 text-brand-blue shrink-0" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-ink-subtle shrink-0" />
                              )}
                              <span className="font-mono text-ink truncate">{tbl.name}</span>
                            </span>
                            <span className="text-[10.5px] text-ink-subtle tabular-nums shrink-0">
                              {tbl.columnCount}
                            </span>
                          </button>
                          {open && (
                            <div className="border-t border-line px-2.5 py-1.5 space-y-1">
                              {tbl.columns.map((c) => (
                                <button
                                  key={c.name}
                                  type="button"
                                  onClick={() =>
                                    setQuery(
                                      (prev) =>
                                        `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${/\s/.test(c.name) ? `"${c.name}"` : c.name}`
                                    )
                                  }
                                  className="w-full flex items-center justify-between gap-2 py-0.5 text-[11px] hover:text-brand-blue text-left cursor-pointer"
                                  title="Inserir coluna no editor"
                                >
                                  <span className="flex items-center gap-1 font-mono text-ink truncate">
                                    {c.primaryKey && <KeyRound className="w-3 h-3 text-brand-blue shrink-0" />}
                                    {c.foreignKey && <Link2 className="w-3 h-3 text-brand-purple shrink-0" />}
                                    <span className="truncate">{c.name}</span>
                                  </span>
                                  <span className="text-[10px] text-ink-subtle shrink-0">
                                    {c.type.split('(')[0]}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {schemaInfo && schemaInfo.relationships.length > 0 && (
                <div className="pt-3 border-t border-line">
                  <p className="text-xs font-semibold text-ink mb-2 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-brand-purple" />
                    Relacionamentos ({schemaInfo.relationships.length})
                  </p>
                  <ul className="space-y-1.5 text-[11px] font-mono text-ink-muted max-h-[120px] overflow-y-auto">
                    {schemaInfo.relationships.map((r) => (
                      <li key={r.name} className="truncate">
                        {r.fromTable}.{r.fromColumns[0]} → {r.toTable}.{r.toColumns[0]}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Panel>

            {/* Histórico salvo no servidor */}
            <Panel className="overflow-hidden">
              <div className="px-4 py-3 border-b border-line flex items-center justify-between">
                <p className="text-xs font-semibold text-ink">Histórico</p>
                <span className="text-[11px] text-ink-subtle tabular-nums">{history.length}</span>
              </div>
              <div className="max-h-[260px] overflow-y-auto divide-y divide-line">
                {history.length === 0 ? (
                  <p className="p-4 text-xs text-ink-subtle">
                    As consultas executadas serão salvas aqui automaticamente.
                  </p>
                ) : (
                  history.map((item) => (
                    <div
                      key={item.id}
                      className="group px-3.5 py-2.5 flex items-start justify-between gap-2 hover:bg-fill-subtle"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setQuery(item.query);
                          setResult(item);
                          setError(
                            item.status === 'error' && item.errorMessage
                              ? formatFriendlySqlError(item.errorMessage)
                              : null
                          );
                        }}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <p className="text-xs font-mono text-ink truncate">{item.title}</p>
                        <p className="mt-0.5 text-[10.5px] text-ink-subtle tabular-nums">
                          <span className={item.status === 'success' ? 'text-status-success' : 'text-status-danger'}>
                            {item.status === 'success' ? `${item.rowCount} reg.` : 'Erro'}
                          </span>
                          {' · '}
                          {item.executionMs} ms · {formatRelativeTime(item.executedAt)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteHistory(item.id)}
                        aria-label="Excluir consulta"
                        className="opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 p-1 text-ink-subtle hover:text-status-danger cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </Panel>
          </div>

          {/* Coluna direita: IDE SQL Studio (Editor / Resultados / Explicação da IA) */}
          <div className="xl:col-span-9 space-y-4 min-w-0">
            {/* Abas underline IDE */}
            <div
              role="tablist"
              aria-label="Áreas do SQL Studio"
              className="flex items-center gap-6 border-b border-line overflow-x-auto"
            >
              {(
                [
                  { id: 'editor', label: 'Editor' },
                  {
                    id: 'results',
                    label:
                      result && result.status === 'success'
                        ? `Resultados (${formatNumber(result.rowCount)})`
                        : 'Resultados',
                  },
                  { id: 'explain', label: 'Explicação da IA' },
                ] as const
              ).map((tab) => {
                const active = sqlTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSqlTab(tab.id)}
                    className={`relative pb-2.5 text-sm font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      active ? 'text-brand-cyan font-semibold' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {tab.label}
                    {active && (
                      <span
                        className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-gradient-to-r from-brand-cyan via-brand-blue to-brand-purple"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {sqlTab === 'editor' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                {/* Editor SQL principal */}
                <Panel className="lg:col-span-8 overflow-hidden flex flex-col">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-line bg-surface-inset">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-muted">
                      <span className="font-semibold text-ink">
                        {schemaInfo?.dialect === 'postgresql' ? 'PostgreSQL' : 'SQLAlchemy / SQLite'}
                      </span>
                      <span className="inline-flex items-center gap-1 text-status-success">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {activeConn && !activeConn.permissions.allowOnlySelect
                          ? 'Personalizado'
                          : 'Somente SELECT'}
                      </span>
                      <span className="tabular-nums">
                        Timeout: {activeConn?.permissions.timeoutSec ?? 8}s
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="text-[11px] text-ink-subtle flex items-center gap-1.5">
                        Limite:
                        <select
                          value={maxRows}
                          onChange={(e) => setMaxRows(Number(e.target.value))}
                          className="h-7 px-1.5 rounded bg-surface-inset border border-line text-xs text-ink tabular-nums"
                        >
                          {[25, 50, 100, 200, 500].map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Button variant="ghost" size="sm" onClick={handleValidate} loading={validating}>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Validar</span>
                      </Button>
                    </div>
                  </div>

                  <div className="flex-1">
                    <SQLCodeEditor
                      value={query}
                      onChange={(val) => {
                        setQuery(val);
                        setValidation(null);
                      }}
                      onExecute={() => void handleExecute()}
                      tables={schemaInfo?.tables.map((t) => t.name) ?? []}
                      columns={schemaInfo?.tables.flatMap((t) => t.columns.map((c) => c.name)) ?? []}
                      placeholder="SELECT coluna1, COUNT(*) AS total FROM tabela WHERE status = :status GROUP BY coluna1 LIMIT 25;"
                    />
                  </div>

                  <div className="px-4 py-3 border-t border-line bg-surface-elevated/40 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <GradientButton size="sm" loading={running} onClick={handleExecute} disabled={!hasAnySource}>
                        <Play className="w-3 h-3 fill-current" />
                        <span>Executar SQL</span>
                      </GradientButton>
                      <Button variant="secondary" size="sm" onClick={() => setQuery('')}>
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Limpar</span>
                      </Button>
                    </div>
                    <span className="text-[11px] text-ink-subtle hidden sm:inline">
                      Ctrl/Cmd + Enter para executar
                    </span>
                  </div>

                  {/* Parâmetros nomeados detectados automaticamente */}
                  {detectedParams.length > 0 && (
                    <div className="px-4 py-3 border-t border-line bg-surface-inset space-y-2">
                      <p className="text-[11px] font-medium text-brand-blue">
                        Parâmetros nomeados detectados (bind seguro anti-SQL Injection)
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {detectedParams.map((p) => (
                          <div key={p}>
                            <label
                              htmlFor={`sql-param-${p}`}
                              className="block text-[11px] font-mono text-ink-muted mb-1"
                            >
                              :{p}
                            </label>
                            <input
                              id={`sql-param-${p}`}
                              value={paramValues[p] ?? ''}
                              onChange={(e) =>
                                setParamValues((prev) => ({ ...prev, [p]: e.target.value }))
                              }
                              placeholder={`Valor para :${p}`}
                              className="w-full h-8 px-2.5 rounded-md bg-surface-inset border border-line text-xs font-mono text-ink focus:outline-none focus:border-brand-blue"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </Panel>

                {/* Card violeta luminoso: Assistente da IA */}
                <div className="lg:col-span-4 ide-glow-assistant rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-brand-purple/20 border border-brand-purple/45 flex items-center justify-center text-brand-purple shrink-0">
                        <Sparkles className="w-4.5 h-4.5" />
                      </div>
                      <h3 className="text-sm font-bold text-ink">Assistente da IA</h3>
                    </div>

                    <p className="text-xs text-ink-muted leading-relaxed">
                      {aiExplanation?.summary ||
                        'Descreva o que deseja consultar em português. A IA gera SQL seguro apenas com tabelas autorizadas ou explica a consulta atual.'}
                    </p>

                    <form onSubmit={handleGenerateWithAi} className="space-y-2.5 pt-1">
                      <textarea
                        rows={3}
                        aria-label="Descreva a consulta SQL que a IA deve gerar"
                        value={aiPrompt}
                        onChange={(e) => setAiPrompt(e.target.value)}
                        placeholder="Ex.: Liste os 10 produtos com maior faturamento usando :ano"
                        className="w-full p-2.5 rounded-xl bg-surface-inset/90 border border-brand-purple/30 text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-purple resize-none"
                      />
                      <GradientButton
                        type="submit"
                        size="sm"
                        loading={generatingSql}
                        className="w-full"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Gerar SQL com IA</span>
                      </GradientButton>
                    </form>
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      await handleExplain();
                      setSqlTab('explain');
                    }}
                    disabled={explaining || !query.trim()}
                    className="w-full py-2 px-3 rounded-xl bg-fill-subtle hover:bg-fill-hover border border-line text-xs font-medium text-ink transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {explaining ? 'Analisando consulta…' : 'Explicar consulta atual'}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <ErrorBanner message={error} onDismiss={() => setError(null)} onRetry={handleExecute} />
            )}

            {validation && warnings.length === 0 && validation.warnings.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-xs text-status-warning">
                <AlertTriangle className="w-4 h-4 text-status-warning shrink-0 mt-0.5" />
                <span>{validation.warnings.join(' ')}</span>
              </div>
            )}

            {warnings.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-xs text-status-warning">
                <AlertTriangle className="w-4 h-4 text-status-warning shrink-0 mt-0.5" />
                <span>{warnings.join(' ')}</span>
              </div>
            )}

            {/* Resultados (visível na aba Editor após executar e em tela cheia na aba Resultados) */}
            {(sqlTab === 'results' || (sqlTab === 'editor' && result && result.status === 'success')) &&
              (result && result.status === 'success' ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                  <Panel className="lg:col-span-9 overflow-hidden">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 py-3 border-b border-line bg-surface-elevated/40">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted tabular-nums">
                        <span className="font-semibold text-ink">Resultados</span>
                        <span>
                          {formatNumber(result.rowCount)} registro{result.rowCount === 1 ? '' : 's'}
                        </span>
                        <span className="uppercase text-brand-cyan font-medium">{result.dialect}</span>
                        {result.truncated && (
                          <span className="text-status-warning">Limitado ao máximo</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          value={resultFilter}
                          onChange={(e) => setResultFilter(e.target.value)}
                          aria-label="Filtrar linhas do resultado"
                          placeholder="Filtrar resultado…"
                          className="h-8 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-cyan w-40"
                        />
                        <Button variant="ghost" size="sm" onClick={handleExportCsv}>
                          <Download className="w-3.5 h-3.5" />
                          <span>CSV</span>
                        </Button>
                      </div>
                    </div>
                    {result.columns.length === 0 ? (
                      <p className="p-4 text-xs text-ink-muted">
                        Consulta executada sem colunas retornadas.
                      </p>
                    ) : (
                      <div className="overflow-x-auto max-h-[380px]">
                        <table className="w-full text-xs text-left">
                          <thead className="sticky top-0 bg-surface-inset">
                            <tr className="border-b border-line text-ink-muted">
                              {result.columns.map((col) => (
                                <th key={col} className="px-4 py-2.5 font-mono font-medium whitespace-nowrap">
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line">
                            {filteredRows.map((row, idx) => (
                              <tr key={idx} className="hover:bg-fill-subtle transition-colors">
                                {row.map((val, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="px-4 py-2 text-ink font-mono tabular-nums whitespace-nowrap"
                                  >
                                    {val === null ? (
                                      <span className="text-ink-subtle">NULL</span>
                                    ) : (
                                      String(val)
                                    )}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Panel>

                  {/* Card verde luminoso de sucesso fiel ao mockup */}
                  <div className="lg:col-span-3 success-glow-card rounded-2xl p-5 flex flex-col items-center justify-center text-center gap-2.5">
                    <div className="w-11 h-11 rounded-full bg-emerald-500/20 border border-status-success/50 flex items-center justify-center text-status-success shadow-[0_0_20px_-4px_rgba(32,214,160,0.45)]">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-bold text-ink leading-snug">
                      Consulta executada com sucesso!
                    </p>
                    <p className="text-xs font-mono text-status-success tabular-nums">
                      Tempo: {(result.executionMs / 1000).toFixed(2)}s
                    </p>
                    <p className="text-[11px] text-ink-muted tabular-nums">
                      {formatNumber(result.rowCount)} linha{result.rowCount === 1 ? '' : 's'} retornada{result.rowCount === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
              ) : (
                sqlTab === 'results' && (
                  <Panel className="p-8 text-center text-xs text-ink-muted">
                    Nenhuma consulta executada ainda. Execute uma consulta no editor para visualizar os resultados aqui.
                  </Panel>
                )
              ))}

            {/* Explicação da IA */}
            {(sqlTab === 'explain' || (sqlTab === 'editor' && aiExplanation)) &&
              (aiExplanation ? (
                <div className="ide-glow-assistant rounded-2xl p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-brand-purple" />
                      Explicação da IA
                    </h3>
                    {sqlTab === 'editor' && (
                      <button
                        type="button"
                        onClick={() => setAiExplanation(null)}
                        className="text-xs text-ink-subtle hover:text-ink cursor-pointer"
                      >
                        Ocultar
                      </button>
                    )}
                  </div>
                  <p className="text-sm text-ink leading-relaxed">{aiExplanation.summary}</p>
                  {aiExplanation.steps.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-ink mb-1.5">Passo a passo</p>
                      <ul className="space-y-1 text-xs text-ink-muted">
                        {aiExplanation.steps.map((s, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="text-brand-cyan tabular-nums font-semibold">{i + 1}.</span>
                            <span>{s}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    {aiExplanation.performanceTips.length > 0 && (
                      <div className="p-3 rounded-xl bg-surface-inset/90 border border-line">
                        <p className="text-xs font-medium text-ink mb-1">Performance</p>
                        <ul className="space-y-1 text-xs text-ink-muted">
                          {aiExplanation.performanceTips.map((t, i) => (
                            <li key={i}>• {t}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {aiExplanation.securityNotes.length > 0 && (
                      <div className="p-3 rounded-xl bg-surface-inset/90 border border-line">
                        <p className="text-xs font-medium text-status-success mb-1">Segurança</p>
                        <ul className="space-y-1 text-xs text-ink-muted">
                          {aiExplanation.securityNotes.map((t, i) => (
                            <li key={i}>• {t}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                sqlTab === 'explain' && (
                  <Panel className="p-8 text-center space-y-3">
                    <p className="text-xs text-ink-muted">
                      Peça para a IA explicar a consulta atual em português.
                    </p>
                    <GradientButton size="sm" onClick={() => void handleExplain()} loading={explaining} disabled={!query.trim()}>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Explicar SQL com IA</span>
                    </GradientButton>
                  </Panel>
                )
              ))}
          </div>
        </div>
      )}
    </div>
  );
};
