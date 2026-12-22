import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, History, RefreshCw, Search } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { fetchAgentTraces } from '../../services/agentsApi';
import { fetchSqlHistory } from '../../services/databaseApi';
import { fetchPythonHistory } from '../../services/pythonApi';
import { listExecutiveReports } from '../../services/reportsApi';
import { ActivityItem } from '../../types/platform';
import { formatDateTime } from '../../utils/formatters';
import { Button, EmptyState, ErrorBanner, Panel, SectionHeader } from '../ui/Primitives';

const TYPE_LABELS: Record<ActivityItem['type'], string> = {
  analysis: 'Análise IA',
  import: 'Importação',
  sql: 'SQL',
  python: 'Python',
  report: 'Relatório',
  chat: 'Chat IA',
};

export const HistoryView: React.FC = () => {
  const { activities, setActiveRoute } = usePlatform();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [backendEntries, setBackendEntries] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBackendHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tracesRes, sqlRes, pyRes, repRes] = await Promise.allSettled([
        fetchAgentTraces(),
        fetchSqlHistory(),
        fetchPythonHistory(),
        listExecutiveReports(),
      ]);

      const merged: ActivityItem[] = [];
      const failed: string[] = [];

      if (tracesRes.status === 'fulfilled') {
        for (const t of tracesRes.value) {
          merged.push({
            id: `srv_trace_${t.id}`,
            type: 'analysis',
            title: t.question.slice(0, 80),
            description: `${t.datasetName || 'Base da sessão'} · ${t.steps.length} etapas · ${t.totalDurationMs} ms`,
            timestamp: t.createdAt,
            route: 'process',
          });
        }
      } else {
        failed.push('processos de IA');
      }

      if (sqlRes.status === 'fulfilled') {
        for (const s of sqlRes.value) {
          merged.push({
            id: `srv_sql_${s.id}`,
            type: 'sql',
            title: s.title || 'Consulta SQL',
            description: `${s.sourceName} · ${s.rowCount} linha(s) · ${s.executionMs} ms`,
            timestamp: s.executedAt,
            route: 'sql',
          });
        }
      } else {
        failed.push('SQL');
      }

      if (pyRes.status === 'fulfilled') {
        for (const p of pyRes.value) {
          merged.push({
            id: `srv_py_${p.id}`,
            type: 'python',
            title: p.title || 'Execução Python',
            description: `${p.datasetName || 'Sem base'} · status: ${p.status} · ${p.executionMs} ms`,
            timestamp: p.executedAt,
            route: 'python',
          });
        }
      } else {
        failed.push('Python');
      }

      if (repRes.status === 'fulfilled') {
        for (const r of repRes.value) {
          merged.push({
            id: `srv_rep_${r.id}`,
            type: 'report',
            title: r.title,
            description: `${r.datasetName} · ${r.category} · confiança ${r.confidenceLevel}`,
            timestamp: r.createdAt,
            route: 'reports',
          });
        }
      } else {
        failed.push('relatórios');
      }

      setBackendEntries(merged);
      if (failed.length > 0) {
        setError(`Não foi possível carregar o histórico de: ${failed.join(', ')}.`);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBackendHistory();
  }, [loadBackendHistory]);

  const combined = useMemo(() => {
    const all = [...backendEntries, ...activities];
    all.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    return all;
  }, [backendEntries, activities]);

  const filtered = useMemo(() => {
    return combined.filter((a) => {
      const matchType = typeFilter === 'all' || a.type === typeFilter;
      const q = search.trim().toLowerCase();
      const matchSearch =
        !q ||
        a.title.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q);
      return matchType && matchSearch;
    });
  }, [combined, search, typeFilter]);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Histórico"
        icon={<History className="w-6 h-6" />}
        accent="blue"
        description="Registro cronológico unificado de análises multiagente, importações, consultas SQL, execuções Python, relatórios e conversas."
        action={
          <Button variant="secondary" size="sm" onClick={() => void loadBackendHistory()} loading={loading}>
            <RefreshCw className="w-4 h-4" />
            <span>Atualizar</span>
          </Button>
        }
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar eventos no histórico..."
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-card border border-line text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-lg bg-card border border-line overflow-x-auto">
          {[
            { id: 'all', label: 'Todos' },
            { id: 'analysis', label: 'Análises' },
            { id: 'sql', label: 'SQL' },
            { id: 'python', label: 'Python' },
            { id: 'import', label: 'Imports' },
            { id: 'chat', label: 'Chat' },
            { id: 'report', label: 'Relatórios' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTypeFilter(tab.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                typeFilter === tab.id
                  ? 'bg-card text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<History className="w-5 h-5" />}
          title="Nenhum registro encontrado"
          description="Tente remover o filtro ou realize uma nova análise na plataforma."
        />
      ) : (
        <Panel className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-line text-xs text-ink-muted">
                <th className="px-5 py-3 font-medium">Atividade</th>
                <th className="px-4 py-3 font-medium">Módulo</th>
                <th className="px-4 py-3 font-medium">Data e hora</th>
                <th className="px-5 py-3 font-medium text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.map((item) => (
                <tr key={item.id} className="hover:bg-fill-subtle transition-colors">
                  <td className="px-5 py-3.5 min-w-[260px]">
                    <p className="font-medium text-ink">{item.title}</p>
                    <p className="text-xs text-ink-muted mt-0.5">{item.description}</p>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-ink-muted whitespace-nowrap">
                    {TYPE_LABELS[item.type]}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-ink-subtle tabular-nums whitespace-nowrap">
                    {formatDateTime(item.timestamp)}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setActiveRoute(item.route)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-brand-blue hover:text-ink cursor-pointer"
                    >
                      Abrir
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </div>
  );
};
