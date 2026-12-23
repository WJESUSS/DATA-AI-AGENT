import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  BookOpen,
  CheckCircle2,
  Loader2,
  Pencil,
  Play,
  Plus,
  X,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { MetricDefinitionRecord } from '../../types/platform';
import {
  archiveMetric,
  createMetric,
  listMetrics,
  updateMetric,
  validateMetric,
} from '../../services/metricsApi';
import { Button, ErrorBanner, Panel } from '../ui/Primitives';

interface MetricFormState {
  id: string;
  name: string;
  description: string;
  aliases: string;
  formula: string;
  timeGranularity: string;
  datasetId: string;
}

const EMPTY_FORM: MetricFormState = {
  id: '',
  name: '',
  description: '',
  aliases: '',
  formula: '',
  timeGranularity: '',
  datasetId: '',
};

interface ValidationPreview {
  metricId: string;
  version: number;
  snapshot: { datasetName: string; columns: string[]; rowCount: number; executedAt: string };
  preview: { columns: string[]; rows: unknown[][]; rowCount: number; truncated: boolean };
}

export const MetricsGlossaryPanel: React.FC = () => {
  const { backendDatasets, pushToast } = usePlatform();

  const [metrics, setMetrics] = useState<MetricDefinitionRecord[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<MetricFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [validatingId, setValidatingId] = useState('');
  const [preview, setPreview] = useState<ValidationPreview | null>(null);

  const load = useCallback(
    async (withArchived = false) => {
      setLoading(true);
      setError(null);
      try {
        setMetrics(await listMetrics(withArchived));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Falha ao carregar métricas.');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void load(includeArchived);
  }, [load, includeArchived]);

  const startEdit = (metric: MetricDefinitionRecord) => {
    const version = metric.versions.find((v) => v.version === metric.currentVersion) || metric.versions.at(-1);
    setForm({
      id: metric.id,
      name: metric.name,
      description: version?.description || '',
      aliases: (metric.aliases || []).join(', '),
      formula: version?.formula || '',
      timeGranularity: version?.timeGranularity || '',
      datasetId: '',
    });
    setPreview(null);
  };

  const handleSave = async () => {
    if (!form.name.trim() || !form.formula.trim()) {
      setError('Informe o nome e a fórmula SQL da métrica.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        formula: form.formula.trim(),
        aliases: form.aliases
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean),
        timeGranularity: form.timeGranularity.trim() || undefined,
        datasetId: form.datasetId || undefined,
      };
      const saved = form.id ? await updateMetric(form.id, payload) : await createMetric(payload);
      pushToast({
        type: 'success',
        title: form.id ? 'Métrica versionada' : 'Métrica criada',
        message: `${saved.name} · versão ${saved.currentVersion}`,
      });
      setForm(EMPTY_FORM);
      await load(includeArchived);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar métrica.');
    } finally {
      setSaving(false);
    }
  };

  const handleValidate = async (id: string) => {
    setValidatingId(id);
    setError(null);
    setPreview(null);
    try {
      const result = await validateMetric(id, form.datasetId || undefined);
      setPreview(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao validar a fórmula.');
    } finally {
      setValidatingId('');
    }
  };

  const handleArchive = async (metric: MetricDefinitionRecord) => {
    if (!window.confirm(`Arquivar a métrica "${metric.name}"? O histórico de versões é preservado.`)) return;
    try {
      await archiveMetric(metric.id);
      pushToast({ type: 'success', title: 'Métrica arquivada', message: metric.name });
      await load(includeArchived);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao arquivar métrica.');
    }
  };

  const inputClass =
    'w-full h-9 px-2.5 rounded-lg bg-surface-inset border border-line text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue';

  return (
    <Panel className="p-5 sm:p-6 space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-brand-blue" />
          <div>
            <h2 className="text-base font-semibold text-ink">Glossário de métricas</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Camada semântica versionada por workspace. O agente SQL usa a fórmula oficial quando a pergunta cita a métrica.
              {!form.id && ' Toda alteração cria uma nova versão; nada é sobrescrito.'}
            </p>
          </div>
        </div>
        <label className="flex items-center gap-1.5 text-[11px] text-ink-muted cursor-pointer">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => setIncludeArchived(e.target.checked)}
            className="accent-[#3478F6]"
          />
          Mostrar arquivadas
        </label>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {/* Formulário */}
      <div className="rounded-xl border border-line bg-surface-inset/60 p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="sm:col-span-2">
            <label className="block text-[11px] text-ink-subtle mb-1">Nome da métrica *</label>
            <input
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="Ex.: Receita líquida"
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-[11px] text-ink-subtle mb-1">Aliases (vírgula)</label>
            <input
              value={form.aliases}
              onChange={(e) => setForm((p) => ({ ...p, aliases: e.target.value }))}
              placeholder="faturamento, receita"
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-[11px] text-ink-subtle mb-1">Granularidade</label>
            <input
              value={form.timeGranularity}
              onChange={(e) => setForm((p) => ({ ...p, timeGranularity: e.target.value }))}
              placeholder="mensal, diária…"
              className={inputClass}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] text-ink-subtle mb-1">Base para validar a fórmula</label>
            <select
              value={form.datasetId}
              onChange={(e) => setForm((p) => ({ ...p, datasetId: e.target.value }))}
              className={inputClass}
            >
              <option value="">Qualquer base da sessão</option>
              {backendDatasets.map((ds) => (
                <option key={ds.id} value={ds.id}>{ds.name}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] text-ink-subtle mb-1">Descrição</label>
            <input
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="O que esta métrica representa"
              className={inputClass}
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <label className="block text-[11px] text-ink-subtle mb-1">
              Fórmula SQL (somente leitura, executada de verdade antes de salvar) *
            </label>
            <textarea
              value={form.formula}
              onChange={(e) => setForm((p) => ({ ...p, formula: e.target.value }))}
              rows={3}
              placeholder="SELECT SUM(receita) AS valor FROM nome_da_tabela"
              className="w-full px-2.5 py-2 rounded-lg bg-surface-inset border border-line text-xs font-mono text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : form.id ? <CheckCircle2 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{form.id ? 'Salvar nova versão' : 'Criar métrica'}</span>
          </Button>
          {form.id && (
            <Button size="sm" variant="secondary" onClick={() => { setForm(EMPTY_FORM); setPreview(null); }}>
              <X className="w-4 h-4" />
              <span>Cancelar edição</span>
            </Button>
          )}
        </div>
      </div>

      {/* Lista */}
      {loading ? (
        <div className="flex items-center gap-2 text-xs text-ink-muted py-4">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando métricas…
        </div>
      ) : metrics.length === 0 ? (
        <p className="text-xs text-ink-muted py-2">
          Nenhuma métrica definida ainda. Crie a primeira acima para padronizar as respostas do agente SQL.
        </p>
      ) : (
        <div className="divide-y divide-line">
          {metrics.map((metric) => {
            const version = metric.versions.find((v) => v.version === metric.currentVersion) || metric.versions.at(-1);
            return (
              <div key={metric.id} className="py-3 space-y-1">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-ink">{metric.name}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded border border-brand-blue/40 text-brand-blue font-mono">
                      v{metric.currentVersion}
                    </span>
                    {metric.archived && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded border border-line text-ink-subtle">arquivada</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleValidate(metric.id)}
                      disabled={validatingId === metric.id}
                      className="h-7 px-2 rounded-md border border-line text-[11px] text-ink-muted hover:text-ink hover:border-brand-blue/40 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {validatingId === metric.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                      Validar
                    </button>
                    {!metric.archived && (
                      <>
                        <button
                          type="button"
                          onClick={() => startEdit(metric)}
                          className="h-7 px-2 rounded-md border border-line text-[11px] text-ink-muted hover:text-ink hover:border-brand-blue/40 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" /> Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleArchive(metric)}
                          className="h-7 px-2 rounded-md border border-line text-[11px] text-ink-muted hover:text-status-warning hover:border-status-warning/40 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Archive className="w-3 h-3" /> Arquivar
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-ink-muted font-mono truncate" title={version?.formula}>
                  {version?.formula}
                </p>
                <p className="text-[11px] text-ink-subtle">
                  {metric.aliases.length > 0 && <>aliases: {metric.aliases.join(', ')} · </>}
                  {version?.validation
                    ? `validada em ${version.validation.datasetName} (${version.validation.rowCount} linha(s), ${version.validation.columns.length} coluna(s)) em ${new Date(version.validation.executedAt).toLocaleString('pt-BR')}`
                    : 'sem validação registrada'}
                  {' · '}
                  {metric.versions.length} versão(ões)
                </p>
              </div>
            );
          })}
        </div>
      )}

      {preview && (
        <div className="rounded-xl border border-status-success/40 bg-status-success/5 p-3.5 space-y-2">
          <p className="text-xs font-semibold text-ink">
            Fórmula executada com sucesso · v{preview.version} · {preview.snapshot.datasetName}
          </p>
          <p className="text-[11px] text-ink-muted">
            {preview.snapshot.rowCount} linha(s) · colunas: {preview.snapshot.columns.join(', ') || '—'}
          </p>
          {preview.preview.rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="text-[11px]">
                <thead>
                  <tr className="text-left text-ink-subtle border-b border-line">
                    {preview.preview.columns.map((c) => <th key={c} className="py-1 pr-3 font-medium">{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {preview.preview.rows.map((row, i) => (
                    <tr key={i} className="border-b border-line/50">
                      {row.map((cell, j) => (
                        <td key={j} className="py-1 pr-3 text-ink-muted font-mono">{String(cell ?? 'NULL')}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
};
