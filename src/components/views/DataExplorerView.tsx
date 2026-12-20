import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import {
  applyDatasetTransform,
  previewDatasetTransform,
  resetDatasetOriginal,
  switchDatasetSheet,
} from '../../services/datasetApi';
import {
  CastTargetType,
  CleaningPlan,
  MissingAction,
  TransformPreviewResult,
} from '../../types/platform';
import { formatDateTime, formatNumber } from '../../utils/formatters';
import {
  Button,
  CodeBlock,
  EmptyState,
  ErrorBanner,
  Modal,
  Panel,
  SectionHeader,
  StatCard,
} from '../ui/Primitives';

type ExplorerTab = 'overview' | 'stats' | 'preview' | 'clean' | 'gemini';

const MISSING_OPTIONS: { value: MissingAction; label: string }[] = [
  { value: 'keep', label: 'Manter como nulo' },
  { value: 'drop_rows', label: 'Remover linhas com nulo' },
  { value: 'mean', label: 'Preencher com média (numérico)' },
  { value: 'median', label: 'Preencher com mediana (numérico)' },
  { value: 'mode', label: 'Preencher com moda (mais frequente)' },
  { value: 'zero', label: 'Preencher com 0' },
  { value: 'empty', label: "Preencher com 'Não informado'" },
  { value: 'constant', label: 'Valor personalizado...' },
];

const CAST_OPTIONS: { value: CastTargetType; label: string }[] = [
  { value: '', label: 'Manter tipo atual' },
  { value: 'string', label: 'Texto (string)' },
  { value: 'integer', label: 'Inteiro (integer)' },
  { value: 'float', label: 'Decimal (float)' },
  { value: 'datetime', label: 'Data (YYYY-MM-DD)' },
  { value: 'boolean', label: 'Booleano (true/false)' },
];

const SEVERITY_LABEL: Record<string, { label: string; color: string }> = {
  high: { label: 'Alta', color: 'text-rose-400' },
  medium: { label: 'Média', color: 'text-amber-400' },
  low: { label: 'Baixa', color: 'text-[#A0A5B0]' },
};

export const DataExplorerView: React.FC = () => {
  const {
    backendDatasets,
    backendLoading,
    backendError,
    refreshBackendDatasets,
    activeExplorerDatasetId,
    setActiveExplorerDatasetId,
    upsertBackendDataset,
    removeBackendDatasetById,
    setActiveRoute,
    setSelectedDatasetId,
    logActivity,
    pushToast,
    setSystemStatus,
  } = usePlatform();

  const [tab, setTab] = useState<ExplorerTab>('overview');
  const [previewSearch, setPreviewSearch] = useState('');

  // Plano de limpeza/tratamento
  const [removeDuplicates, setRemoveDuplicates] = useState(false);
  const [duplicateKeep, setDuplicateKeep] = useState<'first' | 'last'>('first');
  const [trimStrings, setTrimStrings] = useState(false);
  const [missingMap, setMissingMap] = useState<
    Record<string, { action: MissingAction; value?: string }>
  >({});
  const [castMap, setCastMap] = useState<Record<string, CastTargetType>>({});

  const [actionError, setActionError] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [applying, setApplying] = useState(false);
  const [previewResult, setPreviewResult] = useState<TransformPreviewResult | null>(null);
  const [switchingSheet, setSwitchingSheet] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [copiedContext, setCopiedContext] = useState(false);

  const dataset =
    backendDatasets.find((d) => d.id === activeExplorerDatasetId) || backendDatasets[0];

  // Limpa formulário de tratamento ao trocar de dataset
  useEffect(() => {
    setRemoveDuplicates(false);
    setDuplicateKeep('first');
    setTrimStrings(false);
    setMissingMap({});
    setCastMap({});
    setPreviewResult(null);
    setActionError(null);
    setPreviewSearch('');
  }, [dataset?.id]);

  const buildPlan = (): CleaningPlan => {
    const missingStrategies: CleaningPlan['missingStrategies'] = {};
    Object.entries(missingMap).forEach(([col, cfg]) => {
      if (cfg.action && cfg.action !== 'keep') {
        missingStrategies[col] = cfg;
      }
    });
    const typeCasts: CleaningPlan['typeCasts'] = {};
    Object.entries(castMap).forEach(([col, t]) => {
      if (t) typeCasts[col] = t;
    });
    return {
      removeDuplicates,
      duplicateKeep,
      trimStrings,
      missingStrategies,
      typeCasts,
    };
  };

  const hasPlanChanges = useMemo(() => {
    const plan = buildPlan();
    return (
      plan.removeDuplicates ||
      plan.trimStrings ||
      Object.keys(plan.missingStrategies).length > 0 ||
      Object.keys(plan.typeCasts).length > 0
    );
  }, [removeDuplicates, duplicateKeep, trimStrings, missingMap, castMap]);

  const filteredPreviewRows = useMemo(() => {
    if (!dataset) return [];
    const q = previewSearch.trim().toLowerCase();
    if (!q) return dataset.profile.rows;
    return dataset.profile.rows.filter((row) =>
      Object.values(row).some((val) => val !== null && String(val).toLowerCase().includes(q))
    );
  }, [dataset, previewSearch]);

  const handlePreviewTransform = async () => {
    if (!dataset) return;
    if (!hasPlanChanges) {
      setActionError('Selecione ao menos uma operação de tratamento antes de pré-visualizar.');
      return;
    }
    setSimulating(true);
    setActionError(null);
    setSystemStatus('processing');
    try {
      const result = await previewDatasetTransform(dataset.id, buildPlan());
      setPreviewResult(result);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao simular alterações.');
    } finally {
      setSimulating(false);
      setSystemStatus('online');
    }
  };

  const handleApplyTransform = async () => {
    if (!dataset || !previewResult) return;
    setApplying(true);
    setActionError(null);
    setSystemStatus('processing');
    try {
      const res = await applyDatasetTransform(dataset.id, buildPlan());
      upsertBackendDataset(res.dataset);
      setPreviewResult(null);
      setRemoveDuplicates(false);
      setTrimStrings(false);
      setMissingMap({});
      setCastMap({});
      logActivity({
        type: 'import',
        title: `Tratamento aplicado: ${res.dataset.name}`,
        description: `${res.changes.length} ajuste(s) · qualidade ${res.after.qualityScore}%`,
        route: 'explorer',
      });
      pushToast({
        type: 'success',
        title: 'Alterações aplicadas com Pandas',
        message: `Nova qualidade da base: ${res.after.qualityScore}%`,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao aplicar alterações.');
    } finally {
      setApplying(false);
      setSystemStatus('online');
    }
  };

  const handleResetOriginal = async () => {
    if (!dataset) return;
    setActionError(null);
    setResetModalOpen(false);
    setSystemStatus('processing');
    try {
      const restored = await resetDatasetOriginal(dataset.id);
      upsertBackendDataset(restored);
      setPreviewResult(null);
      setRemoveDuplicates(false);
      setTrimStrings(false);
      setMissingMap({});
      setCastMap({});
      pushToast({
        type: 'info',
        title: 'Base restaurada',
        message: 'Os dados retornaram ao estado original enviado.',
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Falha ao restaurar original.');
    } finally {
      setSystemStatus('online');
    }
  };

  const handleDelete = async () => {
    if (!dataset) return;
    setDeleteModalOpen(false);
    try {
      await removeBackendDatasetById(dataset.id);
      pushToast({ type: 'info', title: 'Base removida da sessão', message: dataset.name });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao remover base.');
    }
  };

  const handleSwitchSheet = async (sheetName: string) => {
    if (!dataset) return;
    setSwitchingSheet(true);
    setActionError(null);
    try {
      const updated = await switchDatasetSheet(dataset.id, sheetName);
      upsertBackendDataset(updated);
      pushToast({
        type: 'success',
        title: 'Planilha carregada',
        message: `Aba "${sheetName}" processada com Pandas.`,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao trocar planilha.');
    } finally {
      setSwitchingSheet(false);
    }
  };

  const handleCopyGeminiJson = async () => {
    if (!dataset) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(dataset.profile.geminiContext, null, 2));
      setCopiedContext(true);
      window.setTimeout(() => setCopiedContext(false), 1800);
    } catch {
      // clipboard indisponível
    }
  };

  if (backendLoading) {
    return (
      <div className="space-y-6">
        <SectionHeader
          title="Explorador de dados"
          description="Carregando bases processadas na sua sessão..."
        />
        <Panel className="p-8 text-center text-sm text-[#A0A5B0]">
          Consultando servidor Python/Pandas...
        </Panel>
      </div>
    );
  }

  if (backendError) {
    return (
      <div className="space-y-6">
        <SectionHeader title="Explorador de dados" />
        <ErrorBanner message={backendError} onRetry={refreshBackendDatasets} />
      </div>
    );
  }

  if (!dataset) {
    return (
      <div className="space-y-6">
        <SectionHeader
          title="Explorador de dados"
          description="Inspecione colunas, tipos de dados, qualidade, estatísticas descritivas e aplique tratamentos reais com Python e Pandas."
        />
        <EmptyState
          icon={<Upload className="w-6 h-6 text-[#00E5FF]" />}
          title="Nenhuma base importada nesta sessão"
          description="Esta área exibe exclusivamente arquivos reais enviados por você (CSV, XLSX ou XLS) e processados com Python/Pandas no servidor."
          action={
            <Button size="sm" onClick={() => setActiveRoute('import')}>
              <Upload className="w-4 h-4" />
              <span>Importar primeiro arquivo</span>
            </Button>
          }
        />
      </div>
    );
  }

  const profile = dataset.profile;
  const columnsWithIssues = profile.columns.filter(
    (c) => c.inconsistencies && c.inconsistencies.length > 0
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Explorador de dados"
        description={`${dataset.originalFileName} · ${dataset.sizeLabel} · enviado em ${formatDateTime(dataset.uploadedAt)}`}
        action={
          <>
            <select
              aria-label="Selecionar base importada"
              value={dataset.id}
              onChange={(e) => setActiveExplorerDatasetId(e.target.value)}
              className="h-9 px-3 rounded-lg bg-[#11131C] border border-white/[0.12] text-xs text-white focus:outline-none focus:border-[#00E5FF] max-w-[210px]"
            >
              {backendDatasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.sourceType.toUpperCase()})
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSelectedDatasetId(dataset.id);
                setActiveRoute('analysis');
              }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Analisar com IA</span>
            </Button>
            <a
              href={`/api/datasets/${encodeURIComponent(dataset.id)}/export`}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-[#161925] border border-white/[0.1] hover:border-white/[0.2] text-xs font-medium text-white whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </a>
          </>
        }
      />

      {actionError && (
        <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
      )}

      {/* Aviso de planilha Excel com múltiplas abas */}
      {profile.sheetNames && profile.sheetNames.length > 1 && (
        <Panel className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[#A0A5B0]">
            Planilha Excel com {profile.sheetNames.length} abas detectadas. Aba ativa:{' '}
            <strong className="text-white">{profile.activeSheet}</strong>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {profile.sheetNames.map((sheet) => (
              <button
                key={sheet}
                type="button"
                disabled={switchingSheet}
                onClick={() => handleSwitchSheet(sheet)}
                className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer transition-colors ${
                  profile.activeSheet === sheet
                    ? 'bg-[#00E5FF]/[0.12] border-[#00E5FF]/50 text-white'
                    : 'bg-[#0A0B10] border-white/[0.08] text-[#A0A5B0] hover:text-white'
                }`}
              >
                {sheet}
              </button>
            ))}
          </div>
        </Panel>
      )}

      {/* Indicadores principais da base */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Total de registros"
          value={formatNumber(profile.rowCount)}
          delta={`${profile.columnCount} colunas`}
          meta={`${dataset.sourceType.toUpperCase()} · ${dataset.sizeLabel}`}
          accent="cyan"
        />
        <StatCard
          label="Qualidade da base"
          value={`${profile.qualityScore}%`}
          delta={
            profile.qualityScore >= 85
              ? 'Alta'
              : profile.qualityScore >= 65
              ? 'Moderada'
              : 'Requer atenção'
          }
          meta={`Completude ${profile.qualityBreakdown.completeness}% · Unicidade ${profile.qualityBreakdown.uniqueness}%`}
          accent="cyan"
        />
        <StatCard
          label="Valores nulos"
          value={formatNumber(profile.totalNullCount)}
          delta={`${profile.nullPercent}%`}
          meta={`De ${formatNumber(profile.totalCells)} células totais`}
          accent="violet"
        />
        <StatCard
          label="Linhas duplicadas"
          value={formatNumber(profile.duplicateRowCount)}
          delta={`${profile.inconsistencyCount} alertas`}
          meta={`${profile.duplicatePercent}% dos registros`}
          accent="neutral"
        />
      </div>

      {/* Navegação por abas */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#11131C] border border-white/[0.08] overflow-x-auto max-w-full">
          {(
            [
              { id: 'overview', label: 'Qualidade & Schema' },
              { id: 'stats', label: 'Estatísticas descritivas' },
              { id: 'preview', label: 'Pré-visualização' },
              { id: 'clean', label: 'Tratar & Limpar' },
              { id: 'gemini', label: 'Metadados IA' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                tab === t.id ? 'bg-[#1C2030] text-white' : 'text-[#A0A5B0] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {dataset.treatmentHistory.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setResetModalOpen(true)}>
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurar original</span>
            </Button>
          )}
          <Button variant="danger" size="sm" onClick={() => setDeleteModalOpen(true)}>
            <Trash2 className="w-3.5 h-3.5" />
            <span>Excluir</span>
          </Button>
        </div>
      </div>

      {/* ABA 1: QUALIDADE & SCHEMA */}
      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              { label: 'Completude (sem nulos)', value: profile.qualityBreakdown.completeness },
              { label: 'Unicidade (sem duplicidades)', value: profile.qualityBreakdown.uniqueness },
              { label: 'Consistência de tipos e formato', value: profile.qualityBreakdown.consistency },
            ].map((q) => (
              <Panel key={q.label} className="p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#A0A5B0]">{q.label}</span>
                  <span className="font-mono text-white tabular-nums">{q.value}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#00E5FF]"
                    style={{ width: `${Math.min(100, Math.max(0, q.value))}%` }}
                  />
                </div>
              </Panel>
            ))}
          </div>

          <Panel className="overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                Colunas identificadas ({profile.columns.length})
              </h2>
              <span className="text-xs text-[#6E7484]">
                {profile.encoding ? `Encoding: ${profile.encoding}` : ''}
                {profile.delimiter ? ` · Delimitador: "${profile.delimiter === '\t' ? 'TAB' : profile.delimiter}"` : ''}
              </span>
            </div>
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-white/[0.08] text-[#A0A5B0] bg-[#0D0F17]">
                  <th className="px-5 py-2.5 font-medium">Coluna</th>
                  <th className="px-4 py-2.5 font-medium">Tipo inferido</th>
                  <th className="px-4 py-2.5 font-medium">Dtype Pandas</th>
                  <th className="px-4 py-2.5 font-medium text-right">Nulos</th>
                  <th className="px-4 py-2.5 font-medium text-right">Únicos</th>
                  <th className="px-4 py-2.5 font-medium">Amostra</th>
                  <th className="px-5 py-2.5 font-medium">Diagnóstico</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {profile.columns.map((col) => {
                  const issues = col.inconsistencies || [];
                  return (
                    <tr key={col.name} className="hover:bg-white/[0.02]">
                      <td className="px-5 py-3 font-mono text-white font-medium whitespace-nowrap">
                        {col.name}
                      </td>
                      <td className="px-4 py-3 text-[#00E5FF] whitespace-nowrap">{col.type}</td>
                      <td className="px-4 py-3 font-mono text-[#6E7484] whitespace-nowrap">
                        {col.rawDtype}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                        <span className={col.nullCount > 0 ? 'text-amber-400' : 'text-[#A0A5B0]'}>
                          {formatNumber(col.nullCount)} ({col.nullPercent ?? 0}%)
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#E4E7EE] tabular-nums">
                        {formatNumber(col.uniqueCount)}
                      </td>
                      <td className="px-4 py-3 text-[#A0A5B0] max-w-[200px] truncate">
                        {col.sampleValues.slice(0, 3).join(', ') || '—'}
                      </td>
                      <td className="px-5 py-3 text-[#A0A5B0]">
                        {issues.length === 0 ? (
                          <span className="text-[#00E5FF] inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Limpa
                          </span>
                        ) : (
                          <span>
                            {issues.length} alerta(s) ·{' '}
                            <span className={SEVERITY_LABEL[issues[0].severity]?.color}>
                              {SEVERITY_LABEL[issues[0].severity]?.label}
                            </span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>

          {columnsWithIssues.length > 0 && (
            <Panel className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Inconsistências e alertas detectados
                  </h3>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setTab('clean')}>
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>Tratar dados</span>
                </Button>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {columnsWithIssues.flatMap((col) =>
                  (col.inconsistencies || []).map((issue, idx) => (
                    <div
                      key={`${col.name}-${idx}`}
                      className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-[#E4E7EE]">
                        <strong className="font-mono text-white">{col.name}</strong> — {issue.message}
                      </span>
                      <span className={`${SEVERITY_LABEL[issue.severity]?.color} shrink-0`}>
                        Severidade {SEVERITY_LABEL[issue.severity]?.label.toLowerCase()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </Panel>
          )}
        </div>
      )}

      {/* ABA 2: ESTATÍSTICAS DESCRITIVAS */}
      {tab === 'stats' && (
        <div className="space-y-4">
          <Panel className="overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-white/[0.08]">
              <h2 className="text-sm font-semibold text-white">
                Colunas numéricas ({profile.numericStats.length})
              </h2>
            </div>
            {profile.numericStats.length === 0 ? (
              <p className="p-5 text-xs text-[#6E7484]">
                Nenhuma coluna numérica foi identificada nesta base.
              </p>
            ) : (
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#A0A5B0] bg-[#0D0F17]">
                    <th className="px-4 py-2.5 font-medium">Coluna</th>
                    <th className="px-3 py-2.5 font-medium text-right">N válidos</th>
                    <th className="px-3 py-2.5 font-medium text-right">Média</th>
                    <th className="px-3 py-2.5 font-medium text-right">Desv. padrão</th>
                    <th className="px-3 py-2.5 font-medium text-right">Mín.</th>
                    <th className="px-3 py-2.5 font-medium text-right">Q1 (25%)</th>
                    <th className="px-3 py-2.5 font-medium text-right">Mediana</th>
                    <th className="px-3 py-2.5 font-medium text-right">Q3 (75%)</th>
                    <th className="px-3 py-2.5 font-medium text-right">Máx.</th>
                    <th className="px-4 py-2.5 font-medium text-right">Outliers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                  {profile.numericStats.map((st) => (
                    <tr key={st.column} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-2.5 text-white font-medium whitespace-nowrap">
                        {st.column}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#A0A5B0]">{formatNumber(st.count)}</td>
                      <td className="px-3 py-2.5 text-right text-white">
                        {st.mean !== null ? formatNumber(Number(st.mean.toFixed(2))) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#A0A5B0]">
                        {st.std !== null ? formatNumber(Number(st.std.toFixed(2))) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#A0A5B0]">
                        {st.min !== null ? formatNumber(Number(st.min.toFixed(2))) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#A0A5B0]">
                        {st.q25 !== null ? formatNumber(Number(st.q25.toFixed(2))) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#00E5FF]">
                        {st.median !== null ? formatNumber(Number(st.median.toFixed(2))) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#A0A5B0]">
                        {st.q75 !== null ? formatNumber(Number(st.q75.toFixed(2))) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-white">
                        {st.max !== null ? formatNumber(Number(st.max.toFixed(2))) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right text-amber-400">
                        {st.outliers}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {profile.categoricalStats.map((cat) => (
              <Panel key={cat.column} className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-white">{cat.column}</span>
                  <span className="text-[11px] text-[#6E7484] tabular-nums">
                    {formatNumber(cat.unique)} únicos · {formatNumber(cat.missing)} nulos
                  </span>
                </div>
                <div className="space-y-2">
                  {cat.topValues.slice(0, 4).map((tv) => (
                    <div key={tv.value} className="space-y-1">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="text-[#D7DBE3] truncate">{tv.value}</span>
                        <span className="font-mono text-[#A0A5B0] tabular-nums shrink-0">
                          {formatNumber(tv.count)} ({tv.percent}%)
                        </span>
                      </div>
                      <div className="h-1 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#7C5CFF]"
                          style={{ width: `${Math.min(100, tv.percent)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>
            ))}
          </div>
        </div>
      )}

      {/* ABA 3: PRÉ-VISUALIZAÇÃO DOS REGISTROS */}
      {tab === 'preview' && (
        <Panel className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#A0A5B0]">
              Exibindo <strong className="text-white tabular-nums">{filteredPreviewRows.length}</strong> de{' '}
              <strong className="text-white tabular-nums">{formatNumber(profile.rowCount)}</strong> registros (primeiras 50 linhas)
            </p>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#6E7484] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={previewSearch}
                onChange={(e) => setPreviewSearch(e.target.value)}
                placeholder="Buscar nesta amostra..."
                className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF]"
              />
            </div>
          </div>
          <div className="overflow-x-auto max-h-[560px]">
            <table className="w-full text-xs text-left">
              <thead className="sticky top-0 bg-[#0D0F17] z-10">
                <tr className="border-b border-white/[0.08] text-[#A0A5B0]">
                  <th className="px-3 py-2.5 font-mono font-normal text-[#6E7484]">#</th>
                  {profile.columns.map((c) => (
                    <th key={c.name} className="px-3.5 py-2.5 font-mono font-medium whitespace-nowrap">
                      {c.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filteredPreviewRows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-white/[0.025]">
                    <td className="px-3 py-2 font-mono text-[#6E7484] tabular-nums">{idx + 1}</td>
                    {profile.columns.map((c) => {
                      const val = row[c.name];
                      return (
                        <td
                          key={c.name}
                          className={`px-3.5 py-2 whitespace-nowrap tabular-nums max-w-[260px] truncate ${
                            val === null ? 'text-amber-400/80 italic font-mono' : 'text-[#E4E7EE]'
                          }`}
                        >
                          {val === null ? 'NULL' : String(val)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {/* ABA 4: TRATAR & LIMPAR (com pré-visualização obrigatória antes de aplicar) */}
      {tab === 'clean' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            {/* Regras de tratamento */}
            <Panel className="p-5 xl:col-span-7 space-y-5">
              <div>
                <h2 className="text-base font-semibold text-white">Plano de tratamento de dados</h2>
                <p className="text-xs text-[#A0A5B0] mt-0.5">
                  Configure as regras abaixo e clique em <strong className="text-white">Pré-visualizar alterações</strong> para conferir o impacto real no Pandas antes de gravar.
                </p>
              </div>

              {/* Opções globais */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/[0.08]">
                <label className="flex items-start gap-3 p-3.5 rounded-lg bg-[#0D0F17] border border-white/[0.08] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={removeDuplicates}
                    onChange={(e) => {
                      setRemoveDuplicates(e.target.checked);
                      setPreviewResult(null);
                    }}
                    className="mt-0.5 w-4 h-4 accent-[#00E5FF]"
                  />
                  <div>
                    <p className="text-xs font-medium text-white">Remover linhas duplicadas</p>
                    <p className="text-[11px] text-[#6E7484] mt-0.5 tabular-nums">
                      {formatNumber(profile.duplicateRowCount)} duplicidade(s) detectada(s)
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3.5 rounded-lg bg-[#0D0F17] border border-white/[0.08] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={trimStrings}
                    onChange={(e) => {
                      setTrimStrings(e.target.checked);
                      setPreviewResult(null);
                    }}
                    className="mt-0.5 w-4 h-4 accent-[#00E5FF]"
                  />
                  <div>
                    <p className="text-xs font-medium text-white">Remover espaços extras</p>
                    <p className="text-[11px] text-[#6E7484] mt-0.5">
                      Limpa início e fim de textos
                    </p>
                  </div>
                </label>
              </div>

              {removeDuplicates && (
                <div className="flex items-center gap-3 text-xs text-[#A0A5B0]">
                  <span>Ao encontrar duplicidade, manter:</span>
                  <select
                    value={duplicateKeep}
                    onChange={(e) => {
                      setDuplicateKeep(e.target.value as 'first' | 'last');
                      setPreviewResult(null);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white"
                  >
                    <option value="first">Primeira ocorrência</option>
                    <option value="last">Última ocorrência</option>
                  </select>
                </div>
              )}

              {/* Regras por coluna */}
              <div className="overflow-x-auto border border-white/[0.08] rounded-lg">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-white/[0.08] bg-[#0D0F17] text-[#A0A5B0]">
                      <th className="px-3.5 py-2.5 font-medium">Coluna / Tipo</th>
                      <th className="px-3 py-2.5 font-medium text-right">Nulos</th>
                      <th className="px-3 py-2.5 font-medium">Tratar ausentes</th>
                      <th className="px-3.5 py-2.5 font-medium">Corrigir tipo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {profile.columns.map((col) => {
                      const currentMissing = missingMap[col.name]?.action || 'keep';
                      const currentCast = castMap[col.name] || '';
                      return (
                        <tr key={col.name}>
                          <td className="px-3.5 py-2.5">
                            <p className="font-mono text-white font-medium">{col.name}</p>
                            <p className="text-[10px] text-[#6E7484]">{col.type}</p>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            <span className={col.nullCount > 0 ? 'text-amber-400' : 'text-[#6E7484]'}>
                              {formatNumber(col.nullCount)}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 space-y-1.5">
                            <select
                              disabled={col.nullCount === 0}
                              value={currentMissing}
                              onChange={(e) => {
                                const action = e.target.value as MissingAction;
                                setMissingMap((prev) => ({
                                  ...prev,
                                  [col.name]: { action, value: prev[col.name]?.value || '' },
                                }));
                                setPreviewResult(null);
                              }}
                              className="w-full min-w-[175px] h-8 px-2 rounded-md bg-[#0A0B10] border border-white/[0.1] text-xs text-white disabled:opacity-40"
                            >
                              {MISSING_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            {currentMissing === 'constant' && (
                              <input
                                value={missingMap[col.name]?.value || ''}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setMissingMap((prev) => ({
                                    ...prev,
                                    [col.name]: { action: 'constant', value: v },
                                  }));
                                  setPreviewResult(null);
                                }}
                                placeholder="Valor substituto"
                                className="w-full h-7 px-2 rounded-md bg-[#0A0B10] border border-white/[0.1] text-xs text-white"
                              />
                            )}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <select
                              value={currentCast}
                              onChange={(e) => {
                                setCastMap((prev) => ({
                                  ...prev,
                                  [col.name]: e.target.value as CastTargetType,
                                }));
                                setPreviewResult(null);
                              }}
                              className="w-full min-w-[155px] h-8 px-2 rounded-md bg-[#0A0B10] border border-white/[0.1] text-xs text-white"
                            >
                              {CAST_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={simulating}
                  disabled={!hasPlanChanges}
                  onClick={handlePreviewTransform}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Pré-visualizar alterações</span>
                </Button>
                <Button
                  size="sm"
                  loading={applying}
                  disabled={!previewResult}
                  onClick={handleApplyTransform}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Aplicar alterações</span>
                </Button>
              </div>
            </Panel>

            {/* Resultado da simulação antes de aplicar */}
            <Panel className="p-5 xl:col-span-5 space-y-4">
              <h2 className="text-base font-semibold text-white">Prévia Antes vs. Depois</h2>
              {!previewResult ? (
                <div className="py-10 text-center text-xs text-[#6E7484] leading-relaxed">
                  Selecione as opções de tratamento ao lado e clique em{' '}
                  <strong className="text-[#A0A5B0]">Pré-visualizar alterações</strong>. Nenhuma modificação é gravada até você confirmar.
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    {[
                      {
                        label: 'Linhas',
                        before: formatNumber(previewResult.before.rowCount),
                        after: formatNumber(previewResult.after.rowCount),
                      },
                      {
                        label: 'Duplicadas',
                        before: formatNumber(previewResult.before.duplicateRowCount),
                        after: formatNumber(previewResult.after.duplicateRowCount),
                      },
                      {
                        label: 'Valores nulos',
                        before: formatNumber(previewResult.before.totalNullCount),
                        after: formatNumber(previewResult.after.totalNullCount),
                      },
                      {
                        label: 'Qualidade',
                        before: `${previewResult.before.qualityScore}%`,
                        after: `${previewResult.after.qualityScore}%`,
                      },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="p-3 rounded-lg bg-[#0D0F17] border border-white/[0.06]"
                      >
                        <p className="text-[#6E7484]">{row.label}</p>
                        <p className="mt-1 font-mono text-sm text-white tabular-nums flex items-center gap-1.5">
                          <span className="text-[#A0A5B0]">{row.before}</span>
                          <ArrowRight className="w-3 h-3 text-[#00E5FF]" />
                          <span className="text-[#00E5FF] font-semibold">{row.after}</span>
                        </p>
                      </div>
                    ))}
                  </div>

                  {previewResult.warnings.length > 0 && (
                    <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 space-y-1">
                      {previewResult.warnings.map((w, idx) => (
                        <p key={idx}>• {w}</p>
                      ))}
                    </div>
                  )}

                  <div>
                    <p className="text-xs font-semibold text-white mb-2">Resumo das operações</p>
                    {previewResult.changes.length === 0 ? (
                      <p className="text-xs text-[#6E7484]">
                        Nenhuma linha ou célula foi modificada com os parâmetros atuais.
                      </p>
                    ) : (
                      <ul className="space-y-1.5 text-xs text-[#C7CBD4]">
                        {previewResult.changes.map((c, idx) => (
                          <li key={idx}>
                            <strong className="text-white">{c.column}:</strong> {c.detail}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="rounded-lg border border-white/[0.08] overflow-x-auto bg-[#0A0B10] max-h-[220px]">
                    <table className="w-full text-[11px] text-left">
                      <thead>
                        <tr className="border-b border-white/[0.06] text-[#A0A5B0]">
                          {profile.columns.map((c) => (
                            <th key={c.name} className="px-2.5 py-1.5 font-mono whitespace-nowrap">
                              {c.name}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {previewResult.previewRows.slice(0, 6).map((r, i) => (
                          <tr key={i}>
                            {profile.columns.map((c) => (
                              <td
                                key={c.name}
                                className="px-2.5 py-1.5 text-[#E4E7EE] tabular-nums whitespace-nowrap"
                              >
                                {r[c.name] === null ? 'NULL' : String(r[c.name])}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Panel>
          </div>

          {dataset.treatmentHistory.length > 0 && (
            <Panel className="p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white">Histórico de tratamentos aplicados</h3>
              <div className="divide-y divide-white/[0.06]">
                {dataset.treatmentHistory.map((h) => (
                  <div key={h.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[#E4E7EE]">
                      {h.changes.length} operação(ões) · {formatNumber(h.beforeRows)} →{' '}
                      {formatNumber(h.afterRows)} linhas
                    </span>
                    <span className="text-[#6E7484] tabular-nums">{formatDateTime(h.appliedAt)}</span>
                  </div>
                ))}
              </div>
            </Panel>
          )}
        </div>
      )}

      {/* ABA 5: METADADOS ESTRUTURADOS PARA O GEMINI */}
      {tab === 'gemini' && (
        <Panel className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                Contexto estruturado para Gemini
              </h2>
              <p className="text-xs text-[#A0A5B0] mt-0.5">
                Disponível também via endpoint{' '}
                <code className="font-mono text-[#00E5FF]">
                  GET /api/datasets/{dataset.id}/gemini-context
                </code>
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={handleCopyGeminiJson}>
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedContext ? 'Copiado' : 'Copiar JSON'}</span>
            </Button>
          </div>

          <CodeBlock
            language="json"
            title="Schema + qualidade + estatísticas + amostra segura"
            code={JSON.stringify(profile.geminiContext, null, 2)}
          />
        </Panel>
      )}

      {/* Modal confirmar restauração */}
      <Modal
        open={resetModalOpen}
        onClose={() => setResetModalOpen(false)}
        title="Restaurar arquivo original"
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setResetModalOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" onClick={handleResetOriginal}>
              Restaurar original
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#C7CBD4] leading-relaxed">
          Todas as limpezas e conversões aplicadas em <strong className="text-white">{dataset.name}</strong> serão desfeitas, retornando ao arquivo bruto enviado originalmente.
        </p>
      </Modal>

      {/* Modal confirmar exclusão */}
      <Modal
        open={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Excluir base da sessão"
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDeleteModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="danger" size="sm" onClick={handleDelete}>
              Confirmar exclusão
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#C7CBD4] leading-relaxed">
          O arquivo <strong className="text-white">{dataset.originalFileName}</strong> e todos os metadados processados serão removidos permanentemente desta sessão.
        </p>
      </Modal>
    </div>
  );
};
