import React, { useRef, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Trash2, Upload } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { parseUploadedText } from '../../services/dataParser';
import { DatasetRecord } from '../../types/platform';
import { formatNumber } from '../../utils/formatters';
import { Button, ErrorBanner, Panel, SectionHeader } from '../ui/Primitives';

const SAMPLE_CSV = `mes,regiao,canal,pedidos,receita
Jan,Sudeste,Site,1420,213000
Fev,Sul,App,1580,244900
Mar,Nordeste,Marketplace,1690,261950
Abr,Sudeste,App,1910,305600
Mai,Centro-Oeste,Site,1740,278400
Jun,Sudeste,App,2180,359700`;

export const ImportDataView: React.FC = () => {
  const { addDataset, setActiveRoute, pushToast } = usePlatform();
  const inputRef = useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<DatasetRecord | null>(null);
  const [customName, setCustomName] = useState('');
  const [customDesc, setCustomDesc] = useState('');

  const handleFile = async (file: File) => {
    setError(null);
    setParsing(true);
    try {
      if (file.size > 15 * 1024 * 1024) {
        throw new Error('O arquivo excede o limite de 15 MB para importação no frontend.');
      }
      const text = await file.text();
      const parsed = parseUploadedText(file.name, text, file.size);
      setPreview(parsed);
      setCustomName(parsed.name);
      setCustomDesc(parsed.description);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao ler arquivo.');
    } finally {
      setParsing(false);
    }
  };

  const handleLoadSample = () => {
    setError(null);
    try {
      const parsed = parseUploadedText(
        'vendas_exemplo_2026.csv',
        SAMPLE_CSV,
        new Blob([SAMPLE_CSV]).size,
        'Amostra gerada para testar o pipeline de importação e análise.'
      );
      setPreview(parsed);
      setCustomName(parsed.name);
      setCustomDesc(parsed.description);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao gerar amostra.');
    }
  };

  const handleConfirmImport = () => {
    if (!preview) return;
    const finalRecord: DatasetRecord = {
      ...preview,
      name: customName.trim() || preview.name,
      description: customDesc.trim() || preview.description,
    };
    addDataset(finalRecord);
    pushToast({
      type: 'success',
      title: 'Base cadastrada com sucesso',
      message: `${finalRecord.name} já está disponível em Banco de dados, SQL e Chat.`,
    });
    setPreview(null);
    setCustomName('');
    setCustomDesc('');
    setActiveRoute('database');
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Importar dados"
        description="Carregue arquivos CSV, TSV, TXT ou JSON com detecção automática de colunas, tipos e validação imediata."
        action={
          <Button variant="secondary" size="sm" onClick={handleLoadSample}>
            <FileSpreadsheet className="w-4 h-4" />
            <span>Carregar CSV de exemplo</span>
          </Button>
        }
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="p-6 lg:col-span-5 space-y-5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) handleFile(f);
            }}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
            }}
            className={`rounded-xl border border-dashed p-8 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-[#00E5FF] bg-[#00E5FF]/[0.06]'
                : 'border-white/[0.15] hover:border-[#00E5FF]/50 bg-[#0C0E15]'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.tsv,.txt,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = '';
              }}
            />
            <Upload className="w-7 h-7 text-[#00E5FF] mx-auto mb-3" />
            <p className="text-sm font-semibold text-white">
              {parsing ? 'Analisando estrutura...' : 'Solte seu arquivo aqui'}
            </p>
            <p className="mt-1.5 text-xs text-[#A0A5B0]">
              ou clique para selecionar do computador
            </p>
            <p className="mt-3 text-[11px] text-[#6E7484]">
              CSV · TSV · JSON · UTF-8 · até 15 MB
            </p>
          </div>

          <div className="space-y-2.5 text-xs text-[#A0A5B0] pt-2 border-t border-white/[0.08]">
            <p className="font-medium text-white">Formatos preparados para backend:</p>
            <p>• Upload direto de CSV, TSV e JSON (ativo localmente agora).</p>
            <p>• Planilhas Excel (.xlsx) e conectores SQL/BigQuery na Etapa 2.</p>
          </div>
        </Panel>

        <Panel className="p-6 lg:col-span-7 space-y-5">
          {!preview ? (
            <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center text-[#A0A5B0]">
              <FileSpreadsheet className="w-8 h-8 text-[#6E7484] mb-3" />
              <p className="text-sm font-medium text-white">
                Pré-visualização do schema
              </p>
              <p className="mt-1 text-xs max-w-sm">
                Envie um arquivo ou carregue a amostra para inspecionar colunas, tipos inferidos e primeiras linhas antes de salvar.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 text-sm text-[#00E5FF] font-medium">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    Arquivo validado · {formatNumber(preview.rowCount)} linhas ·{' '}
                    {preview.columnCount} colunas · {preview.sizeLabel}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="text-xs text-[#A0A5B0] hover:text-rose-400 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Descartar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#A0A5B0] mb-1">Nome da base</label>
                  <input
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A0A5B0] mb-1">Descrição</label>
                  <input
                    value={customDesc}
                    onChange={(e) => setCustomDesc(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
                  />
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-white mb-2">Colunas detectadas</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {preview.columns.map((col) => (
                    <div
                      key={col.name}
                      className="px-3 py-2 rounded-lg bg-[#0D0F17] border border-white/[0.06] text-xs"
                    >
                      <p className="font-mono text-white truncate">{col.name}</p>
                      <p className="text-[#6E7484] mt-0.5">
                        {col.type} · {col.uniqueCount} únicos
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-white/[0.08] overflow-x-auto bg-[#0A0B10]">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[#A0A5B0]">
                      {preview.columns.map((c) => (
                        <th key={c.name} className="px-3 py-2 font-medium whitespace-nowrap">
                          {c.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {preview.rows.slice(0, 5).map((r, i) => (
                      <tr key={i}>
                        {preview.columns.map((c) => (
                          <td
                            key={c.name}
                            className="px-3 py-2 text-[#D7DBE3] tabular-nums whitespace-nowrap"
                          >
                            {r[c.name] === null ? '—' : String(r[c.name])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <Button variant="ghost" size="sm" onClick={() => setPreview(null)}>
                  Cancelar
                </Button>
                <Button size="sm" onClick={handleConfirmImport}>
                  Salvar no catálogo
                </Button>
              </div>
            </>
          )}
        </Panel>
      </div>
    </div>
  );
};
