import { ChatMessage, ChatSession } from '../types/platform';

const BASE_HEADERS = {
  'X-Requested-With': 'XMLHttpRequest',
};

export interface ChatStatusResponse {
  ok: boolean;
  configured: boolean;
  model: string;
  rateLimitPerMinute: number;
  remainingInWindow: number;
}

export async function fetchChatStatus(): Promise<ChatStatusResponse> {
  const res = await fetch('/api/chat/status', {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = (await res.json()) as ChatStatusResponse & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao consultar status do assistente.');
  }
  return data;
}

export async function fetchChatSessions(): Promise<ChatSession[]> {
  const res = await fetch('/api/chat/sessions', {
    method: 'GET',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = (await res.json()) as {
    ok: boolean;
    sessions?: ChatSession[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao carregar histórico de conversas.');
  }
  return data.sessions || [];
}

export async function createServerChatSession(datasetId?: string): Promise<ChatSession> {
  const res = await fetch('/api/chat/sessions', {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ datasetId }),
  });
  const data = (await res.json()) as {
    ok: boolean;
    session?: ChatSession;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.session) {
    throw new Error(data.error || 'Falha ao criar nova conversa.');
  }
  return data.session;
}

export async function deleteServerChatSession(sessionId: string): Promise<void> {
  const res = await fetch(`/api/chat/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: BASE_HEADERS,
  });
  const data = (await res.json()) as { ok: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao excluir conversa.');
  }
}

export async function sendChatMessageToGemini(params: {
  sessionId?: string;
  datasetId?: string;
  message: string;
}): Promise<{
  session: ChatSession;
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
}> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    credentials: 'include',
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok: boolean;
    session?: ChatSession;
    userMessage?: ChatMessage;
    assistantMessage?: ChatMessage;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.session || !data.userMessage || !data.assistantMessage) {
    throw new Error(data.error || 'Não foi possível obter resposta da IA.');
  }
  return {
    session: data.session,
    userMessage: data.userMessage,
    assistantMessage: data.assistantMessage,
  };
}
