import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Database,
  FileBarChart2,
  MessageSquare,
  Sparkles,
  Upload,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { formatCompactNumber, formatNumber, formatRelativeTime } from '../../utils/formatters';
import { Button, Panel, SectionHeader, StatCard } from '../ui/Primitives';
import { AnalyticsAreaChart, AnalyticsBarChart } from '../charts/AnalyticsCharts';

const ACTIVITY_LABELS: Record<string, string> = {
  analysis: 'Análise',
  import: 'Importação',
  sql: 'SQL',
  python: 'Python',
  report: 'Relatório',
  chat: 'Chat IA',
};

export const OverviewView: React.FC = () => {
  const {
    datasets,
    analyses,
    reports,
    activities,
    setActiveRoute,
    setNewAnalysisModalOpen,
    settings,
  } = usePlatform();

  const [chartRange, setChartRange] = useState<'6m' | '12m'>('12m');

  const totalRows = useMemo(
    () => datasets.reduce((acc, d) => acc + d.rowCount, 0),
    [datasets]
  );

  const revenueSeries = useMemo(() => {
    const base = datasets.find((d) => d.id === 'ds_vendas_2026') || datasets[0];
    if (!base) return [];
    const points = base.rows.slice(0, 12).map((row, idx) => ({
      label: String(row.mes ?? row.segmento ?? row.transportadora ?? `P${idx + 1}`),
      primary: Number(row.receita ?? row.mrr ?? row.entregas ?? 0),
      secondary: Number(
        row.pedidos !== undefined
          ? Number(row.pedidos) * 80
          : row.clientes_ativos !== undefined
          ? Number(row.clientes_ativos) * 40
          : 0
      ),
    }));
    return chartRange === '6m' ? points.slice(-6) : points;
  }, [datasets, chartRange]);

  const datasetDistribution = useMemo(
    () =>
      datasets.slice(0, 6).map((d) => ({
        label: d.name.length > 14 ? `${d.name.slice(0, 14)}…` : d.name,
        primary: d.rowCount,
      })),
    [datasets]
  );

  const firstName = settings.userName.split(' ')[0] || 'Analista';

  return (
    <div className="space-y-6">
      <SectionHeader
        title={`Olá, ${firstName}`}
        description="Resumo operacional das suas bases, execuções analíticas, registros processados e relatórios recentes."
        action={
          <>
            <Button variant="secondary" size="sm" onClick={() => setActiveRoute('import')}>
              <Upload className="w-4 h-4" />
              <span>Importar dados</span>
            </Button>
            <Button size="sm" onClick={() => setNewAnalysisModalOpen(true)}>
              <Sparkles className="w-4 h-4" />
              <span>Nova análise</span>
            </Button>
          </>
        }
      />

      {/* 4 KPIs principais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Bases cadastradas"
          value={formatNumber(datasets.length)}
          delta={`${datasets.filter((d) => d.status === 'ready').length} prontas`}
          meta="CSV, JSON, SQL e BigQuery"
          accent="cyan"
          icon={<Database className="w-4 h-4" />}
        />
        <StatCard
          label="Análises realizadas"
          value={formatNumber(analyses.length)}
          delta={`${analyses.filter((a) => a.status === 'completed').length} concluídas`}
          meta="IA, SQL e notebooks Python"
          accent="violet"
          icon={<BarChart3 className="w-4 h-4" />}
        />
        <StatCard
          label="Registros processados"
          value={formatCompactNumber(totalRows)}
          delta={`${datasets.filter((d) => d.isBackendStored).length} no servidor`}
          meta={`${formatNumber(totalRows)} linhas catalogadas`}
          accent="cyan"
          icon={<Sparkles className="w-4 h-4" />}
        />
        <StatCard
          label="Relatórios gerados"
          value={formatNumber(reports.length)}
          delta={`${reports.filter((r) => r.status === 'ready').length} publicados`}
          meta="Resumos executivos e técnicos"
          accent="neutral"
          icon={<FileBarChart2 className="w-4 h-4" />}
        />
      </div>

      {/* Gráficos principais */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel className="p-5 xl:col-span-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="text-base font-semibold text-white">
                Volume analítico e receita consolidada
              </h2>
              <p className="text-xs text-[#A0A5B0] mt-0.5">
                {datasets[0]?.name ?? 'Base principal'} · comparação por período
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0A0B10] border border-white/[0.08] self-start">
              <button
                type="button"
                onClick={() => setChartRange('6m')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  chartRange === '6m'
                    ? 'bg-[#1C2030] text-white'
                    : 'text-[#A0A5B0] hover:text-white'
                }`}
              >
                6 meses
              </button>
              <button
                type="button"
                onClick={() => setChartRange('12m')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  chartRange === '12m'
                    ? 'bg-[#1C2030] text-white'
                    : 'text-[#A0A5B0] hover:text-white'
                }`}
              >
                12 meses
              </button>
            </div>
          </div>

          <div className="flex items-center gap-5 text-xs text-[#A0A5B0] mb-3">
            <span className="flex items-center gap-2">
              <span className="w-2.5 h-0.5 bg-[#00E5FF] rounded-full" />
              Receita / métrica principal
            </span>
            <span className="flex items-center gap-2">
              <span className="w-2.5 h-0.5 bg-[#7C5CFF] rounded-full" />
              Volume proporcional
            </span>
          </div>

          <AnalyticsAreaChart
            data={revenueSeries}
            primaryLabel="Receita / métrica"
            secondaryLabel="Volume"
            height={256}
          />
        </Panel>

        <Panel className="p-5 flex flex-col">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-white">
              Registros por base
            </h2>
            <p className="text-xs text-[#A0A5B0] mt-0.5">
              Distribuição atual do catálogo de dados
            </p>
          </div>
          <div className="flex-1 min-h-[240px]">
            <AnalyticsBarChart
              data={datasetDistribution}
              primaryLabel="Registros"
              height={240}
            />
          </div>
        </Panel>
      </div>

      {/* Atividades recentes e atalhos operacionais */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel className="xl:col-span-2 overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/[0.08]">
            <div>
              <h2 className="text-base font-semibold text-white">Atividades recentes</h2>
              <p className="text-xs text-[#A0A5B0] mt-0.5">
                Últimas ações no ambiente de análise
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoute('history')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00E5FF] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Ver histórico
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {activities.slice(0, 6).map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={() => setActiveRoute(act.route)}
                className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{act.title}</p>
                  <p className="mt-0.5 text-xs text-[#A0A5B0] truncate">
                    {ACTIVITY_LABELS[act.type] ?? act.type}
                    <span className="mx-1.5 text-[#6E7484]" aria-hidden="true">·</span>
                    {act.description}
                  </p>
                </div>
                <span className="text-xs text-[#6E7484] tabular-nums whitespace-nowrap shrink-0">
                  {formatRelativeTime(act.timestamp)}
                </span>
              </button>
            ))}
          </div>
        </Panel>

        <Panel className="p-5 flex flex-col justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">Ações rápidas</h2>
            <p className="text-xs text-[#A0A5B0] mt-0.5">
              Fluxos principais do DATA AI AGENT
            </p>
            <div className="mt-4 space-y-2.5">
              {[
                {
                  label: 'Abrir área de trabalho',
                  desc: 'Upload, pergunta à IA, gráficos e KPIs',
                  icon: Sparkles,
                  route: 'analysis' as const,
                },
                {
                  label: 'Conversar com o agente IA',
                  desc: 'Gere insights, SQL e código Python',
                  icon: MessageSquare,
                  route: 'chat' as const,
                },
                {
                  label: 'Executar consultas SQL',
                  desc: 'Editor com schema e preview imediato',
                  icon: Database,
                  route: 'sql' as const,
                },
                {
                  label: 'Consultar relatórios',
                  desc: 'Resumos executivos prontos para exportação',
                  icon: FileBarChart2,
                  route: 'reports' as const,
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => setActiveRoute(item.route)}
                    className="w-full p-3 rounded-lg bg-[#0D0F17] border border-white/[0.06] hover:border-[#00E5FF]/35 hover:bg-[#141724] transition-colors flex items-center justify-between gap-3 text-left cursor-pointer group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 text-[#00E5FF] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white truncate">
                          {item.label}
                        </p>
                        <p className="text-xs text-[#6E7484] truncate">{item.desc}</p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#6E7484] group-hover:text-white transition-colors shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-white/[0.08] flex items-center justify-between text-xs text-[#A0A5B0]">
            <span>Próxima etapa planejada</span>
            <span className="text-white font-medium">API + Gemini + SQL</span>
          </div>
        </Panel>
      </div>
    </div>
  );
};
