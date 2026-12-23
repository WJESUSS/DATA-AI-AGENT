import {
  BackendDatasetRecord,
  CleaningPlan,
  DatasetColumn,
  DatasetRecord,
  GeminiDatasetContext,
  TransformPreviewResult,
} from '../types/platform';
import { getIdTokenHeader } from './firebase';
import { clearGetResponseCache, ensureCsrfToken } from './httpClient';
import { parseApiJson } from './apiResponse';

const BASE_HEADERS = {
  'X-Requested-With': 'XMLHttpRequest',
};

function mapColumnType(pyType: string): DatasetColumn['type'] {
  if (pyType === 'integer' || pyType === 'float' || pyType === 'number') return 'number';
  if (pyType === 'datetime' || pyType === 'date') return 'date';
  if (pyType === 'boolean') return 'boolean';
  return 'string';
}

export function backendToPlatformDataset(b: BackendDatasetRecord): DatasetRecord {
  return {
    id: b.id,
    name: b.name,
    description: b.description,
    sourceType: b.sourceType,
    rowCount: b.profile.rowCount,
    columnCount: b.profile.columnCount,
    sizeLabel: b.sizeLabel,
    updatedAt: b.updatedAt,
    status: 'ready',
    schemaName: `session.${b.id}`,
    columns: b.profile.columns.map((c) => ({
      ...c,
      type: mapColumnType(c.type),
    })),
    rows: b.profile.rows,
    isUploaded: true,
    isBackendStored: true,
    qualityScore: b.profile.qualityScore,
  };
}

function parseNonJsonError(status: number, bodyText: string): string {
  const looksHtml = /<!doctype html|<html/i.test(bodyText);
  if (status === 413) {
    return 'O arquivo excede o limite de tamanho aceito pelo servidor ou proxy.';
  }
  if (status === 502 || status === 503 || status === 504) {
    return `Servidor indisponível ou tempo limite excedido (HTTP ${status}). Tente novamente ou reduza o tamanho do arquivo.`;
  }
  if (status === 404 || status === 405 || looksHtml) {
    return `Backend de processamento (Express + Python/Pandas) não encontrado neste endereço (HTTP ${status}). Na Vercel, apenas o frontend estático é publicado — execute o servidor completo em um host com Node.js e Python 3.`;
  }
  return `Resposta inesperada do servidor ao processar o arquivo (HTTP ${status || 'desconhecido'}).`;
}

export async function listBackendDatasets(): Promise<BackendDatasetRecord[]> {
  const res = await fetch('/api/datasets', {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{ ok: boolean; datasets?: BackendDatasetRecord[] }>(
    res,
    'Falha ao carregar bases da sessão.'
  );
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao carregar bases da sessão.');
  }
  return data.datasets || [];
}

/**
 * Envia arquivo CSV/XLSX/XLS com progresso real de upload via XMLHttpRequest
 * para o backend Express + Python/Pandas.
 */
export function uploadDatasetWithProgress(
  file: File,
  options: { name?: string; description?: string; sheetName?: string },
  onProgress: (percent: number, stage: 'uploading' | 'processing') => void
): Promise<BackendDatasetRecord> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', file);
    if (options.name?.trim()) formData.append('name', options.name.trim());
    if (options.description?.trim()) formData.append('description', options.description.trim());
    if (options.sheetName?.trim()) formData.append('sheetName', options.sheetName.trim());

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/datasets/upload', true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const pct = Math.min(82, Math.round((event.loaded / event.total) * 82));
        onProgress(pct, 'uploading');
      }
    };

    xhr.upload.onload = () => {
      onProgress(88, 'processing');
    };

    xhr.onload = () => {
      const rawText = xhr.responseText || '';
      try {
        const parsed = JSON.parse(rawText || '{}') as {
          ok: boolean;
          dataset?: BackendDatasetRecord;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.ok && parsed.dataset) {
          clearGetResponseCache();
          onProgress(100, 'processing');
          resolve(parsed.dataset);
        } else {
          reject(new Error(parsed.error || 'Não foi possível processar o arquivo enviado.'));
        }
      } catch {
        reject(new Error(parseNonJsonError(xhr.status, rawText)));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Erro de rede ao enviar o arquivo para o servidor.'));
    };

    void Promise.all([ensureCsrfToken(true), getIdTokenHeader()]).then(
      ([csrfToken, authHeader]) => {
        if (csrfToken) xhr.setRequestHeader('X-CSRF-Token', csrfToken);
        for (const [name, value] of Object.entries(authHeader)) xhr.setRequestHeader(name, value);
        xhr.send(formData);
      }
    );
  });
}

export async function switchDatasetSheet(
  datasetId: string,
  sheetName: string
): Promise<BackendDatasetRecord> {
  const res = await fetch(`/api/datasets/${encodeURIComponent(datasetId)}/sheet`, {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sheetName }),
  });
  const data = await parseApiJson<{ ok: boolean; dataset?: BackendDatasetRecord }>(
    res,
    'Falha ao alternar aba da planilha.'
  );
  if (!res.ok || !data.ok || !data.dataset) {
    throw new Error(data.error || 'Falha ao alternar aba da planilha.');
  }
  return data.dataset;
}

export async function previewDatasetTransform(
  datasetId: string,
  plan: CleaningPlan
): Promise<TransformPreviewResult> {
  const res = await fetch(`/api/datasets/${encodeURIComponent(datasetId)}/transform/preview`, {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan }),
  });
  const data = await parseApiJson<TransformPreviewResult>(
    res,
    'Falha ao simular alterações.'
  );
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao simular alterações.');
  }
  return data;
}

export async function applyDatasetTransform(
  datasetId: string,
  plan: CleaningPlan
): Promise<TransformPreviewResult & { dataset: BackendDatasetRecord }> {
  const res = await fetch(`/api/datasets/${encodeURIComponent(datasetId)}/transform/apply`, {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan }),
  });
  const data = await parseApiJson<TransformPreviewResult & { dataset?: BackendDatasetRecord }>(
    res,
    'Falha ao aplicar tratamento.'
  );
  if (!res.ok || !data.ok || !data.dataset) {
    throw new Error(data.error || 'Falha ao aplicar tratamento.');
  }
  return data as TransformPreviewResult & { dataset: BackendDatasetRecord };
}

export async function resetDatasetOriginal(datasetId: string): Promise<BackendDatasetRecord> {
  const res = await fetch(`/api/datasets/${encodeURIComponent(datasetId)}/reset`, {
    method: 'POST',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{ ok: boolean; dataset?: BackendDatasetRecord }>(
    res,
    'Falha ao restaurar dados originais.'
  );
  if (!res.ok || !data.ok || !data.dataset) {
    throw new Error(data.error || 'Falha ao restaurar dados originais.');
  }
  return data.dataset;
}

export async function deleteBackendDataset(datasetId: string): Promise<void> {
  const res = await fetch(`/api/datasets/${encodeURIComponent(datasetId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{ ok: boolean }>(
    res,
    'Falha ao remover base do servidor.'
  );
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao remover base do servidor.');
  }
}

export async function fetchGeminiDatasetContext(datasetId: string): Promise<{
  datasetId: string;
  name: string;
  sourceType: string;
  sizeLabel: string;
  updatedAt: string;
  geminiContext: GeminiDatasetContext;
}> {
  const res = await fetch(`/api/datasets/${encodeURIComponent(datasetId)}/gemini-context`, {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{
    ok: boolean;
    context?: {
      datasetId: string;
      name: string;
      sourceType: string;
      sizeLabel: string;
      updatedAt: string;
      geminiContext: GeminiDatasetContext;
    };
  }>(res, 'Falha ao obter metadados para o Gemini.');
  if (!res.ok || !data.ok || !data.context) {
    throw new Error(data.error || 'Falha ao obter metadados para o Gemini.');
  }
  return data.context;
}
