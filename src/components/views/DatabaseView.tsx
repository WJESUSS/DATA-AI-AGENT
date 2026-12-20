import React, { useMemo, useState } from 'react';
import {
  Database,
  Download,
  Eye,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { DatabaseConnection, DatasetRecord } from '../../types/platform';
import {
  downloadTextFile,
  formatNumber,
  formatRelativeTime,
  rowsToCsv,
  uid,
} from '../../utils/formatters';
import {
  Button,
  EmptyState,
  ErrorBanner,
  Modal,
  Panel,
  SectionHeader,
} from '../ui/Primitives';

export const DatabaseView: React.FC = () => {
  const {
    datasets,
    removeDataset,
    connections,
    addConnection,
    setActiveRoute,
    setSelectedDatasetId,
    pushToast,
  } = usePlatform();

  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [previewDataset, setPreviewDataset] = useState<DatasetRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DatasetRecord | null>(null);
  const [connModalOpen, setConnModalOpen] = useState(false);

  const [connName, setConnName] = useState('');
  const [connEngine, setConnEngine] = useState<DatabaseConnection['engine']>('PostgreSQL');
  const [connHost, setConnHost] = useState('');
  const [connDb, setConnDb] = useState('');
  const [connError, setConnError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return datasets.filter((d) => {
      const matchesSource = sourceFilter === 'all' || d.sourceType === sourceFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.schemaName.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q);
      return matchesSource && matchesSearch;
    });
  }, [datasets, search, sourceFilter]);

  const handleExport = (ds: DatasetRecord) => {
    const csv = rowsToCsv(
      ds.columns.map((c) => c.name),
      ds.rows
    );
    downloadTextFile(`${ds.name.toLowerCase().replace(/\s+/g, '_')}.csv`, csv, 'text/csv;charset=utf-8');
    pushToast({ type: 'success', title: 'Exportação concluída', message: `${ds.name}.csv` });
  };

  const handleCreateConnection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!connName.trim() || !connHost.trim() || !connDb.trim()) {
      setConnError('Preencha nome, host e banco de dados para registrar o perfil de conexão.');
      return;
    }
    addConnection({
      id: uid('conn'),
      name: connName.trim(),
      engine: connEngine,
      host: connHost.trim(),
      database: connDb.trim(),
      status: 'pending',
      lastChecked: new Date().toISOString(),
    });
    pushToast({
      type: 'info',
      title: 'Conexão registrada',
      message: 'Perfil salvo para validação quando o backend for conectado.',
    });
    setConnName('');
    setConnHost('');
    setConnDb('');
    setConnError(null);
    setConnModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Banco de dados"
        description="Gerencie suas bases catalogadas, inspecione schemas e prepare conexões externas para SQL e Data Warehouse."
        action={
          <>
            <Button variant="secondary" size="sm" onClick={() => setConnModalOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Nova conexão</span>
            </Button>
            <Button size="sm" onClick={() => setActiveRoute('import')}>
              <Upload className="w-4 h-4" />
              <span>Importar arquivo</span>
            </Button>
          </>
        }
      />

      {/* Conexões configuradas */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {connections.map((conn) => (
          <Panel key={conn.id} className="p-4 flex flex-col justify-between gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">{conn.name}</p>
                <p className="mt-0.5 text-xs text-[#A0A5B0] font-mono truncate">
                  {conn.host}
                </p>
              </div>
              <span className="text-[11px] text-[#A0A5B0] shrink-0">{conn.engine}</span>
            </div>
            <div className="pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-xs text-[#6E7484]">
              <span className="font-mono">{conn.database}</span>
              <span className={conn.status === 'configured' ? 'text-[#00E5FF]' : 'text-[#A0A5B0]'}>
                {conn.status === 'configured' ? 'Pronto' : 'Aguardando backend'}
              </span>
            </div>
          </Panel>
        ))}
      </div>

      {/* Filtro e busca */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#6E7484] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar base ou schema..."
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#11131C] border border-white/[0.1] text-sm text-white placeholder:text-[#6E7484] focus:outline-none focus:border-[#00E5FF]"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#11131C] border border-white/[0.08] overflow-x-auto">
          {[
            { id: 'all', label: 'Todas' },
            { id: 'csv', label: 'CSV' },
            { id: 'xlsx', label: 'XLSX' },
            { id: 'xls', label: 'XLS' },
            { id: 'postgresql', label: 'PostgreSQL' },
            { id: 'bigquery', label: 'BigQuery' },
            { id: 'json', label: 'JSON' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSourceFilter(tab.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                sourceFilter === tab.id
                  ? 'bg-[#1C2030] text-white'
                  : 'text-[#A0A5B0] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tabela de bases */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Database className="w-5 h-5" />}
          title="Nenhuma base encontrada"
          description="Ajuste o filtro de busca ou importe um novo arquivo CSV/JSON para começar."
          action={
            <Button size="sm" onClick={() => setActiveRoute('import')}>
              Importar dados
            </Button>
          }
        />
      ) : (
        <Panel className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs text-[#A0A5B0]">
                <th className="px-5 py-3 font-medium">Base / Schema</th>
                <th className="px-4 py-3 font-medium">Origem</th>
                <th className="px-4 py-3 font-medium text-right">Registros</th>
                <th className="px-4 py-3 font-medium text-right">Colunas</th>
                <th className="px-4 py-3 font-medium text-right">Tamanho</th>
                <th className="px-4 py-3 font-medium">Atualizado</th>
                <th className="px-5 py-3 font-medium text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filtered.map((ds) => (
                <tr key={ds.id} className="hover:bg-white/[0.025] transition-colors">
                  <td className="px-5 py-3.5 min-w-[220px]">
                    <p className="font-medium text-white">{ds.name}</p>
                    <p className="text-xs text-[#6E7484] font-mono mt-0.5">{ds.schemaName}</p>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#A0A5B0] uppercase">
                    {ds.sourceType}
                  </td>
                  <td className="px-4 py-3.5 text-right text-white tabular-nums font-mono text-xs">
                    {formatNumber(ds.rowCount)}
                  </td>
                  <td className="px-4 py-3.5 text-right text-[#A0A5B0] tabular-nums font-mono text-xs">
                    {ds.columnCount}
                  </td>
                  <td className="px-4 py-3.5 text-right text-[#A0A5B0] tabular-nums text-xs">
                    {ds.sizeLabel}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#6E7484] whitespace-nowrap">
                    {formatRelativeTime(ds.updatedAt)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPreviewDataset(ds)}
                        title="Inspecionar"
                        className="p-1.5 rounded-md text-[#A0A5B0] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExport(ds)}
                        title="Exportar CSV"
                        className="p-1.5 rounded-md text-[#A0A5B0] hover:text-[#00E5FF] hover:bg-white/[0.06] cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(ds)}
                        title="Remover"
                        className="p-1.5 rounded-md text-[#A0A5B0] hover:text-rose-400 hover:bg-white/[0.06] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      {/* Modal de inspeção de schema e dados */}
      <Modal
        open={Boolean(previewDataset)}
        onClose={() => setPreviewDataset(null)}
        title={previewDataset?.name ?? ''}
        description={previewDataset?.description}
        size="xl"
        footer={
          previewDataset && (
            <>
              <Button variant="ghost" size="sm" onClick={() => handleExport(previewDataset)}>
                Exportar CSV
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setSelectedDatasetId(previewDataset.id);
                  setPreviewDataset(null);
                  setActiveRoute('sql');
                }}
              >
                Abrir no editor SQL
              </Button>
            </>
          )
        }
      >
        {previewDataset && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#0A0B10] border border-white/[0.06]">
                <p className="text-[#6E7484]">Registros</p>
                <p className="mt-1 font-mono text-white tabular-nums text-sm">
                  {formatNumber(previewDataset.rowCount)}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#0A0B10] border border-white/[0.06]">
                <p className="text-[#6E7484]">Colunas</p>
                <p className="mt-1 font-mono text-white tabular-nums text-sm">
                  {previewDataset.columnCount}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#0A0B10] border border-white/[0.06]">
                <p className="text-[#6E7484]">Tamanho</p>
                <p className="mt-1 text-white text-sm">{previewDataset.sizeLabel}</p>
              </div>
              <div className="p-3 rounded-lg bg-[#0A0B10] border border-white/[0.06]">
                <p className="text-[#6E7484]">Schema</p>
                <p className="mt-1 font-mono text-white text-xs truncate">
                  {previewDataset.schemaName}
                </p>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-white mb-2">Amostra de registros</h3>
              <div className="rounded-lg border border-white/[0.08] overflow-x-auto bg-[#0A0B10]">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[#A0A5B0]">
                      {previewDataset.columns.map((c) => (
                        <th key={c.name} className="px-3 py-2 font-medium whitespace-nowrap">
                          {c.name}{' '}
                          <span className="text-[#6E7484] font-normal">({c.type})</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {previewDataset.rows.slice(0, 8).map((row, idx) => (
                      <tr key={idx}>
                        {previewDataset.columns.map((c) => (
                          <td
                            key={c.name}
                            className="px-3 py-2 text-[#D7DBE3] tabular-nums whitespace-nowrap"
                          >
                            {row[c.name] === null ? '—' : String(row[c.name])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal de confirmação de remoção */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Remover base de dados"
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                if (deleteTarget) {
                  removeDataset(deleteTarget.id);
                  pushToast({
                    type: 'info',
                    title: 'Base removida',
                    message: deleteTarget.name,
                  });
                }
                setDeleteTarget(null);
              }}
            >
              Confirmar remoção
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#C7CBD4] leading-relaxed">
          Deseja remover <strong className="text-white">{deleteTarget?.name}</strong> do catálogo local?
        </p>
      </Modal>

      {/* Modal de nova conexão */}
      <Modal
        open={connModalOpen}
        onClose={() => setConnModalOpen(false)}
        title="Registrar conexão de banco"
        description="Cadastre os metadados da conexão. Credenciais e senhas serão configuradas no servidor backend."
        size="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setConnModalOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" onClick={handleCreateConnection}>
              Salvar perfil
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateConnection} className="space-y-4">
          {connError && <ErrorBanner message={connError} onDismiss={() => setConnError(null)} />}
          <div>
            <label className="block text-xs text-[#A0A5B0] mb-1">Nome da conexão</label>
            <input
              value={connName}
              onChange={(e) => setConnName(e.target.value)}
              placeholder="Ex.: Réplica de Leitura BI"
              className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Motor</label>
              <select
                value={connEngine}
                onChange={(e) => setConnEngine(e.target.value as DatabaseConnection['engine'])}
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
              >
                <option value="PostgreSQL">PostgreSQL</option>
                <option value="BigQuery">BigQuery</option>
                <option value="MySQL">MySQL</option>
                <option value="Snowflake">Snowflake</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Database / Dataset</label>
              <input
                value={connDb}
                onChange={(e) => setConnDb(e.target.value)}
                placeholder="analytics_prod"
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[#A0A5B0] mb-1">Host / Endpoint</label>
            <input
              value={connHost}
              onChange={(e) => setConnHost(e.target.value)}
              placeholder="db.empresa.internal:5432"
              className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
};
