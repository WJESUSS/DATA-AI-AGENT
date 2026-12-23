import React, { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Send,
  Sparkles,
  Upload,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { uploadDatasetWithProgress } from '../../services/datasetApi';
import { runRealAnalysisRun } from '../../services/analysisService';
import { AI_PROVIDER_LABELS, AIProviderId } from '../../types/ai';
import {
  AIProviderChoice,
  AIProviderSelector,
  readSavedProviderChoice,
} from '../ui/AIProviderSelector';
import { formatNumber, formatRelativeTime } from '../../utils/formatters';
import {
  Button,
  CodeBlock,
  ErrorBanner,
  Panel,
  SectionHeader,
  SkeletonLine,
} from '../ui/Primitives';
import {
  AnalyticsAreaChart,
  AnalyticsBarChart,
  AnalyticsPieChart,
} from '../charts/AnalyticsCharts';

const SUGGESTED_QUESTIONS = [
  'Qual período ou categoria apresenta maior desempenho?',
  'Compare os principais indicadores e aponte oportunidades.',
  'Gere um resumo executivo com código SQL de reprodução.',
];

export const AnalysisWorkspaceView: React.FC = () => {
  const {
    datasets,
    selectedDatasetId,
    setSelectedDatasetId,
    upsertBackendDataset,
    analyses,
    addAnalysis,
    pushToast,
    setSystemStatus,
    setActiveRoute,
  } = usePlatform();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<'ia' | 'sql' | 'python'>('ia');
  const [provider, setProvider] = useState<AIProviderChoice>(readSavedProviderChoice);
  const [activeAnalysisId, setActiveAnalysisId] = useState<string>(analyses[0]?.id ?? '');
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const selectedDataset = datasets.find((d) => d.id === selectedDatasetId) || datasets[0];
  const currentAnalysis =
    analyses.find((a) => a.id === activeAnalysisId) || analyses[0];

  const handleFile = async (file: File) => {
    setUploadError(null);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
      setUploadError('Formato inválido. Envie arquivos CSV, XLSX ou XLS.');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setUploadError('O arquivo excede o limite de 25 MB.');
      return;
    }
    setUploading(true);
    setUploadProgress(10);
    setSystemStatus('processing');
    try {
      const record = await uploadDatasetWithProgress(file, {}, (pct) => setUploadProgress(pct));
      upsertBackendDataset(record);
      pushToast({
        type: 'success',
        title: 'Arquivo processado com Pandas',
        message: `${record.name} · ${formatNumber(record.profile.rowCount)} linhas`,
      });
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Erro ao processar o arquivo enviado.'
      );
    } finally {
      setUploading(false);
      setUploadProgress(0);
      setSystemStatus('online');
    }
  };

  const handleRun = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedDataset) {
      setAnalysisError('Selecione ou importe uma base de dados primeiro.');
      return;
    }
    setLoading(true);
    setAnalysisError(null);
    setSystemStatus('processing');

    const res = await runRealAnalysisRun(prompt, selectedDataset, mode, provider);
    setLoading(false);
    setSystemStatus('online');

    if (!res.ok || !res.data) {
      setAnalysisError(res.error || 'Falha ao executar análise.');
      return;
    }

    addAnalysis(res.data);
    setActiveAnalysisId(res.data.id);
    setPrompt('');
    pushToast({
      type: 'success',
      title: 'Nova análise gerada',
      message: `${res.data.indicators.length} indicadores atualizados`,
    });
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Nova análise"
        icon={<Sparkles className="w-6 h-6" />}
        accent="violet"
        description="Envie uma base de dados, faça perguntas em linguagem natural e acompanhe indicadores, gráficos e histórico no mesmo ambiente."
      />

      {/* Linha superior: Upload + Pergunta para IA */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Upload de arquivos */}
        <Panel className="p-5 lg:col-span-4 flex flex-col justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-ink">Upload rápido de dados</h2>
            <p className="text-xs text-ink-muted mt-1">
              CSV, XLSX ou XLS (até 25 MB · Python/Pandas)
            </p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!uploading) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (uploading) return;
              const f = e.dataTransfer.files?.[0];
              if (f) handleFile(f);
            }}
            onClick={() => !uploading && fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            aria-disabled={uploading}
            aria-label="Enviar arquivo CSV, XLSX ou XLS para análise"
            onKeyDown={(e) => {
              if (!uploading && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`border border-dashed rounded-xl p-5 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-cyan ${
              uploading
                ? 'border-brand-purple/50 bg-brand-purple/[0.06] cursor-wait'
                : isDragging
                ? 'border-brand-blue bg-brand-blue/[0.06] cursor-pointer'
                : 'border-line hover:border-brand-blue/50 bg-surface-inset cursor-pointer'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              disabled={uploading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = '';
              }}
            />
            <Upload className="w-5 h-5 text-brand-blue mx-auto mb-2.5" aria-hidden="true" />
            <p className="text-sm font-medium text-ink">
              {uploading ? `Processando (${uploadProgress}%)…` : 'Arraste um arquivo ou clique'}
            </p>
            <p className="text-xs text-ink-subtle mt-1">
              {uploading
                ? 'Interpretando colunas, nulos e duplicidades'
                : 'Processamento real com Python e Pandas'}
            </p>
            {uploading && (
              <div
                role="progressbar"
                aria-label="Progresso do processamento do arquivo"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={uploadProgress}
                className="mt-3 w-full h-1.5 rounded-full bg-fill-hover overflow-hidden"
              >
                <div
                  className="h-full rounded-full bg-brand-blue transition-[width] duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            )}
          </div>

          {uploadError && (
            <ErrorBanner message={uploadError} onDismiss={() => setUploadError(null)} />
          )}

          {selectedDataset && (
            <div className="pt-3 border-t border-line flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2 text-ink-muted min-w-0">
                <FileSpreadsheet className="w-4 h-4 text-brand-purple shrink-0" />
                <span className="truncate text-ink font-medium">
                  {selectedDataset.name}
                </span>
              </span>
              <span className="text-ink-subtle tabular-nums shrink-0">
                {formatNumber(selectedDataset.rowCount)} linhas
              </span>
            </div>
          )}
        </Panel>

        {/* Campo de perguntas para IA */}
        <Panel className="p-5 lg:col-span-8 flex flex-col justify-between">
          <form onSubmit={handleRun} className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink">Pergunta para a IA</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Escolha a base ativa e o formato de saída desejado
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {datasets.length > 0 ? (
                  <select
                    aria-label="Selecionar base de dados"
                    value={selectedDatasetId}
                    onChange={(e) => setSelectedDatasetId(e.target.value)}
                    className="h-11 sm:h-9 w-full sm:w-auto max-w-[210px] px-3 rounded-lg bg-surface-inset border border-line text-xs text-ink focus:outline-none focus:border-brand-blue"
                  >
                    {datasets.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveRoute('import')}
                    className="inline-flex items-center gap-1.5 h-11 sm:h-9 px-3 rounded-lg bg-surface-inset border border-line hover:border-brand-cyan/45 text-xs font-medium text-ink-muted hover:text-ink transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-brand-purple" aria-hidden="true" />
                    <span>Nenhuma base — importar dados</span>
                  </button>
                )}
                <div
                  role="group"
                  aria-label="Formato de saída"
                  className="flex items-center p-0.5 rounded-lg bg-surface-inset border border-line"
                >
                  {(['ia', 'sql', 'python'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={mode === m}
                      onClick={() => setMode(m)}
                      className={`inline-flex items-center justify-center min-h-[44px] sm:min-h-0 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer uppercase ${
                        mode === m
                          ? 'bg-card text-ink'
                          : 'text-ink-subtle hover:text-ink'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {analysisError && (
              <ErrorBanner
                message={analysisError}
                onDismiss={() => setAnalysisError(null)}
                onRetry={handleRun}
              />
            )}

            <AIProviderSelector
              id="workspace-ai-provider"
              value={provider}
              onChange={setProvider}
              disabled={loading}
            />

            <div className="relative">
              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    handleRun();
                  }
                }}
                placeholder="Ex.: Identifique os meses com maior crescimento e gere a consulta SQL correspondente…"
                aria-label="Descreva a análise ou pergunta que a IA deve responder"
                className="w-full p-3.5 pr-32 rounded-xl bg-surface-inset border border-line text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue resize-none leading-relaxed"
              />
              <div className="absolute right-3 bottom-3">
                <Button type="submit" size="sm" loading={loading}>
                  <Send className="w-3.5 h-3.5" />
                  <span>Analisar</span>
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setPrompt(q)}
                  className="text-xs px-2.5 py-1.5 rounded-lg bg-fill-subtle hover:bg-fill-hover border border-line text-ink-muted hover:text-ink transition-colors cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </form>
        </Panel>
      </div>

      {/* Área principal: Resultado + Histórico */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Resultado ativo */}
        <div className="xl:col-span-8 space-y-4">
          {loading ? (
            <Panel className="p-6 space-y-5">
              <div className="flex items-center gap-2 text-sm text-brand-blue">
                <Sparkles className="w-4 h-4 animate-pulse" />
                <span>Processando indicadores e visualizações…</span>
              </div>
              <SkeletonLine className="h-6 w-2/3" />
              <SkeletonLine className="h-4 w-full" />
              <SkeletonLine className="h-4 w-5/6" />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                {[1, 2, 3, 4].map((i) => (
                  <SkeletonLine key={i} className="h-20 w-full rounded-lg" />
                ))}
              </div>
              <SkeletonLine className="h-64 w-full rounded-lg" />
            </Panel>
          ) : currentAnalysis ? (
            <Panel className="p-5 sm:p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-line pb-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    <span>{currentAnalysis.datasetName}</span>
                    <span className="text-ink-subtle" aria-hidden="true">·</span>
                    <span className="uppercase">{currentAnalysis.mode}</span>
                    {currentAnalysis.provider && (
                      <>
                        <span className="text-ink-subtle" aria-hidden="true">·</span>
                        <span className="text-brand-blue font-medium">
                          {currentAnalysis.provider in AI_PROVIDER_LABELS
                            ? AI_PROVIDER_LABELS[currentAnalysis.provider as AIProviderId]
                            : currentAnalysis.provider}
                        </span>
                      </>
                    )}
                    <span className="text-ink-subtle" aria-hidden="true">·</span>
                    <span className="tabular-nums">{currentAnalysis.durationMs} ms</span>
                  </div>
                  <h2 className="mt-1 text-xl font-semibold text-ink">
                    {currentAnalysis.title}
                  </h2>
                </div>
                <span className="text-xs text-ink-subtle tabular-nums whitespace-nowrap shrink-0">
                  {formatRelativeTime(currentAnalysis.createdAt)}
                </span>
              </div>

              {/* Indicadores */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {currentAnalysis.indicators.map((ind) => (
                  <div
                    key={ind.label}
                    className="p-3.5 rounded-lg bg-surface-inset border border-line"
                  >
                    <p className="text-[11px] text-ink-muted truncate">{ind.label}</p>
                    <p className="mt-1.5 font-display text-lg font-semibold text-ink tabular-nums">
                      {ind.value}
                    </p>
                    {ind.delta && (
                      <p className="mt-0.5 text-[11px] text-brand-blue tabular-nums">
                        {ind.delta}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* Resumo executivo */}
              <div>
                <h3 className="text-sm font-semibold text-ink mb-2">Resumo analítico</h3>
                <p className="text-sm text-ink-muted leading-relaxed">
                  {currentAnalysis.summary}
                </p>
                <ul className="mt-3 space-y-1.5 text-sm text-ink-muted list-disc list-inside">
                  {currentAnalysis.findings.map((f, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {f}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Gráfico */}
              <div className="pt-2 border-t border-line">
                <h3 className="text-sm font-semibold text-ink mb-4">
                  {currentAnalysis.chartTitle}
                </h3>
                {currentAnalysis.chartType === 'bar' ? (
                  <AnalyticsBarChart
                    data={currentAnalysis.chartData}
                    primaryLabel={currentAnalysis.chartSeriesLabels.primary}
                    secondaryLabel={currentAnalysis.chartSeriesLabels.secondary}
                    height={260}
                  />
                ) : currentAnalysis.chartType === 'pie' ? (
                  <AnalyticsPieChart data={currentAnalysis.chartData} height={260} />
                ) : (
                  <AnalyticsAreaChart
                    data={currentAnalysis.chartData}
                    primaryLabel={currentAnalysis.chartSeriesLabels.primary}
                    secondaryLabel={currentAnalysis.chartSeriesLabels.secondary}
                    height={260}
                  />
                )}
              </div>

              {/* Snippet de código gerado */}
              {currentAnalysis.codeSnippet && (
                <CodeBlock
                  code={currentAnalysis.codeSnippet.code}
                  language={currentAnalysis.codeSnippet.language}
                  title={
                    currentAnalysis.codeSnippet.language === 'sql'
                      ? 'Consulta SQL equivalente'
                      : 'Script Python equivalente'
                  }
                />
              )}
            </Panel>
          ) : null}
        </div>

        {/* Histórico lateral de análises */}
        <Panel className="xl:col-span-4 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-line">
            <h2 className="text-sm font-semibold text-ink">Histórico de análises</h2>
            <p className="text-xs text-ink-subtle mt-0.5 tabular-nums">
              {analyses.length} execuções salvas
            </p>
          </div>
          {analyses.length === 0 ? (
            <div className="px-4 py-8 text-center space-y-1.5">
              <p className="text-sm font-medium text-ink">
                Nenhuma análise executada ainda
              </p>
              <p className="text-xs text-ink-muted leading-relaxed max-w-xs mx-auto">
                Importe uma base ou envie uma pergunta ao lado para ver os indicadores,
                gráficos e o histórico aqui.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-line max-h-[580px] overflow-y-auto">
              {analyses.map((item) => {
              const selected = item.id === currentAnalysis?.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setActiveAnalysisId(item.id)}
                  className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-brand-blue/[0.07]'
                      : 'hover:bg-fill-subtle'
                  }`}
                >
                  <p className="text-sm font-medium text-ink line-clamp-1">
                    {item.title}
                  </p>
                  <p className="mt-1 text-xs text-ink-muted line-clamp-2">
                    {item.prompt}
                  </p>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-ink-subtle">
                    <span className="truncate">{item.datasetName}</span>
                    <span className="tabular-nums shrink-0 ml-2">
                      {formatRelativeTime(item.createdAt)}
                    </span>
                  </div>
                </button>
              );
            })}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};
