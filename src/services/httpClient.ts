const CSRF_COOKIE = 'data_ai_csrf';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

let memoryToken: string | null = null;

function readCookie(name: string): string | null {
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length));
  }
  return null;
}

function currentToken(): string | null {
  return memoryToken ?? readCookie(CSRF_COOKIE);
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function isApiRequest(input: RequestInfo | URL): boolean {
  const url = requestUrl(input);
  return url.startsWith('/api') || url.startsWith(`${window.location.origin}/api`);
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  return method.toUpperCase();
}

const nativeFetch = globalThis.fetch.bind(globalThis);

let installed = false;
let sessionBootstrap: Promise<void> | null = null;

function ensureSession(force = false): Promise<void> {
  if (!force && currentToken()) return Promise.resolve();
  if (!sessionBootstrap) {
    sessionBootstrap = nativeFetch('/api/session', {
      credentials: 'include',
      cache: 'no-store',
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as { csrfToken?: string } | null;
        if (data && typeof data.csrfToken === 'string') memoryToken = data.csrfToken;
      })
      .catch(() => undefined)
      .finally(() => {
        sessionBootstrap = null;
      });
  }
  return sessionBootstrap;
}

/**
 * Garante que existe um token CSRF válido para a sessão atual.
 * Use em fluxos que não passam pelo fetch interceptado (ex.: XMLHttpRequest).
 */
export async function ensureCsrfToken(force = false): Promise<string | null> {
  await ensureSession(force);
  return currentToken();
}

/**
 * Injeta o token CSRF em todas as requisições /api.
 * O token é lido da resposta de /api/session e mantido em memória (o cookie é
 * apenas fallback), funcionando mesmo quando o cookie é bloqueado pelo browser.
 */
export function installCsrfFetchInterceptor(): void {
  if (installed) return;
  installed = true;
  const originalFetch = globalThis.fetch.bind(globalThis);

  const withCsrfHeader = (input: RequestInfo | URL, init?: RequestInit): RequestInit | undefined => {
    const token = currentToken();
    if (!token) return init;
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    headers.set('X-CSRF-Token', token);
    return { ...init, headers };
  };

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const apiRequest = isApiRequest(input);
    const mutating = !SAFE_METHODS.has(requestMethod(input, init));

    if (apiRequest && mutating) await ensureSession();

    let response = await originalFetch(input, apiRequest ? withCsrfHeader(input, init) : init);

    if (apiRequest && mutating && response.status === 403) {
      const payload = (await response
        .clone()
        .json()
        .catch(() => null)) as { error?: string } | null;
      if (payload?.error && /csrf/i.test(payload.error)) {
        memoryToken = null;
        await ensureSession(true);
        response = await originalFetch(input, withCsrfHeader(input, init));
      }
    }

    return response;
  };

  void ensureSession(true);
}
