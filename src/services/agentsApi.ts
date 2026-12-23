import { AnalysisTrace, ChatMessage, ChatSession } from '../types/platform';
import { AIProviderId } from '../types/ai';
import { parseApiJson } from './apiResponse';

const BASE_HEADERS = {
  'X-Requested-With': 'XMLHttpRequest',
};

export interface AgentsStatusResponse {
  ok: boolean;
  configured: boolean;
  model: string;
  agents: string[];
}

export async function fetchAgentsStatus(): Promise<AgentsStatusResponse> {
  const res = await fetch('/api/agents/status', {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<AgentsStatusResponse>(
    res,
    'Falha ao consultar status dos agentes.'
  );
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao consultar status dos agentes.');
  }
  return data;
}

export async function fetchAgentTraces(): Promise<AnalysisTrace[]> {
  const res = await fetch('/api/agents/traces', {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{
    ok: boolean;
    traces?: AnalysisTrace[];
  }>(res, 'Falha ao carregar o histórico de processos.');
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao carregar o histórico de processos.');
  }
  return data.traces || [];
}

export async function fetchAgentTrace(traceId: string): Promise<AnalysisTrace> {
  const res = await fetch(`/api/agents/traces/${encodeURIComponent(traceId)}`, {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{
    ok: boolean;
    trace?: AnalysisTrace;
  }>(res, 'Execução não encontrada.');
  if (!res.ok || !data.ok || !data.trace) {
    throw new Error(data.error || 'Execução não encontrada.');
  }
  return data.trace;
}

export async function runMultiAgentAnalysis(params: {
  question: string;
  datasetId?: string;
  chatSessionId?: string;
  extraGuidance?: string;
  syncChat?: boolean;
  provider?: AIProviderId | 'auto';
}): Promise<{
  trace: AnalysisTrace;
  session?: ChatSession;
  userMessage?: ChatMessage;
  assistantMessage?: ChatMessage;
}> {
  const res = await fetch('/api/agents/run', {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...params,
      provider: params.provider && params.provider !== 'auto' ? params.provider : undefined,
    }),
  });
  const data = await parseApiJson<{
    ok: boolean;
    trace?: AnalysisTrace;
    session?: ChatSession;
    userMessage?: ChatMessage;
    assistantMessage?: ChatMessage;
  }>(res, 'Falha ao executar análise com a IA.');
  if (!res.ok || !data.ok || !data.trace) {
    throw new Error(data.error || 'Falha ao executar análise multiagente.');
  }
  return {
    trace: data.trace,
    session: data.session,
    userMessage: data.userMessage,
    assistantMessage: data.assistantMessage,
  };
}

export async function retryAgentTrace(
  traceId: string,
  extraGuidance?: string
): Promise<AnalysisTrace> {
  const res = await fetch(`/api/agents/traces/${encodeURIComponent(traceId)}/retry`, {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ extraGuidance }),
  });
  const data = await parseApiJson<{
    ok: boolean;
    trace?: AnalysisTrace;
  }>(res, 'Falha ao solicitar nova execução.');
  if (!res.ok || !data.ok || !data.trace) {
    throw new Error(data.error || 'Falha ao solicitar nova execução.');
  }
  return data.trace;
}

export async function deleteAgentTrace(traceId: string): Promise<void> {
  const res = await fetch(`/api/agents/traces/${encodeURIComponent(traceId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = await parseApiJson<{ ok: boolean }>(
    res,
    'Falha ao excluir registro de análise.'
  );
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao excluir registro de análise.');
  }
}
