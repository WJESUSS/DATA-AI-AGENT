/**
 * Interpreta respostas HTTP de /api/* com segurança, evitando erros técnicos
 * como `Unexpected token 'A', "An error o"... is not valid JSON` quando o
 * proxy da Vercel ou o backend no Render retornam texto puro/HTML (502/503/504).
 */
export function describeNonJsonError(
  status: number,
  bodyText: string,
  fallbackMessage?: string
): string {
  const sample = (bodyText || '').trim();
  const normalized = sample.toLowerCase();
  const looksHtml = /<!doctype html|<html/i.test(sample);
  const looksVercelOrProxyError =
    normalized.startsWith('an error occurred') ||
    normalized.startsWith('a server error') ||
    normalized.includes('function_invocation_timeout') ||
    normalized.includes('gateway timeout') ||
    normalized.includes('bad gateway') ||
    normalized.includes('service unavailable');

  if (status === 413) {
    return 'Os dados enviados excedem o limite de tamanho aceito pelo servidor ou proxy.';
  }

  if (status === 504 || normalized.includes('timeout') || normalized.includes('timed out')) {
    return 'A operação demorou mais que o tempo limite do servidor (HTTP 504). O provedor de IA pode estar sobrecarregado ou processando uma base grande — tente novamente com uma pergunta mais objetiva.';
  }

  if (status === 502 || status === 503 || looksVercelOrProxyError) {
    const code = status ? ` (HTTP ${status})` : '';
    return `O servidor de análise está temporariamente indisponível ou retomando da hibernação${code}. Aguarde alguns segundos e tente novamente.`;
  }

  if (status === 404 || status === 405 || looksHtml) {
    return `O serviço de backend não respondeu corretamente neste endereço (HTTP ${status || 'desconhecido'}). Verifique se o servidor está ativo.`;
  }

  if (status === 429) {
    return 'Muitas solicitações em sequência. Aguarde alguns segundos e tente novamente.';
  }

  if (fallbackMessage) {
    const code = status ? ` (HTTP ${status})` : '';
    return `${fallbackMessage}${code}`;
  }

  return `Resposta inesperada do servidor (HTTP ${status || 'desconhecido'}). Tente novamente em instantes.`;
}

export async function parseApiJson<T = Record<string, unknown>>(
  res: Response,
  fallbackMessage?: string
): Promise<T & { ok?: boolean; error?: string }> {
  const rawText = await res.text();
  if (!rawText.trim()) {
    if (!res.ok) {
      throw new Error(describeNonJsonError(res.status, '', fallbackMessage));
    }
    return {} as T & { ok?: boolean; error?: string };
  }

  try {
    return JSON.parse(rawText) as T & { ok?: boolean; error?: string };
  } catch {
    throw new Error(describeNonJsonError(res.status, rawText, fallbackMessage));
  }
}
