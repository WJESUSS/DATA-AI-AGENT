import React, { useState } from 'react';
import { Download, Eye, FileBarChart2, Plus } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { ReportItem } from '../../types/platform';
import { downloadTextFile, formatDateTime, uid } from '../../utils/formatters';
import { Button, ErrorBanner, Modal, Panel, SectionHeader } from '../ui/Primitives';

export const ReportsView: React.FC = () => {
  const { reports, addReport, datasets, settings, pushToast } = usePlatform();
  const [selectedReport, setSelectedReport] = useState<ReportItem | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Receita & Crescimento');
  const [format, setFormat] = useState<ReportItem['format']>('PDF / Executivo');
  const [datasetId, setDatasetId] = useState(datasets[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);

  const handleDownload = (rep: ReportItem) => {
    const content = [
      `# ${rep.title}`,
      `Categoria: ${rep.category}`,
      `Base: ${rep.datasetName}`,
      `Autor: ${rep.author}`,
      `Gerado em: ${formatDateTime(rep.createdAt)}`,
      '',
      '## Resumo Executivo',
      rep.executiveSummary,
      '',
      '## Destaques',
      ...rep.highlights.map((h) => `- ${h}`),
      '',
      '## Recomendações',
      ...rep.recommendations.map((r) => `- ${r}`),
    ].join('\n');
    downloadTextFile(
      `${rep.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.md`,
      content,
      'text/markdown;charset=utf-8'
    );
    pushToast({ type: 'success', title: 'Relatório exportado', message: rep.title });
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Informe um título para o relatório.');
      return;
    }
    const ds = datasets.find((d) => d.id === datasetId) || datasets[0];
    const rep: ReportItem = {
      id: uid('rep'),
      title: title.trim(),
      category,
      datasetName: ds?.name ?? 'Base local',
      author: settings.userName,
      createdAt: new Date().toISOString(),
      format,
      status: 'ready',
      executiveSummary: `Relatório consolidado a partir de ${ds?.rowCount.toLocaleString('pt-BR') ?? 0} registros da base "${ds?.name ?? 'selecionada'}". Estrutura pronta para geração narrativa automática via Gemini na próxima etapa.`,
      highlights: [
        `Foram catalogadas ${ds?.columnCount ?? 0} colunas estruturadas na base de referência.`,
        'Nenhuma inconsistência crítica encontrada no preview inicial.',
      ],
      recommendations: [
        'Validar métricas prioritárias com a equipe responsável.',
        'Conectar endpoint de backend para agendamento recorrente.',
      ],
      metrics: [
        { label: 'Registros', value: (ds?.rowCount ?? 0).toLocaleString('pt-BR') },
        { label: 'Colunas', value: String(ds?.columnCount ?? 0) },
        { label: 'Status', value: 'Pronto' },
      ],
    };
    addReport(rep);
    setTitle('');
    setError(null);
    setCreateOpen(false);
    setSelectedReport(rep);
    pushToast({ type: 'success', title: 'Relatório criado', message: rep.title });
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Relatórios"
        description="Consulte resumos executivos, leia os destaques em janela dedicada e exporte relatórios estruturados."
        action={
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" />
            <span>Gerar relatório</span>
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {reports.map((rep) => (
          <Panel key={rep.id} className="p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-3 text-xs text-[#A0A5B0]">
                <span>{rep.category}</span>
                <span>{rep.status === 'ready' ? 'Publicado' : 'Rascunho'}</span>
              </div>
              <h3 className="mt-2 text-base font-semibold text-white">{rep.title}</h3>
              <p className="mt-2 text-sm text-[#A0A5B0] line-clamp-2 leading-relaxed">
                {rep.executiveSummary}
              </p>
            </div>

            <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-[#6E7484]">
                {rep.format} · {formatDateTime(rep.createdAt)}
              </span>
              <div className="flex items-center gap-1.5">
                <Button variant="ghost" size="sm" onClick={() => handleDownload(rep)}>
                  <Download className="w-3.5 h-3.5" />
                  <span>Baixar</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setSelectedReport(rep)}>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Abrir</span>
                </Button>
              </div>
            </div>
          </Panel>
        ))}
      </div>

      {/* Modal de leitura (bem dimensionado: max-w-3xl) */}
      <Modal
        open={Boolean(selectedReport)}
        onClose={() => setSelectedReport(null)}
        title={selectedReport?.title ?? ''}
        description={
          selectedReport
            ? `${selectedReport.datasetName} · ${selectedReport.format} · ${selectedReport.author}`
            : undefined
        }
        size="xl"
        footer={
          selectedReport && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setSelectedReport(null)}>
                Fechar
              </Button>
              <Button size="sm" onClick={() => handleDownload(selectedReport)}>
                <Download className="w-3.5 h-3.5" />
                <span>Exportar Markdown</span>
              </Button>
            </>
          )
        }
      >
        {selectedReport && (
          <div className="space-y-5 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {selectedReport.metrics.map((m) => (
                <div
                  key={m.label}
                  className="p-3.5 rounded-lg bg-[#0A0B10] border border-white/[0.08]"
                >
                  <p className="text-xs text-[#A0A5B0]">{m.label}</p>
                  <p className="mt-1 font-display text-xl font-semibold text-white tabular-nums">
                    {m.value}
                  </p>
                  {m.delta && <p className="text-xs text-[#00E5FF] tabular-nums">{m.delta}</p>}
                </div>
              ))}
            </div>

            <div>
              <h4 className="font-semibold text-white mb-1.5">Resumo executivo</h4>
              <p className="text-[#C7CBD4] leading-relaxed">
                {selectedReport.executiveSummary}
              </p>
            </div>

            <div>
              <h4 className="font-semibold text-white mb-1.5">Principais destaques</h4>
              <ul className="space-y-1.5 text-[#A0A5B0] list-disc list-inside">
                {selectedReport.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="font-semibold text-white mb-1.5">Recomendações</h4>
              <ul className="space-y-1.5 text-[#A0A5B0] list-disc list-inside">
                {selectedReport.recommendations.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal de criação */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Gerar novo relatório"
        description="Crie um resumo executivo estruturado vinculado a uma base do catálogo."
        size="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" onClick={handleCreate}>
              <FileBarChart2 className="w-3.5 h-3.5" />
              <span>Gerar</span>
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
          <div>
            <label className="block text-xs text-[#A0A5B0] mb-1">Título do relatório</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Fechamento Comercial Trimestral"
              className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Categoria</label>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1">Formato</label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as ReportItem['format'])}
                className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
              >
                <option value="PDF / Executivo">PDF / Executivo</option>
                <option value="Markdown / Técnico">Markdown / Técnico</option>
                <option value="CSV / Dados">CSV / Dados</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs text-[#A0A5B0] mb-1">Base de referência</label>
            <select
              value={datasetId}
              onChange={(e) => setDatasetId(e.target.value)}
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
