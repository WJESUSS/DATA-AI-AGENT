import React, { useState } from 'react';
import { Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { executePythonPreview } from '../../services/analysisService';
import { SEED_PYTHON_CELLS } from '../../data/seedData';
import { PythonCell } from '../../types/platform';
import { formatRelativeTime, uid } from '../../utils/formatters';
import { Button, ErrorBanner, Panel, SectionHeader } from '../ui/Primitives';
import { AnalyticsAreaChart } from '../charts/AnalyticsCharts';

export const PythonView: React.FC = () => {
  const {
    datasets,
    selectedDatasetId,
    setSelectedDatasetId,
    pythonCells,
    setPythonCells,
    logActivity,
    pushToast,
  } = usePlatform();

  const [globalError, setGlobalError] = useState<string | null>(null);
  const dataset = datasets.find((d) => d.id === selectedDatasetId) || datasets[0];

  const handleRunCell = async (cell: PythonCell) => {
    if (!dataset) {
      setGlobalError('Selecione uma base de dados para executar a célula.');
      return;
    }
    setGlobalError(null);
    setPythonCells((prev) =>
      prev.map((c) => (c.id === cell.id ? { ...c, status: 'running', errorMessage: undefined } : c))
    );

    const res = await executePythonPreview(cell, dataset);
    if (!res.ok || !res.data) {
      setPythonCells((prev) =>
        prev.map((c) =>
          c.id === cell.id
            ? { ...c, status: 'error', errorMessage: res.error || 'Erro ao executar célula.' }
            : c
        )
      );
      return;
    }

    setPythonCells((prev) =>
      prev.map((c) => (c.id === cell.id ? { ...c, ...res.data, status: 'completed' } : c))
    );
    logActivity({
      type: 'python',
      title: `Célula Python executada: ${cell.title}`,
      description: `${dataset.name} · ${res.durationMs} ms`,
      route: 'python',
    });
  };

  const handleAddCell = () => {
    const num = String(pythonCells.length + 1).padStart(2, '0');
    const newCell: PythonCell = {
      id: uid('py'),
      title: `${num}. Nova análise exploratória`,
      code: `import pandas as pd\n\ndf = dataset.to_dataframe()\nprint(df.head(5))`,
      status: 'idle',
    };
    setPythonCells((prev) => [...prev, newCell]);
    pushToast({ type: 'info', title: 'Célula adicionada' });
  };

  const handleReset = () => {
    setPythonCells(SEED_PYTHON_CELLS);
    pushToast({ type: 'info', title: 'Notebook restaurado' });
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Análises Python"
        description="Ambiente em células inspirado em notebooks analíticos, pronto para integração com kernel Python (Pandas, NumPy e Scikit-learn)."
        action={
          <>
            <Button variant="ghost" size="sm" onClick={handleReset}>
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurar</span>
            </Button>
            <Button size="sm" onClick={handleAddCell}>
              <Plus className="w-4 h-4" />
              <span>Nova célula</span>
            </Button>
          </>
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#11131C] border border-white/[0.08]">
        <div className="text-xs text-[#A0A5B0]">
          Kernel: <span className="text-white font-medium">Preview local</span>
          <span className="mx-2 text-[#6E7484]">·</span>
          <span>Integração remota em /api/python</span>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="py-ds" className="text-xs text-[#A0A5B0]">
            Dataframe:
          </label>
          <select
            id="py-ds"
            value={selectedDatasetId}
            onChange={(e) => setSelectedDatasetId(e.target.value)}
            className="h-8 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF]"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {globalError && <ErrorBanner message={globalError} onDismiss={() => setGlobalError(null)} />}

      <div className="space-y-4">
        {pythonCells.map((cell) => (
          <Panel key={cell.id} className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-white/[0.08] bg-[#0D0F17]">
              <input
                value={cell.title}
                onChange={(e) =>
                  setPythonCells((prev) =>
                    prev.map((c) => (c.id === cell.id ? { ...c, title: e.target.value } : c))
                  )
                }
                aria-label="Título da célula"
                className="bg-transparent text-xs font-semibold text-white focus:outline-none flex-1 min-w-[180px]"
              />
              <div className="flex items-center gap-2">
                {cell.lastRunAt && (
                  <span className="text-[11px] text-[#6E7484] tabular-nums hidden sm:inline">
                    {formatRelativeTime(cell.lastRunAt)} · {cell.executionMs} ms
                  </span>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  loading={cell.status === 'running'}
                  onClick={() => handleRunCell(cell)}
                >
                  <Play className="w-3 h-3" />
                  <span>Executar</span>
                </Button>
                {pythonCells.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPythonCells((prev) => prev.filter((c) => c.id !== cell.id))
                    }
                    aria-label="Remover célula"
                    className="p-1.5 rounded-md text-[#6E7484] hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <textarea
              rows={Math.max(4, cell.code.split('\n').length + 1)}
              value={cell.code}
              onChange={(e) =>
                setPythonCells((prev) =>
                  prev.map((c) => (c.id === cell.id ? { ...c, code: e.target.value } : c))
                )
              }
              spellCheck={false}
              className="w-full p-4 bg-[#090A0F] font-mono text-[12.5px] leading-relaxed text-[#E4E7EE] focus:outline-none resize-y"
            />

            {cell.errorMessage && (
              <div className="p-3 border-t border-white/[0.06]">
                <ErrorBanner message={cell.errorMessage} />
              </div>
            )}

            {(cell.stdout || cell.tableColumns || cell.chartData) && (
              <div className="p-4 border-t border-white/[0.08] bg-[#0E1018] space-y-4">
                {cell.stdout && (
                  <pre className="text-xs font-mono text-[#B7C0D0] whitespace-pre-wrap leading-relaxed">
                    {cell.stdout}
                  </pre>
                )}

                {cell.tableColumns && cell.tableRows && (
                  <div className="rounded-lg border border-white/[0.08] overflow-x-auto bg-[#0A0B10]">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="border-b border-white/[0.06] text-[#A0A5B0]">
                          {cell.tableColumns.map((col) => (
                            <th key={col} className="px-3 py-2 font-medium whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {cell.tableRows.map((row, idx) => (
                          <tr key={idx}>
                            {row.map((val, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-3 py-2 text-[#E4E7EE] font-mono tabular-nums whitespace-nowrap"
                              >
                                {val}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {cell.chartData && (
                  <div className="p-4 rounded-lg bg-[#0A0B10] border border-white/[0.08]">
                    {cell.chartTitle && (
                      <p className="text-xs font-medium text-white mb-3">
                        {cell.chartTitle}
                      </p>
                    )}
                    <AnalyticsAreaChart
                      data={cell.chartData}
                      primaryLabel="Observado"
                      secondaryLabel="Tendência"
                      height={210}
                    />
                  </div>
                )}
              </div>
            )}
          </Panel>
        ))}
      </div>
    </div>
  );
};
