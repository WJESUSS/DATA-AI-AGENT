import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  TableProperties,
  Upload,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { uploadDatasetWithProgress } from '../../services/datasetApi';
import { BackendDatasetRecord } from '../../types/platform';
import { formatFileSize, formatNumber } from '../../utils/formatters';
import { Button, ErrorBanner, Panel, SectionHeader } from '../ui/Primitives';

const ACCEPTED_EXTENSIONS = ['.csv', '.xlsx', '.xls'];
const MAX_SIZE_BYTES = 25 * 1024 * 1024;

function validateFile(file: File): string | null {
  const lower = file.name.toLowerCase();
  const hasValidExt = ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!hasValidExt) {
    return 'Formato não suportado. Envie arquivos CSV (.csv) ou Excel (.xlsx, .xls).';
  }
  if (file.size === 0) {
    return 'O arquivo selecionado está vazio.';
  }
  if (file.size > MAX_SIZE_BYTES) {
    return 'O arquivo excede o limite máximo de 25 MB.';
  }
  return null;
}

export const ImportDataView: React.FC = () => {
  const {
    backendDatasets,
    upsertBackendDataset,
    setActiveExplorerDatasetId,
    setActiveRoute,
    logActivity,
    pushToast,
    setSystemStatus,
  } = usePlatform();

  const inputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [customName, setCustomName] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState<'idle' | 'uploading' | 'processing' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [uploadedResult, setUploadedResult] = useState<BackendDatasetRecord | null>(null);

  const pickFile = (file: File) => {
    setError(null);
    setUploadedResult(null);
    setProgress(0);
    setStage('idle');

    const validationError = validateFile(file);
    if (validationError) {
      setSelectedFile(null);
      setError(validationError);
      return;
    }

    setSelectedFile(file);
    const base = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
    setCustomName(base ? base.charAt(0).toUpperCase() + base.slice(1) : '');
  };

  const handleProcessUpload = async () => {
    if (!selectedFile) {
      setError('Selecione ou arraste um arquivo CSV, XLSX ou XLS antes de enviar.');
      return;
    }

    setUploading(true);
    setError(null);
    setProgress(6);
    setStage('uploading');
    setSystemStatus('processing');

    try {
      const dataset = await uploadDatasetWithProgress(
        selectedFile,
        {
          name: customName.trim() || undefined,
          description: customDesc.trim() || undefined,
        },
        (pct, currentStage) => {
          setProgress(pct);
          setStage(currentStage);
        }
      );

      upsertBackendDataset(dataset);
      setUploadedResult(dataset);
      setStage('done');
      setSelectedFile(null);
      setCustomDesc('');
      logActivity({
        type: 'import',
        title: `Arquivo processado: ${dataset.name}`,
        description: `${formatNumber(dataset.profile.rowCount)} linhas · ${dataset.profile.columnCount} colunas · qualidade ${dataset.profile.qualityScore}%`,
        route: 'explorer',
      });
      pushToast({
        type: 'success',
        title: 'Dados interpretados com Pandas',
        message: `${dataset.name} pronto no Explorador de Dados.`,
      });
    } catch (err) {
      setStage('idle');
      setProgress(0);
      setError(err instanceof Error ? err.message : 'Erro ao processar arquivo no backend.');
    } finally {
      setUploading(false);
      setSystemStatus('online');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Importar dados"
        description="Envie arquivos CSV, XLSX ou XLS reais para interpretação, validação, profiling e tratamento automático com Python e Pandas no servidor."
        action={
          backendDatasets.length > 0 && (
            <Button variant="secondary" size="sm" onClick={() => setActiveRoute('explorer')}>
              <TableProperties className="w-4 h-4" />
              <span>Abrir Explorador ({backendDatasets.length})</span>
            </Button>
          )
        }
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Área de upload */}
        <Panel className="p-6 lg:col-span-7 space-y-5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!uploading) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (uploading) return;
              const f = e.dataTransfer.files?.[0];
              if (f) pickFile(f);
            }}
            onClick={() => !uploading && inputRef.current?.click()}
            role="button"
            tabIndex={0}
            aria-disabled={uploading}
            onKeyDown={(e) => {
              if (!uploading && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            className={`rounded-xl border border-dashed p-9 text-center transition-colors ${
              uploading
                ? 'border-brand-purple/50 bg-brand-purple/[0.05] cursor-wait'
                : isDragging
                ? 'border-brand-blue bg-brand-blue/[0.07] cursor-pointer'
                : 'border-line hover:border-brand-blue/55 bg-surface-inset cursor-pointer'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              disabled={uploading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) pickFile(f);
                e.target.value = '';
              }}
            />
            <Upload className="w-8 h-8 text-brand-blue mx-auto mb-3" />
            <p className="text-base font-semibold text-ink">
              Arraste e solte seu arquivo aqui
            </p>
            <p className="mt-1.5 text-sm text-ink-muted">
              ou clique para selecionar do computador
            </p>
            <p className="mt-3 text-xs text-ink-subtle">
              Formatos aceitos: CSV, XLSX e XLS · Tamanho máximo: 25 MB
            </p>
          </div>

          {/* Arquivo selecionado */}
          {selectedFile && !uploading && (
            <div className="space-y-4 pt-2 border-t border-line">
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-surface-inset border border-line">
                <div className="flex items-center gap-3 min-w-0">
                  <FileSpreadsheet className="w-5 h-5 text-brand-blue shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink truncate">{selectedFile.name}</p>
                    <p className="text-xs text-ink-subtle tabular-nums">
                      {formatFileSize(selectedFile.size)} · pronto para validação e processamento Pandas
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    setError(null);
                  }}
                  className="text-xs text-ink-muted hover:text-ink cursor-pointer shrink-0"
                >
                  Trocar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="imp-name" className="block text-xs text-ink-muted mb-1">
                    Nome da base
                  </label>
                  <input
                    id="imp-name"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="Nome de identificação"
                    className="w-full h-9 px-3 rounded-lg bg-surface-inset border border-line text-sm text-ink focus:outline-none focus:border-brand-blue"
                  />
                </div>
                <div>
                  <label htmlFor="imp-desc" className="block text-xs text-ink-muted mb-1">
                    Descrição (opcional)
                  </label>
                  <input
                    id="imp-desc"
                    value={customDesc}
                    onChange={(e) => setCustomDesc(e.target.value)}
                    placeholder="Contexto para facilitar análises com IA"
                    className="w-full h-9 px-3 rounded-lg bg-surface-inset border border-line text-sm text-ink focus:outline-none focus:border-brand-blue"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2.5">
                <Button variant="ghost" size="sm" onClick={() => setSelectedFile(null)}>
                  Cancelar
                </Button>
                <Button size="sm" onClick={handleProcessUpload}>
                  Enviar e processar com Pandas
                </Button>
              </div>
            </div>
          )}

          {/* Barra de progresso real */}
          {(uploading || stage === 'done') && (
            <div className="p-4 rounded-xl bg-surface-inset border border-line space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span aria-live="polite" className="text-ink font-medium">
                  {stage === 'uploading' && 'Enviando arquivo para o servidor…'}
                  {stage === 'processing' && 'Interpretando colunas, tipos, nulos e estatísticas (Pandas)…'}
                  {stage === 'done' && 'Processamento concluído'}
                </span>
                <span className="font-mono text-brand-blue tabular-nums">{progress}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="Progresso do processamento do arquivo"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
                className="w-full h-2 rounded-full bg-fill-hover overflow-hidden"
              >
                <div
                  className="h-full rounded-full transition-[width] duration-300 ease-out"
                  style={{
                    width: `${progress}%`,
                    background:
                      stage === 'done'
                        ? 'var(--brand-blue)'
                        : 'linear-gradient(90deg, var(--brand-blue) 0%, var(--brand-purple) 100%)',
                  }}
                />
              </div>
            </div>
          )}

          {/* Resumo imediato após upload */}
          {uploadedResult && (
            <div
              role="status"
              className="p-5 rounded-xl bg-surface-inset border border-brand-blue/30 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-brand-blue shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-ink">{uploadedResult.name}</p>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {uploadedResult.originalFileName} · {uploadedResult.sizeLabel} · armazenado com segurança na sua sessão
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-surface-inset border border-line">
                  <p className="text-ink-subtle">Linhas</p>
                  <p className="mt-1 font-mono text-base font-semibold text-ink tabular-nums">
                    {formatNumber(uploadedResult.profile.rowCount)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-surface-inset border border-line">
                  <p className="text-ink-subtle">Colunas</p>
                  <p className="mt-1 font-mono text-base font-semibold text-ink tabular-nums">
                    {uploadedResult.profile.columnCount}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-surface-inset border border-line">
                  <p className="text-ink-subtle">Nulos / Duplic.</p>
                  <p className="mt-1 font-mono text-base font-semibold text-ink tabular-nums">
                    {formatNumber(uploadedResult.profile.totalNullCount)} /{' '}
                    {formatNumber(uploadedResult.profile.duplicateRowCount)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-surface-inset border border-line">
                  <p className="text-ink-subtle">Qualidade</p>
                  <p className="mt-1 font-mono text-base font-semibold text-brand-blue tabular-nums">
                    {uploadedResult.profile.qualityScore}%
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2.5">
                <Button
                  size="sm"
                  onClick={() => {
                    setActiveExplorerDatasetId(uploadedResult.id);
                    setActiveRoute('explorer');
                  }}
                >
                  <span>Explorar e tratar dados</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          )}
        </Panel>

        {/* Painel informativo + bases já enviadas na sessão */}
        <div className="lg:col-span-5 space-y-4">
          <Panel className="p-5 space-y-3">
            <h2 className="text-sm font-semibold text-ink">
              O que o motor Python/Pandas analisa automaticamente
            </h2>
            <ul className="space-y-2 text-xs text-ink-muted leading-relaxed">
              <li>• Validação de formato, assinatura de arquivo e codificação (UTF-8 / Latin-1 / CP1252).</li>
              <li>• Detecção de delimitador em CSV (<code className="font-mono text-ink">, ; tab |</code>) e abas em Excel.</li>
              <li>• Inferência de tipos: inteiro, decimal, texto, data e booleano.</li>
              <li>• Contagem de valores nulos, linhas duplicadas e inconsistências por coluna.</li>
              <li>• Estatísticas descritivas (média, mediana, desvio padrão, quartis e outliers IQR).</li>
              <li>• Metadados estruturados prontos para consultas e análises via Gemini.</li>
            </ul>
          </Panel>

          <Panel className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-line">
              <h2 className="text-sm font-semibold text-ink">
                Arquivos desta sessão ({backendDatasets.length})
              </h2>
            </div>
            {backendDatasets.length === 0 ? (
              <p className="p-5 text-xs text-ink-subtle leading-relaxed">
                Nenhum arquivo real foi importado nesta sessão ainda. Envie um arquivo CSV, XLSX ou XLS ao lado para começar.
              </p>
            ) : (
              <div className="divide-y divide-line max-h-[280px] overflow-y-auto">
                {backendDatasets.map((ds) => (
                  <button
                    key={ds.id}
                    type="button"
                    onClick={() => {
                      setActiveExplorerDatasetId(ds.id);
                      setActiveRoute('explorer');
                    }}
                    className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-fill-subtle transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">{ds.name}</p>
                      <p className="text-xs text-ink-subtle tabular-nums">
                        {ds.sourceType.toUpperCase()} · {ds.sizeLabel} ·{' '}
                        {formatNumber(ds.profile.rowCount)} linhas
                      </p>
                    </div>
                    <span className="text-xs font-mono text-brand-blue tabular-nums shrink-0">
                      {ds.profile.qualityScore}%
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
};
