import React, { useCallback, useEffect, useState } from 'react';
import { Check, Download, Loader2, ShieldCheck, X } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { CorrectionStatus, SqlCorrectionExample } from '../../types/platform';
import { exportCorrections, listCorrections, reviewCorrection } from '../../services/correctionsApi';
import { ErrorBanner, Panel } from '../ui/Primitives';

const STATUS_LABEL: Record<CorrectionStatus, string> = {
  pending: 'pendente',
  approved: 'aprovada',
  rejected: 'rejeitada',
};

const STATUS_STYLE: Record<CorrectionStatus, string> = {
  pending: 'border-status-warning/40 text-status-warning',
  approved: 'border-status-success/40 text-status-success',
  rejected: 'border-line text-ink-subtle',
};

export const SqlCorrectionsPanel: React.FC = () => {
  const { pushToast } = usePlatform();
  const [corrections, setCorrections] = useState<SqlCorrectionExample[]>([]);
  const [filter, setFilter] = useState<CorrectionStatus | ''>('pending');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async (status: CorrectionStatus | '') => {
    setLoading(true);
    setError(null);
    try {
      setCorrections(await listCorrections(status || undefined));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao listar correções.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [load, filter]);

  const review = async (correction: SqlCorrectionExample, decision: 'approve' | 'reject') => {
    let note: string | undefined;
    if (decision === 'reject') {
      const reason = window.prompt('Motivo da rejeição (opcional):');
      if (reason === null) return;
      note = reason.trim() || undefined;
    }
    setBusyId(correction.id);
    setError(null);
    try {
      const updated = await reviewCorrection(correction.id, decision, note);
      pushToast({
        type: 'success',
        title: decision === 'approve' ? 'Correção aprovada' : 'Correção rejeitada',
        message: updated.question,
      });
      await load(filter);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao revisar correção.');
    } finally {
      setBusyId('');
    }
  };

  const handleExport = async () => {
    try {
      const examples = await exportCorrections();
      const blob = new Blob([JSON.stringify(examples, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `correcoes-aprovadas-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      pushToast({
        type: 'info',
        title: 'Correções exportadas',
        message: `${examples.length} exemplo(s) prontos para a suíte de avaliação.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao exportar correções.');
    }
  };

  return (
    <Panel className="p-5 sm:p-6 space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-brand-purple" />
          <div>
            <h2 className="text-base font-semibold text-ink">Correções SQL aprovadas</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Correções enviadas pelo chat ficam pendentes até a aprovação. Só as aprovadas viram exemplos para o agente SQL, sempre no mesmo workspace.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleExport()}
          className="h-8 px-2.5 rounded-md border border-line text-[11px] text-ink-muted hover:text-ink hover:border-brand-blue/40 inline-flex items-center gap-1 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" /> Exportar para avaliação
        </button>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        {([['pending', 'Pendentes'], ['approved', 'Aprovadas'], ['rejected', 'Rejeitadas'], ['', 'Todas']] as [CorrectionStatus | '', string][]).map(([value, label]) => (
          <button
            key={label}
            type="button"
            onClick={() => setFilter(value)}
            className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer transition-colors ${
              filter === value
                ? 'border-brand-blue/40 bg-brand-blue/10 text-ink'
                : 'border-line text-ink-muted hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-ink-muted py-4">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando correções…
        </div>
      ) : corrections.length === 0 ? (
        <p className="text-xs text-ink-muted py-2">
          Nenhuma correção {filter ? STATUS_LABEL[filter] : ''} neste workspace.
        </p>
      ) : (
        <div className="divide-y divide-line">
          {corrections.map((correction) => (
            <div key={correction.id} className="py-3 space-y-1.5">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="min-w-0">
                  <p className="text-sm text-ink">{correction.question}</p>
                  <p className="text-[11px] text-ink-subtle">
                    {new Date(correction.createdAt).toLocaleString('pt-BR')} · por {correction.createdBy}
                    {correction.reviewedBy && ` · revisada por ${correction.reviewedBy}`}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={`text-[10px] px-1.5 py-0.5 rounded border ${STATUS_STYLE[correction.status]}`}>
                    {STATUS_LABEL[correction.status]}
                  </span>
                  {correction.status !== 'approved' && (
                    <button
                      type="button"
                      disabled={busyId === correction.id}
                      onClick={() => void review(correction, 'approve')}
                      className="h-7 px-2 rounded-md border border-line text-[11px] text-ink-muted hover:text-status-success hover:border-status-success/40 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {busyId === correction.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />} Aprovar
                    </button>
                  )}
                  {correction.status !== 'rejected' && (
                    <button
                      type="button"
                      disabled={busyId === correction.id}
                      onClick={() => void review(correction, 'reject')}
                      className="h-7 px-2 rounded-md border border-line text-[11px] text-ink-muted hover:text-status-warning hover:border-status-warning/40 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <X className="w-3 h-3" /> Rejeitar
                    </button>
                  )}
                </div>
              </div>
              <pre className="text-[11px] text-ink-muted font-mono bg-surface-inset border border-line rounded-lg px-2.5 py-2 overflow-x-auto whitespace-pre-wrap">
                {correction.correctedSql}
              </pre>
              <p className="text-[11px] text-ink-subtle">
                {correction.validation
                  ? `SQL executado em ${correction.validation.datasetName} (${correction.validation.rowCount} linha(s)) em ${new Date(correction.validation.executedAt).toLocaleString('pt-BR')}`
                  : 'SQL ainda não validado'}
                {correction.notes && ` · nota: ${correction.notes}`}
                {correction.reviewNote && ` · revisão: ${correction.reviewNote}`}
              </p>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
};
