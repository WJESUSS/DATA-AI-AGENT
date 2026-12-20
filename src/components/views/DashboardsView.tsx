import React, { useMemo, useState } from 'react';
import { LayoutGrid, Plus } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { DashboardItem } from '../../types/platform';
import { formatRelativeTime, uid } from '../../utils/formatters';
import {
  Button,
  ErrorBanner,
  Modal,
  Panel,
  SectionHeader,
} from '../ui/Primitives';
import {
  AnalyticsAreaChart,
  AnalyticsBarChart,
  AnalyticsPieChart,
} from '../charts/AnalyticsCharts';

export const DashboardsView: React.FC = () => {
  const { dashboards, addDashboard, datasets, pushToast } = usePlatform();
  const [category, setCategory] = useState<string>('Todos');
  const [activeId, setActiveId] = useState<string>(dashboards[0]?.id ?? '');
  const [modalOpen, setModalOpen] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<DashboardItem['category']>('Executivo');
  const [newDatasetId, setNewDatasetId] = useState(datasets[0]?.id ?? '');
  const [newChartType, setNewChartType] = useState<'area' | 'bar' | 'pie'>('area');
  const [formError, setFormError] = useState<string | null>(null);

  const filtered = useMemo(
    () =>
      dashboards.filter((d) => category === 'Todos' || d.category === category),
    [dashboards, category]
  );

  const active = filtered.find((d) => d.id === activeId) || filtered[0];

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      setFormError('Informe um título para o dashboard.');
      return;
    }
    const ds = datasets.find((d) => d.id === newDatasetId) || datasets[0];
    if (!ds) {
      setFormError('Selecione uma base de dados.');
      return;
    }

    const numCol = ds.columns.find((c) => c.type === 'number')?.name;
    const catCol = ds.columns.find((c) => c.type === 'string')?.name || ds.columns[0]?.name;

    const item: DashboardItem = {
      id: uid('dash'),
      title: newTitle.trim(),
      category: newCategory,
      description: `Painel interativo vinculado à base ${ds.name}.`,
      datasetName: ds.name,
      widgetsCount: 4,
      updatedAt: new Date().toISOString(),
      primaryChartType: newChartType,
      kpis: [
        { label: 'Registros', value: ds.rowCount.toLocaleString('pt-BR') },
        { label: 'Colunas', value: String(ds.columnCount) },
        { label: 'Origem', value: ds.sourceType.toUpperCase() },
      ],
      seriesLabels: { primary: numCol || 'Valor' },
      series: ds.rows.slice(0, 10).map((r, i) => ({
        label: String(r[catCol] ?? `P${i + 1}`).slice(0, 14),
        primary: numCol && typeof r[numCol] === 'number' ? Number(r[numCol]) : i + 1,
      })),
    };

    addDashboard(item);
    setActiveId(item.id);
    setNewTitle('');
    setFormError(null);
    setModalOpen(false);
    pushToast({ type: 'success', title: 'Dashboard criado', message: item.title });
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Dashboards"
        description="Painéis executivos e operacionais prontos para exploração visual e criação de novos recortes."
        action={
          <Button size="sm" onClick={() => setModalOpen(true)}>
            <Plus className="w-4 h-4" />
            <span>Novo dashboard</span>
          </Button>
        }
      />

      <div className="flex items-center gap-1 p-1 rounded-lg bg-[#11131C] border border-white/[0.08] w-fit overflow-x-auto max-w-full">
        {['Todos', 'Executivo', 'Vendas', 'Retenção', 'Operações'].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
              category === cat ? 'bg-[#1C2030] text-white' : 'text-[#A0A5B0] hover:text-white'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Galeria */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {filtered.map((d) => {
          const isSelected = d.id === active?.id;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => setActiveId(d.id)}
              className={`p-5 rounded-xl border text-left transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#141724] border-[#00E5FF]/45'
                  : 'bg-[#11131C] border-white/[0.08] hover:border-white/[0.18]'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-[#A0A5B0]">
                <span>{d.category}</span>
                <span className="tabular-nums">{d.widgetsCount} widgets</span>
              </div>
              <h3 className="mt-2 text-base font-semibold text-white">{d.title}</h3>
              <p className="mt-1 text-xs text-[#A0A5B0] line-clamp-2">{d.description}</p>
              <p className="mt-3 text-[11px] text-[#6E7484]">
                {d.datasetName} · {formatRelativeTime(d.updatedAt)}
              </p>
            </button>
          );
        })}
      </div>

      {/* Visualização do dashboard ativo */}
      {active ? (
        <Panel className="p-5 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-white/[0.08]">
            <div>
              <h2 className="text-lg font-semibold text-white">{active.title}</h2>
              <p className="text-xs text-[#A0A5B0] mt-0.5">
                {active.datasetName} · atualizado {formatRelativeTime(active.updatedAt)}
              </p>
            </div>
            <LayoutGrid className="w-4 h-4 text-[#00E5FF]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {active.kpis.map((kpi) => (
              <div
                key={kpi.label}
                className="p-4 rounded-lg bg-[#0D0F17] border border-white/[0.06]"
              >
                <p className="text-xs text-[#A0A5B0]">{kpi.label}</p>
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span className="font-display text-2xl font-semibold text-white tabular-nums">
                    {kpi.value}
                  </span>
                  {kpi.delta && (
                    <span className="text-xs text-[#00E5FF] tabular-nums">{kpi.delta}</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div>
            {active.primaryChartType === 'bar' ? (
              <AnalyticsBarChart
                data={active.series}
                primaryLabel={active.seriesLabels.primary}
                secondaryLabel={active.seriesLabels.secondary}
                height={290}
              />
            ) : active.primaryChartType === 'pie' ? (
              <AnalyticsPieChart data={active.series} height={290} />
            ) : (
              <AnalyticsAreaChart
                data={active.series}
                primaryLabel={active.seriesLabels.primary}
                secondaryLabel={active.seriesLabels.secondary}
                height={290}
              />
            )}
          </div>
        </Panel>
      ) : null}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Criar novo dashboard"
        size="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" onClick={handleCreate}>
              Criar dashboard
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {formError && <ErrorBanner message={formError} onDismiss={() => setFormError(null)} />}
          <div>
            <label className="block text-xs text-[#A0A5B0] mb-1">Título</label>
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Ex.: Performance Comercial Q1"
              className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Categoria</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as DashboardItem['category'])}
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
              >
                <option value="Executivo">Executivo</option>
                <option value="Vendas">Vendas</option>
                <option value="Retenção">Retenção</option>
                <option value="Operações">Operações</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Visualização</label>
              <select
                value={newChartType}
                onChange={(e) => setNewChartType(e.target.value as 'area' | 'bar' | 'pie')}
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
              >
                <option value="area">Área</option>
                <option value="bar">Barras</option>
                <option value="pie">Rosca</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs text-[#A0A5B0] mb-1">Base de dados</label>
            <select
              value={newDatasetId}
              onChange={(e) => setNewDatasetId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </form>
      </Modal>
    </div>
  );
};
