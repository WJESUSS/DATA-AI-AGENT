import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FileBarChart2,
  FileDown,
  FileSpreadsheet,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { ExecutiveReportRecord } from '../../types/platform';
import {
  deleteExecutiveReport,
  downloadExecutiveReport,
  generateExecutiveReport,
  listExecutiveReports,
} from '../../services/reportsApi';
import { BiChartCard } from '../charts/BiChartRenderer';
import { formatDateTime, formatNumber } from '../../utils/formatters';
import { Button, ErrorBanner, Modal, Panel, SectionHeader } from '../ui/Primitives';

const REPORT_PAGES = [
  { id: 0, label: '1. Resumo & Indicadores' },
  { id: 1, label: '2. Gráficos & Comparações' },
  { id: 2, label: '3. Tabelas & Anomalias' },
  { id: 3, label: '4. Descobertas & Conclusões' },
];

export const ReportsView: React.FC = () => {
  const { backendDatasets, backendLoading, settings, setActiveRoute, pushToast, logActivity } =
    usePlatform();

  const [reports, setReports] = useState<ExecutiveReportRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ExecutiveReportRecord | null>(null);
  const [activePage, setActivePage] = useState(0);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'xlsx' | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  // Modal de geração
  const [createOpen, setCreateOpen] = useState(false);
  const [datasetId, setDatasetId] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Desempenho & Resultados');
  const [author, setAuthor] = useState(settings.userName || 'Equipe de Dados');
  const [useAi, setUseAi] = useState(true);
  const [extraInstructions, setExtraInstructions] = useState('');
  const [generating, setGenerating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadReports = useCallback(() => {
    setLoadingList(true);
    setListError(null);
    listExecutiveReports()
      .then(setReports)
      .catch((err) => {
        setListError(
          err instanceof Error ? err.message : 'Falha ao carregar o histórico de relatórios.'
        );
      })
      .finally(() => setLoadingList(false));
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  useEffect(() => {
    if (!datasetId && backendDatasets[0]?.id) {
      setDatasetId(backendDatasets[0].id);
    }
  }, [backendDatasets, datasetId]);

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return reports;
    return reports.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.datasetName.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
    );
  }, [reports, search]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('Informe um título para o relatório.');
      return;
    }
    if (!datasetId) {
      setFormError('Selecione uma base de dados importada.');
      return;
    }
    setGenerating(true);
    setFormError(null);
    try {
      const res = await generateExecutiveReport({
        datasetId,
        title: title.trim(),
        category: category.trim() || 'Análise Executiva',
        author: author.trim() || 'DATA AI AGENT',
        useAi,
        extraInstructions: extraInstructions.trim() || undefined,
      });
      setReports(res.reports);
      setSelected(res.report);
      setActivePage(0);
      setTitle('');
      setExtraInstructions('');
      setCreateOpen(false);
      logActivity({
        type: 'report',
        title: `Relatório executivo gerado: ${res.report.title}`,
        description: `${res.report.datasetName} · evidência ${res.report.confidenceLevel}`,
        route: 'reports',
      });
      pushToast({
        type: 'success',
        title: 'Relatório gerado',
        message: `${res.report.title} pronto para visualização e exportação.`,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao gerar relatório executivo.');
    } finally {
      setGenerating(false);
    }
  };

  const handleExport = async (rep: ExecutiveReportRecord, format: 'pdf' | 'xlsx') => {
    setExportingFormat(format);
    try {
      await downloadExecutiveReport(rep, format);
      pushToast({
        type: 'success',
        title: `Exportado em ${format === 'pdf' ? 'PDF' : 'Excel (.xlsx)'}`,
        message: rep.title,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: `Erro ao exportar ${format.toUpperCase()}`,
        message: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const next = await deleteExecutiveReport(id);
      setReports(next);
      setPendingDeleteId(null);
      if (selected?.id === id) setSelected(null);
      pushToast({ type: 'info', title: 'Relatório removido do histórico' });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Erro ao excluir relatório',
        message: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const openReport = (rep: ExecutiveReportRecord) => {
    setSelected(rep);
    setActivePage(0);
  };

  /* ================= VISUALIZADOR DE RELATÓRIO EXECUTIVO (PAGINADO) ================= */
  if (selected) {
    return (
      <div className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
              <ArrowLeft className="w-4 h-4" />
              <span>Histórico</span>
            </Button>
            <div className="min-w-0">
              <p className="text-[11px] text-ink-subtle truncate">
                {selected.category} · {selected.analysisDateLabel}
              </p>
              <h2 className="text-base font-semibold text-ink truncate">{selected.title}</h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <Button
              variant="secondary"
              size="sm"
              disabled={exportingFormat !== null}
              onClick={() => void handleExport(selected, 'xlsx')}
            >
              {exportingFormat === 'xlsx' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4 text-brand-blue" />
              )}
              <span>Exportar Excel</span>
            </Button>
            <Button
              size="sm"
              disabled={exportingFormat !== null}
              onClick={() => void handleExport(selected, 'pdf')}
            >
              {exportingFormat === 'pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4" />
              )}
              <span>Exportar PDF</span>
            </Button>
          </div>
        </div>

        {/* Documento com identidade visual DATA AI AGENT */}
        <div className="rounded-xl bg-surface-inset border border-line overflow-hidden">
          {/* Cabeçalho executivo fixo */}
          <div className="bg-surface-inset border-b border-line p-6 relative">
            <div className="absolute top-0 left-0 right-0 h-[3px] bg-gradient-to-r from-brand-cyan via-brand-blue to-brand-purple" />

            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <p className="font-display text-xs font-bold tracking-[0.14em] text-brand-blue">
                  DATA AI <span className="text-ink">AGENT</span> · RELATÓRIO EXECUTIVO
                </p>
                <h1 className="font-display text-2xl font-bold text-ink leading-tight">
                  {selected.title}
                </h1>
                <p className="text-xs text-ink-muted">
                  Base: <span className="text-ink">{selected.datasetInfo.name}</span> ({selected.datasetInfo.sourceType.toUpperCase()} · {selected.datasetInfo.sizeLabel})
                  {' · '}
                  <span className="tabular-nums">{selected.datasetInfo.rowCount.toLocaleString('pt-BR')}</span> registros
                  {' · '}
                  <span className="tabular-nums">{selected.datasetInfo.columnCount}</span> colunas
                  {' · '}
                  qualidade <span className="tabular-nums">{selected.datasetInfo.qualityScore}%</span>
                </p>
              </div>

              <div className="text-left md:text-right text-xs text-ink-muted space-y-0.5 shrink-0">
                <p>Data da análise: <span className="text-ink tabular-nums">{selected.analysisDateLabel}</span></p>
                <p>Responsável: <span className="text-ink">{selected.author}</span></p>
                <p>
                  Grau de evidência:{' '}
                  <span className="text-brand-blue font-medium capitalize">{selected.confidenceLevel}</span>
                  {' · '}
                  {selected.aiGenerated ? 'Narrativa com IA' : 'Síntese estatística direta'}
                </p>
              </div>
            </div>
          </div>

          {/* Paginação por seções */}
          <div className="px-6 pt-3 bg-card border-b border-line flex items-center justify-between gap-3 overflow-x-auto">
            <div role="tablist" aria-label="Seções do relatório" className="flex items-center gap-5">
              {REPORT_PAGES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={activePage === p.id}
                  onClick={() => setActivePage(p.id)}
                  className={`relative pb-3 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    activePage === p.id
                      ? 'text-brand-cyan font-semibold'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {p.label}
                  {activePage === p.id && (
                    <span
                      className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-gradient-to-r from-brand-cyan via-brand-blue to-brand-purple"
                      aria-hidden="true"
                    />
                  )}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-ink-subtle whitespace-nowrap tabular-nums shrink-0">
              Página {activePage + 1} de {REPORT_PAGES.length}
            </span>
          </div>

          {/* Conteúdo da página selecionada */}
          <div className="p-6 space-y-6">
            {activePage === 0 && (
              <>
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-ink">
                    <span className="text-brand-blue mr-2">01.</span>Resumo executivo
                  </h3>
                  <p className="text-sm text-ink leading-relaxed">
                    {selected.executiveSummary}
                  </p>
                </section>

                <section className="space-y-3">
                  <h3 className="text-sm font-semibold text-ink">
                    <span className="text-brand-blue mr-2">02.</span>Indicadores principais
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {selected.metrics.map((m) => (
                      <div
                        key={m.label}
                        className="rounded-lg bg-card border border-line p-4"
                      >
                        <p className="text-xs text-ink-muted">{m.label}</p>
                        <p className="mt-1.5 font-display text-2xl font-semibold text-ink tabular-nums truncate">
                          {m.value}
                        </p>
                        {m.delta && (
                          <p className="mt-1 text-[11px] text-brand-blue tabular-nums">{m.delta}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>

                {selected.dataLimitations && (
                  <div className="rounded-lg bg-card border border-brand-purple/35 p-4 text-xs text-ink leading-relaxed">
                    <strong className="text-ink">Limites e transparência dos dados:</strong>{' '}
                    {selected.dataLimitations}
                  </div>
                )}
              </>
            )}

            {activePage === 1 && (
              <div className="space-y-6">
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-ink">
                    <span className="text-brand-blue mr-2">03.</span>Comparações e tendências
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-ink-muted leading-relaxed">
                    <div className="rounded-lg bg-card border border-line p-4">
                      <p className="text-xs font-semibold text-ink mb-1">Comparações</p>
                      <p>{selected.comparisonsSummary}</p>
                    </div>
                    <div className="rounded-lg bg-card border border-line p-4">
                      <p className="text-xs font-semibold text-ink mb-1">Tendências</p>
                      <p>{selected.trendsSummary}</p>
                    </div>
                  </div>
                </section>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  {selected.charts?.categoryBar && (
                    <BiChartCard chart={selected.charts.categoryBar} height={260} />
                  )}
                  {selected.charts?.trend && (
                    <BiChartCard chart={selected.charts.trend} height={260} />
                  )}
                  {selected.charts?.comparison && (
                    <BiChartCard chart={selected.charts.comparison} height={260} />
                  )}
                  {selected.charts?.regionPie && (
                    <BiChartCard chart={selected.charts.regionPie} height={260} />
                  )}
                </div>
              </div>
            )}

            {activePage === 2 && (
              <div className="space-y-6">
                <section className="space-y-4">
                  <h3 className="text-sm font-semibold text-ink">
                    <span className="text-brand-blue mr-2">04.</span>Tabelas consolidadas
                  </h3>
                  {selected.tables.length === 0 ? (
                    <p className="text-xs text-ink-muted">Nenhuma tabela consolidada disponível.</p>
                  ) : (
                    selected.tables.map((tbl, ti) => (
                      <div
                        key={ti}
                        className="rounded-lg bg-card border border-line overflow-hidden"
                      >
                        <div className="px-4 py-2.5 border-b border-line text-xs font-semibold text-ink">
                          {tbl.title}
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="text-left text-ink-subtle border-b border-line bg-surface-inset">
                                {tbl.columns.map((c, ci) => (
                                  <th
                                    key={ci}
                                    className={`py-2 px-3 font-medium whitespace-nowrap ${
                                      ci > 0 ? 'text-right' : ''
                                    }`}
                                  >
                                    {c}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-line">
                              {tbl.rows.slice(0, 15).map((row, ri) => (
                                <tr key={ri} className="hover:bg-fill-subtle">
                                  {row.map((val, ci) => (
                                    <td
                                      key={ci}
                                      className={`py-2 px-3 whitespace-nowrap ${
                                        typeof val === 'number'
                                          ? 'text-right font-mono tabular-nums text-ink'
                                          : 'text-ink-muted'
                                      }`}
                                    >
                                      {typeof val === 'number' ? formatNumber(val) : String(val)}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))
                  )}
                </section>

                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-brand-purple" />
                    <h3 className="text-sm font-semibold text-ink">
                      <span className="text-brand-blue mr-1">05.</span>Anomalias identificadas
                    </h3>
                  </div>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    {selected.anomaliesSummary}
                  </p>
                  {selected.anomalies?.samples?.length > 0 && (
                    <div className="rounded-lg bg-card border border-line overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left text-ink-subtle border-b border-line bg-surface-inset">
                            <th className="py-2 px-3 font-medium">Registro</th>
                            <th className="py-2 px-3 font-medium">Referência</th>
                            <th className="py-2 px-3 font-medium">Data</th>
                            <th className="py-2 px-3 font-medium text-right">Valor</th>
                            <th className="py-2 px-3 font-medium text-right">Z-score</th>
                            <th className="py-2 px-3 font-medium">Desvio</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {selected.anomalies.samples.map((a, idx) => (
                            <tr key={idx}>
                              <td className="py-2 px-3 font-mono text-ink-muted tabular-nums">#{a.rowIndex}</td>
                              <td className="py-2 px-3 text-ink">{a.label}</td>
                              <td className="py-2 px-3 text-ink-muted tabular-nums">{a.date || '—'}</td>
                              <td className="py-2 px-3 text-right font-mono text-ink tabular-nums">{formatNumber(a.value)}</td>
                              <td className="py-2 px-3 text-right font-mono text-brand-blue tabular-nums">{a.zScore.toFixed(2).replace('.', ',')}</td>
                              <td className="py-2 px-3 text-brand-purple capitalize">{a.direction}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            )}

            {activePage === 3 && (
              <div className="space-y-6">
                <section className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-ink">
                    <span className="text-brand-blue mr-2">06.</span>Principais descobertas
                  </h3>
                  <ul className="space-y-2 text-sm text-ink">
                    {selected.keyFindings.map((item, idx) => (
                      <li
                        key={idx}
                        className="rounded-lg bg-card border border-line px-4 py-3 leading-relaxed"
                      >
                        {item}
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-ink">
                    <span className="text-brand-blue mr-2">07.</span>Conclusões
                  </h3>
                  <p className="text-sm text-ink leading-relaxed">{selected.conclusions}</p>
                </section>

                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-ink">
                    <span className="text-brand-blue mr-2">08.</span>Próximos passos recomendados
                  </h3>
                  <ul className="space-y-1.5 text-sm text-ink-muted list-disc list-inside">
                    {selected.recommendations.map((rec, idx) => (
                      <li key={idx} className="leading-relaxed">{rec}</li>
                    ))}
                  </ul>
                </section>

                <div className="rounded-lg bg-card border border-brand-purple/35 p-4 text-xs text-ink leading-relaxed">
                  <strong className="text-ink">
                    Grau de evidência: {selected.confidenceLevel.toUpperCase()}.
                  </strong>{' '}
                  {selected.dataLimitations}
                </div>
              </div>
            )}
          </div>

          {/* Rodapé de paginação */}
          <div className="px-6 py-3.5 bg-surface-inset border-t border-line flex items-center justify-between gap-3">
            <Button
              variant="ghost"
              size="sm"
              disabled={activePage === 0}
              onClick={() => setActivePage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Anterior</span>
            </Button>
            <span className="text-[11px] text-ink-subtle tabular-nums">
              DATA AI AGENT · Página {activePage + 1} de {REPORT_PAGES.length}
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={activePage === REPORT_PAGES.length - 1}
              onClick={() => setActivePage((p) => Math.min(REPORT_PAGES.length - 1, p + 1))}
            >
              <span>Próxima</span>
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>
    );
  }

  /* ================= LISTA & HISTÓRICO DE RELATÓRIOS ================= */
  return (
    <div className="space-y-6">
      <SectionHeader
        title="Relatórios Executivos"
        icon={<FileBarChart2 className="w-6 h-6" />}
        accent="success"
        description="Gere apresentações completas com resumo, KPIs, gráficos, tabelas, tendências, anomalias e conclusões fundamentadas — exportáveis em PDF e Excel."
        action={
          <Button
            size="sm"
            onClick={() => {
              setFormError(null);
              setCreateOpen(true);
            }}
            disabled={backendDatasets.length === 0}
          >
            <Plus className="w-4 h-4" />
            <span>Gerar relatório</span>
          </Button>
        }
      />

      {!backendLoading && backendDatasets.length === 0 ? (
        <Panel className="p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-brand-blue/10 border border-brand-blue/25 flex items-center justify-center mx-auto">
            <FileBarChart2 className="w-6 h-6 text-brand-blue" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="text-base font-semibold text-ink">Importe uma base para gerar relatórios</h3>
            <p className="text-sm text-ink-muted">
              Os relatórios executivos são criados exclusivamente sobre dados reais processados pela plataforma em CSV, XLSX ou XLS.
            </p>
          </div>
          <Button size="sm" onClick={() => setActiveRoute('import')}>
            <Upload className="w-4 h-4" />
            <span>Importar dados</span>
          </Button>
        </Panel>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative max-w-sm w-full">
              <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Buscar no histórico de relatórios"
                placeholder="Buscar no histórico de relatórios…"
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-card border border-line text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue"
              />
            </div>
            <p className="text-xs text-ink-subtle tabular-nums">
              {filteredReports.length} relatório(s) no histórico
            </p>
          </div>

          {listError && <ErrorBanner message={listError} onRetry={loadReports} />}

          {loadingList ? (
            <div role="status" className="flex items-center justify-center gap-2 py-12 text-xs text-ink-muted">
              <Loader2 className="w-4 h-4 animate-spin text-brand-blue" aria-hidden="true" />
              <span>Carregando histórico…</span>
            </div>
          ) : filteredReports.length === 0 ? (
            <Panel className="p-8 text-center space-y-3">
              <p className="text-sm font-medium text-ink">Nenhum relatório gerado ainda</p>
              <p className="text-xs text-ink-muted">
                Clique em <strong className="text-ink">Gerar relatório</strong> para transformar qualquer base importada em um documento executivo pronto para PDF e Excel.
              </p>
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <FileBarChart2 className="w-4 h-4" />
                <span>Gerar primeiro relatório</span>
              </Button>
            </Panel>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredReports.map((rep) => (
                <Panel key={rep.id} className="p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3 text-[11px] text-ink-subtle">
                      <span className="truncate">
                        {rep.category} · {rep.datasetName}
                      </span>
                      <span className="capitalize shrink-0 text-brand-blue">
                        Evidência {rep.confidenceLevel}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-ink">{rep.title}</h3>
                    <p className="text-xs text-ink-muted line-clamp-2 leading-relaxed">
                      {rep.executiveSummary}
                    </p>
                    <p className="text-[11px] text-ink-subtle tabular-nums">
                      {formatDateTime(rep.createdAt)} · {rep.datasetInfo.rowCount.toLocaleString('pt-BR')} reg. · {rep.author}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-line flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={exportingFormat !== null}
                        onClick={() => void handleExport(rep, 'pdf')}
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={exportingFormat !== null}
                        onClick={() => void handleExport(rep, 'xlsx')}
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>Excel</span>
                      </Button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {pendingDeleteId === rep.id ? (
                        <>
                          <Button variant="danger" size="sm" onClick={() => void handleDelete(rep.id)}>
                            Excluir
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setPendingDeleteId(null)}>
                            Cancelar
                          </Button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(rep.id)}
                            aria-label={`Remover do histórico o relatório “${rep.title}”`}
                            title="Remover do histórico"
                            className="h-8 w-8 rounded-lg border border-line text-ink-subtle hover:text-ink hover:border-line inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          <Button variant="secondary" size="sm" onClick={() => openReport(rep)}>
                            Abrir relatório
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </Panel>
              ))}
            </div>
          )}
        </>
      )}

      {/* Modal: Gerar novo relatório executivo */}
      <Modal
        open={createOpen}
        onClose={() => !generating && setCreateOpen(false)}
        title="Gerar relatório executivo"
        description="Gera todas as 12 seções sobre os dados reais da base selecionada, prontas para PDF e Excel."
        size="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setCreateOpen(false)} disabled={generating}>
              Cancelar
            </Button>
            <Button size="sm" onClick={handleGenerate} disabled={generating}>
              {generating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>{generating ? 'Gerando…' : 'Gerar relatório'}</span>
            </Button>
          </>
        }
      >
        <form onSubmit={handleGenerate} className="space-y-4">
          {formError && <ErrorBanner message={formError} onDismiss={() => setFormError(null)} />}

          <div>
            <label htmlFor="rep-title" className="block text-xs text-ink-muted mb-1">Título do relatório</label>
            <input
              id="rep-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Fechamento Executivo de Vendas — Trimestre"
              className="w-full h-9 px-3 rounded-lg bg-surface-inset border border-line text-sm text-ink focus:outline-none focus:border-brand-blue"
            />
          </div>

          <div>
            <label htmlFor="rep-dataset" className="block text-xs text-ink-muted mb-1">Base de dados real</label>
            <select
              id="rep-dataset"
              value={datasetId}
              onChange={(e) => setDatasetId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg bg-surface-inset border border-line text-sm text-ink focus:outline-none focus:border-brand-blue"
            >
              {backendDatasets.map((ds) => (
                <option key={ds.id} value={ds.id}>
                  {ds.name} ({ds.profile.rowCount.toLocaleString('pt-BR')} reg.)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="rep-category" className="block text-xs text-ink-muted mb-1">Foco / Categoria</label>
              <input
                id="rep-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-surface-inset border border-line text-sm text-ink focus:outline-none focus:border-brand-blue"
              />
            </div>
            <div>
              <label htmlFor="rep-author" className="block text-xs text-ink-muted mb-1">Responsável</label>
              <input
                id="rep-author"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-surface-inset border border-line text-sm text-ink focus:outline-none focus:border-brand-blue"
              />
            </div>
          </div>

          <div>
            <label htmlFor="rep-instructions" className="block text-xs text-ink-muted mb-1">
              Orientação adicional para a análise (opcional)
            </label>
            <textarea
              id="rep-instructions"
              value={extraInstructions}
              onChange={(e) => setExtraInstructions(e.target.value)}
              rows={2}
              placeholder="Ex.: Destacar concentração por região e riscos de outliers."
              className="w-full p-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue resize-none"
            />
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={useAi}
              onChange={(e) => setUseAi(e.target.checked)}
              className="mt-0.5 accent-brand-blue"
            />
            <span className="text-xs text-ink-muted leading-relaxed">
              Redigir resumo, descobertas e conclusões fundamentadas com IA (Gemini).
              <span className="block text-[11px] text-ink-subtle">
                Quando desmarcado, gera síntese estatística direta apenas com os números reais do Python.
              </span>
            </span>
          </label>
        </form>
      </Modal>
    </div>
  );
};
