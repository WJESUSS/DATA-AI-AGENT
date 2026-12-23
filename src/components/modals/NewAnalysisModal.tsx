import React, { useState } from 'react';
import { usePlatform } from '../../context/PlatformContext';
import { runRealAnalysisRun } from '../../services/analysisService';
import { AI_PROVIDER_LABELS, AIProviderId } from '../../types/ai';
import {
  AIProviderChoice,
  AIProviderSelector,
  readSavedProviderChoice,
} from '../ui/AIProviderSelector';
import { ErrorBanner, Modal, Button } from '../ui/Primitives';

const QUICK_PROMPTS = [
  'Identifique os principais picos e tendências da base selecionada.',
  'Compare os segmentos com maior volume e destaque oportunidades.',
  'Resuma indicadores-chave e gere a consulta SQL correspondente.',
];

export const NewAnalysisModal: React.FC = () => {
  const {
    newAnalysisModalOpen,
    setNewAnalysisModalOpen,
    datasets,
    selectedDatasetId,
    setSelectedDatasetId,
    addAnalysis,
    setActiveRoute,
    pushToast,
    setSystemStatus,
  } = usePlatform();

  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<'ia' | 'sql' | 'python'>('ia');
  const [provider, setProvider] = useState<AIProviderChoice>(readSavedProviderChoice);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    if (loading) return;
    setError(null);
    setNewAnalysisModalOpen(false);
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    const dataset = datasets.find((d) => d.id === selectedDatasetId) || datasets[0];
    if (!dataset) {
      setError('Cadastre ou importe ao menos uma base de dados antes de iniciar uma análise.');
      return;
    }
    setLoading(true);
    setError(null);
    setSystemStatus('processing');

    const res = await runRealAnalysisRun(prompt, dataset, mode, provider);
    setLoading(false);
    setSystemStatus('online');

    if (!res.ok || !res.data) {
      setError(res.error || 'Não foi possível concluir a análise.');
      return;
    }

    addAnalysis(res.data);
    const usedProviderLabel =
      res.data.provider && res.data.provider in AI_PROVIDER_LABELS
        ? AI_PROVIDER_LABELS[res.data.provider as AIProviderId]
        : null;
    pushToast({
      type: 'success',
      title: 'Análise concluída',
      message: `${res.data.datasetName}${usedProviderLabel ? ` · ${usedProviderLabel}` : ''} · ${res.durationMs} ms`,
    });
    setPrompt('');
    setNewAnalysisModalOpen(false);
    setActiveRoute('analysis');
  };

  return (
    <Modal
      open={newAnalysisModalOpen}
      onClose={handleClose}
      title="Iniciar nova análise"
      description="Selecione uma base de dados, o modo analítico e descreva sua pergunta."
      size="md"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={handleClose} disabled={loading}>
            Cancelar
          </Button>
          <Button size="sm" type="submit" form="new-analysis-form" loading={loading}>
            Executar análise
          </Button>
        </>
      }
    >
      <form id="new-analysis-form" onSubmit={handleRun} className="space-y-4">
        {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

        <div>
          <label htmlFor="modal-dataset" className="block text-xs font-medium text-ink-muted mb-1.5">
            Base de dados
          </label>
          <select
            id="modal-dataset"
            name="dataset"
            value={selectedDatasetId}
            onChange={(e) => setSelectedDatasetId(e.target.value)}
            className="w-full h-10 px-3 rounded-lg bg-surface-inset border border-line text-sm text-ink focus:outline-none focus:border-brand-blue"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.rowCount.toLocaleString('pt-BR')} linhas)
              </option>
            ))}
          </select>
        </div>

        <div>
          <span id="analysis-mode-label" className="block text-xs font-medium text-ink-muted mb-1.5">
            Motor analítico
          </span>
          <div role="group" aria-labelledby="analysis-mode-label" className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'ia', label: 'Agente IA' },
                { id: 'sql', label: 'SQL' },
                { id: 'python', label: 'Python' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={mode === opt.id}
                onClick={() => setMode(opt.id)}
                className={`h-9 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  mode === opt.id
                    ? 'bg-brand-blue/[0.12] border-brand-blue/50 text-ink'
                    : 'bg-surface-inset border-line text-ink-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <AIProviderSelector
          id="modal-ai-provider"
          value={provider}
          onChange={setProvider}
          disabled={loading}
        />

        <div>
          <label htmlFor="modal-prompt" className="block text-xs font-medium text-ink-muted mb-1.5">
            Pergunta ou objetivo
          </label>
          <textarea
            id="modal-prompt"
            name="prompt"
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ex.: Quais regiões concentram o maior crescimento de receita e margem nos últimos meses?"
            className="w-full p-3 rounded-lg bg-surface-inset border border-line text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue resize-none"
          />
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setPrompt(q)}
                className="text-left text-[11px] px-2.5 py-1 rounded-md bg-fill-subtle hover:bg-fill-hover text-ink-muted hover:text-ink border border-line transition-colors cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </form>
    </Modal>
  );
};
