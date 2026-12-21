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
  } = usePlatform();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<'ia' | 'sql' | 'python'>('ia');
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

    const res = await runRealAnalysisRun(prompt, selectedDataset, mode);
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
        title="Área de trabalho"
        description="Envie uma base de dados, faça perguntas em linguagem natural e acompanhe indicadores, gráficos e histórico no mesmo ambiente."
      />

      {/* Linha superior: Upload + Pergunta para IA */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Upload de arquivos */}
        <Panel className="p-5 lg:col-span-4 flex flex-col justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-white">Upload rápido de dados</h2>
            <p className="text-xs text-[#A0A5B0] mt-1">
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
            onKeyDown={(e) => {
              if (!uploading && (e.key === 'Enter' || e.key === ' ')) fileInputRef.current?.click();
            }}
            className={`border border-dashed rounded-xl p-5 text-center transition-colors ${
              uploading
                ? 'border-[#7C5CFF]/50 bg-[#7C5CFF]/[0.06] cursor-wait'
                : isDragging
                ? 'border-[#00E5FF] bg-[#00E5FF]/[0.06] cursor-pointer'
                : 'border-white/[0.14] hover:border-[#00E5FF]/50 bg-[#0C0E15] cursor-pointer'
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
            <Upload className="w-5 h-5 text-[#00E5FF] mx-auto mb-2.5" />
            <p className="text-sm font-medium text-white">
              {uploading ? `Processando (${uploadProgress}%)...` : 'Arraste um arquivo ou clique'}
            </p>
            <p className="text-xs text-[#6E7484] mt-1">
              {uploading
                ? 'Interpretando colunas, nulos e duplicidades'
                : 'Processamento real com Python e Pandas'}
            </p>
            {uploading && (
              <div className="mt-3 w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#00E5FF] transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            )}
          </div>

          {uploadError && (
            <ErrorBanner message={uploadError} onDismiss={() => setUploadError(null)} />
          )}

          {selectedDataset && (
            <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2 text-[#A0A5B0] min-w-0">
                <FileSpreadsheet className="w-4 h-4 text-[#7C5CFF] shrink-0" />
                <span className="truncate text-white font-medium">
                  {selectedDataset.name}
                </span>
              </span>
              <span className="text-[#6E7484] tabular-nums shrink-0">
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
                <h2 className="text-sm font-semibold text-white">Pergunta para a IA</h2>
                <p className="text-xs text-[#A0A5B0] mt-0.5">
                  Escolha a base ativa e o formato de saída desejado
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Selecionar base de dados"
                  value={selectedDatasetId}
                  onChange={(e) => setSelectedDatasetId(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF] max-w-[210px]"
                >
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <div className="flex items-center p-0.5 rounded-lg bg-[#0A0B10] border border-white/[0.08]">
                  {(['ia', 'sql', 'python'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer uppercase ${
                        mode === m
                          ? 'bg-[#1C2030] text-white'
                          : 'text-[#6E7484] hover:text-white'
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
                placeholder="Ex.: Identifique os meses com maior crescimento e gere a consulta SQL correspondente..."
                className="w-full p-3.5 pr-32 rounded-xl bg-[#0A0B10] border border-white/[0.1] text-sm text-white placeholder:text-[#6E7484] focus:outline-none focus:border-[#00E5FF] resize-none leading-relaxed"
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
                  className="text-xs px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] text-[#A0A5B0] hover:text-white transition-colors cursor-pointer"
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
              <div className="flex items-center gap-2 text-sm text-[#00E5FF]">
                <Sparkles className="w-4 h-4 animate-pulse" />
                <span>Processando indicadores e visualizações...</span>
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
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-[#A0A5B0]">
                    <span>{currentAnalysis.datasetName}</span>
                    <span className="text-[#6E7484]" aria-hidden="true">·</span>
                    <span className="uppercase">{currentAnalysis.mode}</span>
                    <span className="text-[#6E7484]" aria-hidden="true">·</span>
                    <span className="tabular-nums">{currentAnalysis.durationMs} ms</span>
                  </div>
                  <h2 className="mt-1 text-xl font-semibold text-white">
                    {currentAnalysis.title}
                  </h2>
                </div>
                <span className="text-xs text-[#6E7484] tabular-nums whitespace-nowrap shrink-0">
                  {formatRelativeTime(currentAnalysis.createdAt)}
                </span>
              </div>

              {/* Indicadores */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {currentAnalysis.indicators.map((ind) => (
                  <div
                    key={ind.label}
                    className="p-3.5 rounded-lg bg-[#0D0F17] border border-white/[0.06]"
                  >
                    <p className="text-[11px] text-[#A0A5B0] truncate">{ind.label}</p>
                    <p className="mt-1.5 font-display text-lg font-semibold text-white tabular-nums">
                      {ind.value}
                    </p>
                    {ind.delta && (
                      <p className="mt-0.5 text-[11px] text-[#00E5FF] tabular-nums">
                        {ind.delta}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* Resumo executivo */}
              <div>
                <h3 className="text-sm font-semibold text-white mb-2">Resumo analítico</h3>
                <p className="text-sm text-[#C7CBD4] leading-relaxed">
                  {currentAnalysis.summary}
                </p>
                <ul className="mt-3 space-y-1.5 text-sm text-[#A0A5B0] list-disc list-inside">
                  {currentAnalysis.findings.map((f, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {f}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Gráfico */}
              <div className="pt-2 border-t border-white/[0.08]">
                <h3 className="text-sm font-semibold text-white mb-4">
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
          <div className="px-4 py-3.5 border-b border-white/[0.08]">
            <h2 className="text-sm font-semibold text-white">Histórico de análises</h2>
            <p className="text-xs text-[#6E7484] mt-0.5 tabular-nums">
              {analyses.length} execuções salvas
            </p>
          </div>
          <div className="divide-y divide-white/[0.06] max-h-[580px] overflow-y-auto">
            {analyses.map((item) => {
              const selected = item.id === currentAnalysis?.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveAnalysisId(item.id)}
                  className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#00E5FF]/[0.07]'
                      : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <p className="text-sm font-medium text-white line-clamp-1">
                    {item.title}
                  </p>
                  <p className="mt-1 text-xs text-[#A0A5B0] line-clamp-2">
                    {item.prompt}
                  </p>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-[#6E7484]">
                    <span className="truncate">{item.datasetName}</span>
                    <span className="tabular-nums shrink-0 ml-2">
                      {formatRelativeTime(item.createdAt)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </Panel>
      </div>
    </div>
  );
};
