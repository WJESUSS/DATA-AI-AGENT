import React, { useState } from 'react';
import { Download, Play, RotateCcw } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { executeSqlPreview } from '../../services/analysisService';
import { SqlExecutionRecord } from '../../types/platform';
import { downloadTextFile, formatRelativeTime, rowsToCsv } from '../../utils/formatters';
import { Button, ErrorBanner, Panel, SectionHeader } from '../ui/Primitives';

export const SqlView: React.FC = () => {
  const {
    datasets,
    selectedDatasetId,
    setSelectedDatasetId,
    sqlHistory,
    addSqlRecord,
    pushToast,
  } = usePlatform();

  const dataset = datasets.find((d) => d.id === selectedDatasetId) || datasets[0];

  const defaultQuery = dataset
    ? `SELECT ${dataset.columns.slice(0, 5).map((c) => c.name).join(', ')}\nFROM ${dataset.schemaName}\nORDER BY ${dataset.columns.find((c) => c.type === 'number')?.name || dataset.columns[0]?.name} DESC\nLIMIT 10;`
    : 'SELECT * FROM analytics.vendas LIMIT 10;';

  const [query, setQuery] = useState(defaultQuery);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SqlExecutionRecord | null>(sqlHistory[0] ?? null);

  const handleRun = async () => {
    if (!dataset) {
      setError('Selecione uma base de dados primeiro.');
      return;
    }
    setRunning(true);
    setError(null);
    const res = await executeSqlPreview(query, dataset);
    setRunning(false);

    if (!res.ok || !res.data) {
      setError(res.error || 'Erro ao executar consulta SQL.');
      return;
    }
    setResult(res.data);
    addSqlRecord(res.data);
    pushToast({
      type: 'success',
      title: 'Consulta concluída',
      message: `${res.data.rowCount} registros em ${res.data.executionMs} ms`,
    });
  };

  const handleExportResult = () => {
    if (!result) return;
    const csv = rowsToCsv(result.columns, result.rows);
    downloadTextFile('resultado_sql.csv', csv, 'text/csv;charset=utf-8');
  };

  const handleSelectDataset = (id: string) => {
    setSelectedDatasetId(id);
    const ds = datasets.find((d) => d.id === id);
    if (ds) {
      setQuery(
        `SELECT ${ds.columns.slice(0, 5).map((c) => c.name).join(', ')}\nFROM ${ds.schemaName}\nLIMIT 10;`
      );
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Consultas SQL"
        description="Editor SQL conectado ao preview das bases locais. Pronto para acoplar execução parametrizada no backend."
        action={
          <Button size="sm" loading={running} onClick={handleRun}>
            <Play className="w-3.5 h-3.5" />
            <span>Executar SQL</span>
          </Button>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Schema Explorer */}
        <Panel className="xl:col-span-3 p-4 space-y-4">
          <div>
            <label htmlFor="sql-ds" className="block text-xs font-medium text-[#A0A5B0] mb-1.5">
              Base ativa
            </label>
            <select
              id="sql-ds"
              value={selectedDatasetId}
              onChange={(e) => handleSelectDataset(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF]"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {dataset && (
            <div>
              <p className="text-xs font-semibold text-white mb-2">
                Colunas ({dataset.columns.length})
              </p>
              <ul className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
                {dataset.columns.map((col) => (
                  <li
                    key={col.name}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[#0A0B10] border border-white/[0.05] text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => setQuery((q) => `${q} ${col.name}`)}
                      className="font-mono text-[#E4E7EE] hover:text-[#00E5FF] truncate cursor-pointer text-left"
                      title="Inserir nome da coluna"
                    >
                      {col.name}
                    </button>
                    <span className="text-[10px] text-[#6E7484] shrink-0">{col.type}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {sqlHistory.length > 0 && (
            <div className="pt-3 border-t border-white/[0.08]">
              <p className="text-xs font-semibold text-white mb-2">Recentes</p>
              <div className="space-y-1.5 max-h-[180px] overflow-y-auto">
                {sqlHistory.slice(0, 6).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setQuery(item.query);
                      setResult(item);
                    }}
                    className="w-full p-2 rounded-md text-left hover:bg-white/[0.05] transition-colors cursor-pointer"
                  >
                    <p className="text-xs text-white truncate">{item.title}</p>
                    <p className="text-[10px] text-[#6E7484] tabular-nums">
                      {item.rowCount} linhas · {formatRelativeTime(item.executedAt)}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </Panel>

        {/* Editor e resultados */}
        <div className="xl:col-span-9 space-y-4">
          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.08] bg-[#0D0F17]">
              <span className="text-xs font-medium text-[#A0A5B0]">
                Editor SQL · {dataset?.schemaName ?? 'analytics'}
              </span>
              <button
                type="button"
                onClick={() => setQuery(defaultQuery)}
                className="inline-flex items-center gap-1.5 text-xs text-[#A0A5B0] hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restaurar
              </button>
            </div>
            <textarea
              rows={8}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              spellCheck={false}
              className="w-full p-4 bg-[#090A0F] font-mono text-[13px] leading-relaxed text-[#E4E7EE] focus:outline-none resize-y"
              placeholder="SELECT * FROM tabela LIMIT 10;"
            />
          </Panel>

          {error && <ErrorBanner message={error} onDismiss={() => setError(null)} onRetry={handleRun} />}

          {result && (
            <Panel className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-white/[0.08]">
                <div className="text-xs text-[#A0A5B0]">
                  <span className="text-white font-medium tabular-nums">
                    {result.rowCount} linhas
                  </span>
                  <span className="mx-1.5 text-[#6E7484]">·</span>
                  <span className="tabular-nums">{result.executionMs} ms</span>
                </div>
                <Button variant="ghost" size="sm" onClick={handleExportResult}>
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar CSV</span>
                </Button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[#A0A5B0] bg-[#0D0F17]">
                      {result.columns.map((col) => (
                        <th key={col} className="px-4 py-2.5 font-mono font-medium whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {result.rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-white/[0.025]">
                        {row.map((val, cIdx) => (
                          <td
                            key={cIdx}
                            className="px-4 py-2.5 text-[#E4E7EE] font-mono tabular-nums whitespace-nowrap"
                          >
                            {val === null ? 'NULL' : String(val)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
};
