import { AnalysisTrace, ChatMessage, ChatSession } from '../types/platform';
import { AIProviderId } from '../types/ai';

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
  const data = (await res.json()) as AgentsStatusResponse & { error?: string };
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
  const data = (await res.json()) as {
    ok: boolean;
    traces?: AnalysisTrace[];
    error?: string;
  };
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
  const data = (await res.json()) as {
    ok: boolean;
    trace?: AnalysisTrace;
    error?: string;
  };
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
  const data = (await res.json()) as {
    ok: boolean;
    trace?: AnalysisTrace;
    session?: ChatSession;
    userMessage?: ChatMessage;
    assistantMessage?: ChatMessage;
    error?: string;
  };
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
  const data = (await res.json()) as {
    ok: boolean;
    trace?: AnalysisTrace;
    error?: string;
  };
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
  const data = (await res.json()) as { ok: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao excluir registro de análise.');
  }
}
