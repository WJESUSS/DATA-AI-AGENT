import React, { useMemo, useState } from 'react';
import { ArrowRight, History, Search } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { ActivityItem } from '../../types/platform';
import { formatDateTime } from '../../utils/formatters';
import { EmptyState, Panel, SectionHeader } from '../ui/Primitives';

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

  const filtered = useMemo(() => {
    return activities.filter((a) => {
      const matchType = typeFilter === 'all' || a.type === typeFilter;
      const q = search.trim().toLowerCase();
      const matchSearch =
        !q ||
        a.title.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q);
      return matchType && matchSearch;
    });
  }, [activities, search, typeFilter]);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Histórico"
        description="Registro cronológico de análises, importações, consultas SQL, células Python, relatórios e conversas."
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#6E7484] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar eventos no histórico..."
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#11131C] border border-white/[0.1] text-sm text-white placeholder:text-[#6E7484] focus:outline-none focus:border-[#00E5FF]"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#11131C] border border-white/[0.08] overflow-x-auto">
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
          icon={<History className="w-5 h-5" />}
          title="Nenhum registro encontrado"
          description="Tente remover o filtro ou realize uma nova análise na plataforma."
        />
      ) : (
        <Panel className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs text-[#A0A5B0]">
                <th className="px-5 py-3 font-medium">Atividade</th>
                <th className="px-4 py-3 font-medium">Módulo</th>
                <th className="px-4 py-3 font-medium">Data e hora</th>
                <th className="px-5 py-3 font-medium text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filtered.map((item) => (
                <tr key={item.id} className="hover:bg-white/[0.025]">
                  <td className="px-5 py-3.5 min-w-[260px]">
                    <p className="font-medium text-white">{item.title}</p>
                    <p className="text-xs text-[#A0A5B0] mt-0.5">{item.description}</p>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#A0A5B0] whitespace-nowrap">
                    {TYPE_LABELS[item.type]}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#6E7484] tabular-nums whitespace-nowrap">
                    {formatDateTime(item.timestamp)}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setActiveRoute(item.route)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#00E5FF] hover:text-white cursor-pointer"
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
