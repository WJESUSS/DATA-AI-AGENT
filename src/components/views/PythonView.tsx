import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Download,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import {
  deletePythonHistoryItem,
  executePythonInSandbox,
  fetchPythonHistory,
  generatePythonCodeWithAi,
  validatePythonCode,
} from '../../services/pythonApi';
import { PythonLabRunRecord } from '../../types/platform';
import {
  downloadTextFile,
  formatNumber,
  formatRelativeTime,
  rowsToCsv,
} from '../../utils/formatters';
import {
  Button,
  CodeBlock,
  ErrorBanner,
  Panel,
  SectionHeader,
} from '../ui/Primitives';
import {
  AnalyticsAreaChart,
  AnalyticsBarChart,
  AnalyticsPieChart,
} from '../charts/AnalyticsCharts';

interface TemplateDef {
  id: string;
  label: string;
  build: (numCol: string, catCol: string, dateCol: string) => string;
}

const ANALYSIS_TEMPLATES: TemplateDef[] = [
  {
    id: 'stats',
    label: 'Estatísticas completas',
    build: (numCol) => `# Média, mediana, moda, soma, contagem, desvio padrão e variância
serie = pd.to_numeric(df['${numCol}'], errors='coerce').dropna()

if len(serie) == 0:
    print("A coluna '${numCol}' não possui valores numéricos válidos.")
else:
    arr = serie.to_numpy(dtype=float)
    moda = stats.mode(arr, keepdims=True)
    resumo = pd.DataFrame({
        'Métrica': ['Contagem', 'Soma', 'Média', 'Mediana', 'Moda', 'Desvio padrão', 'Variância', 'Mínimo', 'Máximo'],
        'Valor': [
            len(arr),
            round(float(np.sum(arr)), 4),
            round(float(np.mean(arr)), 4),
            round(float(np.median(arr)), 4),
            round(float(moda.mode[0]), 4),
            round(float(np.std(arr, ddof=1)), 4) if len(arr) > 1 else 0.0,
            round(float(np.var(arr, ddof=1)), 4) if len(arr) > 1 else 0.0,
            round(float(np.min(arr)), 4),
            round(float(np.max(arr)), 4),
        ]
    })
    result_metric('Média', float(np.mean(arr)))
    result_metric('Mediana', float(np.median(arr)))
    result_metric('Desvio padrão', float(np.std(arr, ddof=1)) if len(arr) > 1 else 0.0)
    result_metric('Soma', float(np.sum(arr)))
    result_table(resumo, title='Estatísticas de ${numCol}')
    print(resumo.to_string(index=False))`,
  },
  {
    id: 'eda',
    label: 'Exploratória (EDA)',
    build: () => `# Análise exploratória completa da base carregada
print(f"Dimensões: {df.shape[0]} linhas x {df.shape[1]} colunas")
print(f"Duplicidades: {int(df.duplicated().sum())}")
print(f"Total de nulos: {int(df.isna().sum().sum())}")

perfil = pd.DataFrame({
    'Coluna': df.columns,
    'Tipo': [str(t) for t in df.dtypes],
    'Nulos': [int(df[c].isna().sum()) for c in df.columns],
    'Únicos': [int(df[c].nunique(dropna=True)) for c in df.columns],
})
result_metric('Registros', int(len(df)))
result_metric('Colunas', int(len(df.columns)))
result_metric('Duplicidades', int(df.duplicated().sum()))
result_metric('Nulos totais', int(df.isna().sum().sum()))
result_table(perfil, title='Perfil das colunas')
result_table(df.head(15), title='Primeiras 15 linhas')`,
  },
  {
    id: 'corr',
    label: 'Correlação (SciPy)',
    build: () => `# Correlação de Pearson e p-valor (SciPy) entre colunas numéricas
num_df = df.apply(lambda s: pd.to_numeric(s, errors='coerce')).dropna(axis=1, how='all')
num_cols = [c for c in num_df.columns if num_df[c].dropna().nunique() > 1]

if len(num_cols) < 2:
    print("São necessárias pelo menos 2 colunas numéricas com variação.")
else:
    pares = []
    for i in range(len(num_cols)):
        for j in range(i + 1, len(num_cols)):
            sub = num_df[[num_cols[i], num_cols[j]]].dropna()
            if len(sub) >= 3:
                r, p = stats.pearsonr(sub[num_cols[i]], sub[num_cols[j]])
                pares.append({'Coluna A': num_cols[i], 'Coluna B': num_cols[j], 'Pearson (r)': round(float(r), 4), 'p-valor': round(float(p), 6), 'n': int(len(sub))})
    tabela = pd.DataFrame(pares).sort_values('Pearson (r)', key=abs, ascending=False)
    result_table(tabela, title='Pares de correlação (Pearson / SciPy)')
    print(tabela.to_string(index=False))`,
  },
  {
    id: 'groupby',
    label: 'Agrupamentos',
    build: (numCol, catCol) => `# Agrupamento e comparação por categoria
trabalho = df.copy()
trabalho['_metrica'] = pd.to_numeric(trabalho['${numCol}'], errors='coerce')
agrupado = trabalho.groupby('${catCol}', dropna=False)['_metrica'].agg(
    contagem='count', soma='sum', media='mean', mediana='median', desvio='std'
).reset_index().sort_values('soma', ascending=False).head(12)

result_table(agrupado, title='${numCol} agrupado por ${catCol}')
result_chart(agrupado.head(10), x='${catCol}', y='soma', chart_type='bar', title='Soma de ${numCol} por ${catCol}')
print(agrupado.to_string(index=False))`,
  },
  {
    id: 'trend',
    label: 'Temporal & Tendência',
    build: (numCol, _catCol, dateCol) => `# Série temporal e identificação de tendência linear (SciPy)
tmp = df.copy()
tmp['_dt'] = pd.to_datetime(tmp['${dateCol}'], errors='coerce', dayfirst=True)
tmp['_val'] = pd.to_numeric(tmp['${numCol}'], errors='coerce')
tmp = tmp.dropna(subset=['_dt', '_val'])

if len(tmp) < 2:
    print("Dados insuficientes para análise temporal em '${dateCol}'.")
else:
    tmp['periodo'] = tmp['_dt'].dt.strftime('%Y-%m')
    serie = tmp.groupby('periodo')['_val'].sum().reset_index().sort_values('periodo')
    x = np.arange(len(serie), dtype=float)
    y = serie['_val'].to_numpy(dtype=float)
    if len(serie) >= 2:
        reg = stats.linregress(x, y)
        direcao = 'Crescimento' if reg.slope > 0 else ('Queda' if reg.slope < 0 else 'Estabilidade')
        result_metric('Tendência', direcao)
        result_metric('Inclinação/período', round(float(reg.slope), 2))
        result_metric('R²', round(float(reg.rvalue ** 2), 4))
        result_metric('p-valor', round(float(reg.pvalue), 6))
        print(f"Tendência: {direcao} | slope={reg.slope:.2f} | R²={reg.rvalue**2:.4f} | p={reg.pvalue:.6f}")
    result_table(serie, title='Evolução mensal — ${numCol}')
    result_chart(serie, x='periodo', y='_val', chart_type='area', title='Série temporal: ${numCol}')`,
  },
  {
    id: 'anomalies',
    label: 'Anomalias (IQR / Z-score)',
    build: (numCol) => `# Detecção real de anomalias via IQR e Z-score (SciPy)
serie = pd.to_numeric(df['${numCol}'], errors='coerce')
valida = serie.dropna()

if len(valida) < 4:
    print("Dados insuficientes para detectar anomalias.")
else:
    q1, q3 = np.percentile(valida, [25, 75])
    iqr = q3 - q1
    lim_inf, lim_sup = q1 - 1.5 * iqr, q3 + 1.5 * iqr
    z = np.abs(stats.zscore(valida, ddof=1)) if valida.std(ddof=1) > 0 else np.zeros(len(valida))

    mask_iqr = (valida < lim_inf) | (valida > lim_sup)
    mask_z = z > 3.0
    anomalias = df.loc[valida[mask_iqr | mask_z].index].copy()
    anomalias['z_score'] = np.round(z[mask_iqr | mask_z], 3)

    result_metric('Anomalias IQR', int(mask_iqr.sum()))
    result_metric('Anomalias Z-score', int(mask_z.sum()))
    result_metric('Limite inferior', round(float(lim_inf), 2))
    result_metric('Limite superior', round(float(lim_sup), 2))
    print(f"IQR bounds: [{lim_inf:.2f}, {lim_sup:.2f}] | IQR={int(mask_iqr.sum())} | Z>3={int(mask_z.sum())}")
    result_table(anomalias.head(30), title='Registros anômalos detectados (${numCol})')`,
  },
];

export const PythonView: React.FC = () => {
  const {
    backendDatasets,
    activeExplorerDatasetId,
    setActiveExplorerDatasetId,
    setActiveRoute,
    logActivity,
    pushToast,
    setSystemStatus,
  } = usePlatform();

  const [selectedDsId, setSelectedDsId] = useState<string>(
    activeExplorerDatasetId || backendDatasets[0]?.id || ''
  );
  const [title, setTitle] = useState('Análise estatística no sandbox');
  const [code, setCode] = useState<string>(
    `# Sandbox isolado Python — Pandas, NumPy, SciPy e statistics
print(f"Pandas {pd.__version__} | NumPy {np.__version__} | SciPy {scipy.__version__}")
print(f"Linhas carregadas em df: {len(df)} | Colunas: {len(df.columns)}")
if len(df) > 0:
    perfil = pd.DataFrame({
        'Coluna': df.columns,
        'Tipo': [str(t) for t in df.dtypes],
        'Nulos': [int(df[c].isna().sum()) for c in df.columns],
        'Únicos': [int(df[c].nunique(dropna=True)) for c in df.columns],
    })
    result_table(perfil, title='Estrutura da base carregada')`
  );
  const [timeoutSec, setTimeoutSec] = useState<number>(8);

  const [aiPrompt, setAiPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [lastAiCode, setLastAiCode] = useState<string | null>(null);
  const [lastAiExplanation, setLastAiExplanation] = useState<string | null>(null);
  const [showAiCodePanel, setShowAiCodePanel] = useState(false);

  const [validating, setValidating] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [history, setHistory] = useState<PythonLabRunRecord[]>([]);
  const [activeRun, setActiveRun] = useState<PythonLabRunRecord | null>(null);

  const activeDataset = useMemo(
    () => backendDatasets.find((d) => d.id === selectedDsId) || backendDatasets[0],
    [backendDatasets, selectedDsId]
  );

  const sampleCols = useMemo(() => {
    const cols = activeDataset?.profile.columns || [];
    const numCol =
      cols.find((c) => ['integer', 'float', 'number'].includes(c.type))?.name ||
      cols[0]?.name ||
      'valor';
    const catCol =
      cols.find((c) => c.type === 'string')?.name || cols[0]?.name || 'categoria';
    const dateCol =
      cols.find((c) => c.type === 'datetime' || c.type === 'date')?.name ||
      cols[0]?.name ||
      'data';
    return { numCol, catCol, dateCol };
  }, [activeDataset]);

  const loadHistory = useCallback(async () => {
    try {
      const list = await fetchPythonHistory();
      setHistory(list);
      setActiveRun((prev) => prev || list[0] || null);
    } catch {
      // ignora em boot
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (!selectedDsId && backendDatasets.length > 0) {
      setSelectedDsId(activeExplorerDatasetId || backendDatasets[0].id);
    }
  }, [backendDatasets, activeExplorerDatasetId, selectedDsId]);

  const handleApplyTemplate = (tpl: TemplateDef) => {
    setTitle(tpl.label);
    setCode(tpl.build(sampleCols.numCol, sampleCols.catCol, sampleCols.dateCol));
    setError(null);
  };

  const handleGenerateWithAi = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = aiPrompt.trim();
    if (!prompt) {
      setError('Descreva em português a análise Python desejada.');
      return;
    }
    setGenerating(true);
    setError(null);
    setSystemStatus('processing');
    try {
      const gen = await generatePythonCodeWithAi({
        prompt,
        datasetId: activeDataset?.id,
      });
      setTitle(gen.title || 'Análise gerada pela IA');
      setCode(gen.code);
      setLastAiCode(gen.code);
      setLastAiExplanation(
        gen.warning ? `${gen.warning}\n\n${gen.explanation}` : gen.explanation
      );
      setShowAiCodePanel(true);
      pushToast({
        type: 'success',
        title: 'Código Python gerado pela IA',
        message: `Bibliotecas: ${gen.librariesUsed.join(', ') || 'pandas'}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar código Python.');
    } finally {
      setGenerating(false);
      setSystemStatus('online');
    }
  };

  const handleValidate = async () => {
    setValidating(true);
    setError(null);
    try {
      const res = await validatePythonCode(code);
      if (res.valid) {
        pushToast({
          type: 'success',
          title: 'Código aprovado na auditoria',
          message: 'Nenhuma importação ou operação proibida detectada.',
        });
      } else {
        setError(`Bloqueio de segurança: ${res.violations.join(' ')}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na validação.');
    } finally {
      setValidating(false);
    }
  };

  const handleExecute = async () => {
    if (!code.trim()) {
      setError('Digite o código Python antes de executar.');
      return;
    }
    setRunning(true);
    setError(null);
    setSystemStatus('processing');
    try {
      const run = await executePythonInSandbox({
        title: title.trim() || 'Execução Python',
        code,
        datasetId: activeDataset?.id,
        timeoutSec,
        aiGenerated: Boolean(lastAiCode && code.trim() === lastAiCode.trim()),
        aiExplanation:
          lastAiCode && code.trim() === lastAiCode.trim()
            ? lastAiExplanation || undefined
            : undefined,
      });
      setActiveRun(run);
      setHistory((prev) => [run, ...prev.filter((h) => h.id !== run.id)]);
      if (run.status === 'completed') {
        logActivity({
          type: 'python',
          title: `Laboratório Python: ${run.title}`,
          description: `${run.datasetName ? run.datasetName + ' · ' : ''}${run.executionMs} ms`,
          route: 'python',
        });
        pushToast({
          type: 'success',
          title: 'Execução real concluída',
          message: `${run.executionMs} ms no sandbox isolado.`,
        });
      } else {
        setError(run.error || 'Execução encerrada com erro.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao executar código Python.');
    } finally {
      setRunning(false);
      setSystemStatus('online');
    }
  };

  const handleDeleteHistory = async (id: string) => {
    try {
      await deletePythonHistoryItem(id);
      setHistory((prev) => {
        const next = prev.filter((r) => r.id !== id);
        if (activeRun?.id === id) setActiveRun(next[0] || null);
        return next;
      });
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Laboratório Python"
        description="Ambiente real e isolado com Pandas, NumPy, SciPy e statistics. Executa análises sobre suas bases importadas com limites de tempo, memória, escrita em disco e rede bloqueada."
        action={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={handleValidate} loading={validating}>
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Validar</span>
            </Button>
            <Button size="sm" loading={running} onClick={handleExecute}>
              <Play className="w-3.5 h-3.5" />
              <span>Executar</span>
            </Button>
          </div>
        }
      />

      {backendDatasets.length === 0 && (
        <Panel className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-[#7C5CFF]/30 bg-[#121220]">
          <p className="text-xs text-[#D7DBE3] leading-relaxed">
            Nenhuma base importada na sessão — a variável <code className="text-[#00E5FF]">df</code> está vazia. Importe um CSV, XLSX ou XLS para executar análises sobre seus dados reais.
          </p>
          <Button size="sm" onClick={() => setActiveRoute('import')}>
            <Upload className="w-3.5 h-3.5" />
            <span>Importar dados</span>
          </Button>
        </Panel>
      )}

      {/* Barra de IA + seleção de base e modelos prontos */}
      <Panel className="p-4 space-y-3">
        <form onSubmit={handleGenerateWithAi} className="flex flex-col lg:flex-row gap-2.5">
          <select
            value={selectedDsId}
            onChange={(e) => {
              setSelectedDsId(e.target.value);
              setActiveExplorerDatasetId(e.target.value);
            }}
            disabled={backendDatasets.length === 0}
            aria-label="Base carregada em df"
            className="h-9 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF] lg:w-[220px] shrink-0 disabled:opacity-50"
          >
            {backendDatasets.length === 0 ? (
              <option value="">Sem base (df vazio)</option>
            ) : (
              backendDatasets.map((d) => (
                <option key={d.id} value={d.id}>
                  df = {d.name} ({formatNumber(d.profile.rowCount)})
                </option>
              ))
            )}
          </select>
          <input
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="Peça código Python com IA: ex. 'Calcule variância, moda e anomalias Z-score da coluna valor'"
            className="flex-1 h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white placeholder:text-[#6E7484] focus:outline-none focus:border-[#7C5CFF]"
          />
          <Button variant="secondary" size="sm" type="submit" loading={generating} className="h-9">
            <Sparkles className="w-3.5 h-3.5 text-[#7C5CFF]" />
            <span>Gerar código com IA</span>
          </Button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.06]">
          <span className="text-[11px] text-[#6E7484] mr-1">Modelos reais:</span>
          {ANALYSIS_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => handleApplyTemplate(tpl)}
              className="px-2.5 py-1 rounded-md bg-[#0A0B10] border border-white/[0.08] hover:border-[#00E5FF]/40 text-[11px] text-[#C7CCD6] hover:text-white transition-colors cursor-pointer"
            >
              {tpl.label}
            </button>
          ))}
        </div>
      </Panel>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Coluna esquerda: Histórico salvo no servidor */}
        <Panel className="xl:col-span-3 overflow-hidden">
          <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
            <p className="text-xs font-semibold text-white">Histórico de execuções</p>
            <span className="text-[11px] text-[#6E7484] tabular-nums">{history.length}</span>
          </div>
          <div className="max-h-[680px] overflow-y-auto divide-y divide-white/[0.05]">
            {history.length === 0 ? (
              <p className="p-4 text-xs text-[#6E7484] leading-relaxed">
                Cada execução real no sandbox é salva aqui com código, saída, tabelas e tempo.
              </p>
            ) : (
              history.map((item) => {
                const isActive = activeRun?.id === item.id;
                return (
                  <div
                    key={item.id}
                    className={`group px-3.5 py-3 flex items-start justify-between gap-2 transition-colors ${
                      isActive ? 'bg-[#00E5FF]/[0.08]' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveRun(item);
                        setCode(item.code);
                        setTitle(item.title);
                        if (item.aiGenerated) {
                          setLastAiCode(item.code);
                          setLastAiExplanation(item.aiExplanation || null);
                        }
                      }}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <p className="text-xs font-medium text-white truncate">{item.title}</p>
                      <p className="mt-0.5 text-[10.5px] text-[#6E7484] tabular-nums">
                        <span
                          className={
                            item.status === 'completed'
                              ? 'text-emerald-400'
                              : item.status === 'blocked'
                              ? 'text-amber-300'
                              : 'text-rose-400'
                          }
                        >
                          {item.status === 'completed'
                            ? 'OK'
                            : item.status === 'blocked'
                            ? 'Bloqueado'
                            : 'Erro'}
                        </span>
                        {' · '}
                        {item.executionMs} ms
                        {item.aiGenerated ? ' · IA' : ''}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-[#6E7484]">
                        {formatRelativeTime(item.executedAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteHistory(item.id)}
                      aria-label="Excluir execução"
                      className="opacity-0 group-hover:opacity-100 p-1 text-[#6E7484] hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </Panel>

        {/* Coluna direita: Editor + Painel IA + Saída real */}
        <div className="xl:col-span-9 space-y-4 min-w-0">
          <Panel className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-white/[0.08] bg-[#0D0F17]">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                aria-label="Título do script Python"
                className="bg-transparent text-xs font-semibold text-white focus:outline-none flex-1 min-w-[160px]"
              />
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#A0A5B0]">
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Sandbox sem rede / sem escrita em disco
                </span>
                <label className="flex items-center gap-1.5 text-[#6E7484]">
                  Timeout:
                  <select
                    value={timeoutSec}
                    onChange={(e) => setTimeoutSec(Number(e.target.value))}
                    className="h-7 px-1.5 rounded bg-[#0A0B10] border border-white/[0.1] text-xs text-white tabular-nums"
                  >
                    <option value={4}>4s</option>
                    <option value={8}>8s</option>
                    <option value={12}>12s</option>
                  </select>
                </label>
                {lastAiCode && (
                  <button
                    type="button"
                    onClick={() => setShowAiCodePanel((v) => !v)}
                    className="inline-flex items-center gap-1 text-[#00E5FF] hover:text-white cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>{showAiCodePanel ? 'Ocultar código da IA' : 'Ver código da IA'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCode('')}
                  className="inline-flex items-center gap-1 text-[#6E7484] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Limpar
                </button>
              </div>
            </div>
            <textarea
              rows={12}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              spellCheck={false}
              className="w-full p-4 bg-[#090A0F] font-mono text-[12.5px] leading-relaxed text-[#E4E7EE] focus:outline-none resize-y"
              placeholder="# Use df, pd, np, stats (scipy.stats), statistics, result_table(), result_chart(), result_metric()"
            />
          </Panel>

          {/* Visualizador dedicado do código gerado pela IA */}
          {showAiCodePanel && lastAiCode && (
            <Panel className="p-4 space-y-3 border-[#7C5CFF]/30">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#7C5CFF]" />
                  Código gerado pela IA
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAiCodePanel(false)}
                  className="text-xs text-[#6E7484] hover:text-white cursor-pointer"
                >
                  Fechar
                </button>
              </div>
              {lastAiExplanation && (
                <p className="text-xs text-[#C7CCD6] leading-relaxed whitespace-pre-line">
                  {lastAiExplanation}
                </p>
              )}
              <CodeBlock title="Script sugerido pela IA" language="python" code={lastAiCode} />
            </Panel>
          )}

          {error && <ErrorBanner message={error} onDismiss={() => setError(null)} onRetry={handleExecute} />}

          {/* Resultado real da execução */}
          {activeRun && (
            <Panel className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
                  {activeRun.status === 'completed' ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                      <CheckCircle2 className="w-4 h-4" />
                      Execução concluída
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-rose-400 font-medium">
                      <AlertTriangle className="w-4 h-4" />
                      {activeRun.status === 'blocked' ? 'Bloqueado pelo sandbox' : 'Erro na execução'}
                    </span>
                  )}
                  <span className="text-[#A0A5B0]">{activeRun.executionMs} ms</span>
                  {activeRun.datasetName && (
                    <span className="text-[#6E7484]">Base: {activeRun.datasetName}</span>
                  )}
                  {activeRun.versions && (
                    <span className="text-[#6E7484]">
                      pandas {activeRun.versions.pandas} · numpy {activeRun.versions.numpy} · scipy{' '}
                      {activeRun.versions.scipy}
                    </span>
                  )}
                </div>
                {activeRun.limits && (
                  <span className="text-[11px] text-[#6E7484] tabular-nums">
                    Limites: {activeRun.limits.timeoutSec}s · {activeRun.limits.maxMemoryMb} MB
                  </span>
                )}
              </div>

              {activeRun.securityViolations && activeRun.securityViolations.length > 0 && (
                <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/25 space-y-1">
                  <p className="text-xs font-semibold text-amber-200">
                    Violações detectadas pela auditoria do sandbox
                  </p>
                  {activeRun.securityViolations.map((v, i) => (
                    <p key={i} className="text-xs text-amber-100/90 font-mono">
                      • {v}
                    </p>
                  ))}
                </div>
              )}

              {activeRun.metrics.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {activeRun.metrics.map((m) => (
                    <div
                      key={m.label}
                      className="p-3.5 rounded-lg bg-[#0D0F17] border border-white/[0.08]"
                    >
                      <p className="text-[11px] text-[#A0A5B0]">{m.label}</p>
                      <p className="mt-1 font-display text-lg font-semibold text-white tabular-nums">
                        {m.value}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {activeRun.stdout && (
                <div className="rounded-lg bg-[#090A0F] border border-white/[0.08] p-4">
                  <p className="text-[11px] text-[#6E7484] mb-2">Saída do console (stdout)</p>
                  <pre className="text-xs font-mono text-[#D7DBE3] whitespace-pre-wrap leading-relaxed overflow-x-auto">
                    {activeRun.stdout}
                  </pre>
                </div>
              )}

              {activeRun.charts.map((chart, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-lg bg-[#0A0B10] border border-white/[0.08]"
                >
                  <p className="text-xs font-semibold text-white mb-3">{chart.title}</p>
                  {chart.chartType === 'area' ? (
                    <AnalyticsAreaChart
                      data={chart.data}
                      primaryLabel={chart.primaryLabel}
                      height={240}
                    />
                  ) : chart.chartType === 'pie' ? (
                    <AnalyticsPieChart data={chart.data} height={240} />
                  ) : (
                    <AnalyticsBarChart
                      data={chart.data}
                      primaryLabel={chart.primaryLabel}
                      height={240}
                    />
                  )}
                </div>
              ))}

              {activeRun.tables.map((tbl, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-white/[0.08] overflow-hidden bg-[#0A0B10]"
                >
                  <div className="px-4 py-2.5 border-b border-white/[0.06] flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      {tbl.title}
                      {tbl.truncated && (
                        <span className="ml-2 text-[11px] font-normal text-amber-300">
                          (primeiras 100 linhas)
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `${tbl.title.toLowerCase().replace(/\s+/g, '_')}.csv`,
                          rowsToCsv(
                            tbl.columns,
                            tbl.rows.map((r) => r.map((v) => (v === null ? '' : String(v))))
                          ),
                          'text/csv;charset=utf-8'
                        )
                      }
                      className="inline-flex items-center gap-1 text-xs text-[#A0A5B0] hover:text-[#00E5FF] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      CSV
                    </button>
                  </div>
                  <div className="overflow-x-auto max-h-[340px]">
                    <table className="w-full text-xs text-left">
                      <thead className="sticky top-0 bg-[#0D0F17]">
                        <tr className="border-b border-white/[0.06] text-[#A0A5B0]">
                          {tbl.columns.map((c) => (
                            <th key={c} className="px-3.5 py-2 font-mono font-medium whitespace-nowrap">
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {tbl.rows.map((row, rIdx) => (
                          <tr key={rIdx} className="hover:bg-white/[0.02]">
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-3.5 py-2 text-[#E4E7EE] font-mono tabular-nums whitespace-nowrap"
                              >
                                {cell === null ? (
                                  <span className="text-[#6E7484]">NULL</span>
                                ) : typeof cell === 'number' ? (
                                  formatNumber(cell)
                                ) : (
                                  String(cell)
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
};
