import {
  AIComparisonResult,
  AIExecutionResult,
  AIProviderId,
  AIProviderPublicConfig,
  AISettings,
} from '../types/ai';

import { auth } from './firebase';
import { parseApiJson } from './apiResponse';

const BASE_HEADERS = {
  'X-Requested-With': 'XMLHttpRequest',
};

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return { ...BASE_HEADERS };
  try {
    const token = await user.getIdToken();
    return token ? { ...BASE_HEADERS, Authorization: `Bearer ${token}` } : { ...BASE_HEADERS };
  } catch {
    return { ...BASE_HEADERS };
  }
}

async function parse<T>(res: Response, fallbackMessage: string): Promise<T> {
  const data = await parseApiJson<T>(res, fallbackMessage);
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || fallbackMessage);
  }
  return data;
}

export async function fetchAIProviders(): Promise<AIProviderPublicConfig[]> {
  const res = await fetch('/api/ai/providers', {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parse<{ providers?: AIProviderPublicConfig[] }>(
    res,
    'Falha ao carregar provedores de IA.'
  );
  return data.providers || [];
}

export async function updateAIProvider(
  id: AIProviderId,
  patch: Partial<{
    enabled: boolean;
    model: string;
    priority: number;
    maxRequestsPerDay: number;
    monthlyBudgetUsd: number;
    inputCostPerMillion: number;
    outputCostPerMillion: number;
  }>
): Promise<AIProviderPublicConfig> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/ai/providers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parse<{ provider: AIProviderPublicConfig }>(
    res,
    'Falha ao salvar a configuração do provedor.'
  );
  return data.provider;
}

export async function testAIProvider(id: AIProviderId) {
  const res = await fetch(`/api/ai/providers/${encodeURIComponent(id)}/test`, {
    method: 'POST',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{
    ok: boolean;
    connection?: AIProviderPublicConfig['connection'];
  }>(res, 'Falha ao testar a conexão com o provedor.');
  if (!res.ok || !data.connection) {
    throw new Error(data.error || 'Falha ao testar a conexão com o provedor.');
  }
  return data.connection;
}

export async function fetchAIConfig(): Promise<AISettings> {
  const res = await fetch('/api/ai/config', {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parse<{ config: AISettings }>(res, 'Falha ao carregar configurações de IA.');
  return data.config;
}

export async function updateAIConfig(patch: Partial<AISettings>): Promise<AISettings> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/ai/config', {
    method: 'PUT',
    credentials: 'include',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parse<{ config: AISettings }>(res, 'Falha ao salvar configurações de IA.');
  return data.config;
}

export async function executeAI(params: {
  prompt: string;
  provider?: AIProviderId;
  mode?: 'manual' | 'auto';
  systemInstruction?: string;
  allowExternalSharing?: boolean;
}): Promise<AIExecutionResult> {
  const res = await fetch('/api/ai/execute', {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parse<{ result: AIExecutionResult }>(res, 'Falha ao executar a IA.');
  return data.result;
}

export async function compareAI(params: {
  prompt: string;
  providers: AIProviderId[];
  systemInstruction?: string;
  allowExternalSharing?: boolean;
}): Promise<AIComparisonResult> {
  const res = await fetch('/api/ai/compare', {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parse<{ comparison: AIComparisonResult }>(
    res,
    'Falha ao comparar os provedores de IA.'
  );
  return data.comparison;
}
