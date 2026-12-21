const CSRF_COOKIE = 'data_ai_csrf';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function readCookie(name: string): string | null {
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length));
  }
  return null;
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

let installed = false;
let sessionBootstrap: Promise<void> | null = null;

/**
 * Adiciona o token CSRF (cookie de duplo envio) em todas as requisições /api.
 * Um bootstrap em /api/session garante cookies válidos, inclusive após o
 * servidor reiniciar com outro segredo (cookie antigo deixa de valer).
 */
export function installCsrfFetchInterceptor(): void {
  if (installed) return;
  installed = true;
  const originalFetch = globalThis.fetch.bind(globalThis);

  const ensureSession = (force = false): Promise<void> => {
    if (!force && readCookie(CSRF_COOKIE)) return Promise.resolve();
    if (!sessionBootstrap) {
      sessionBootstrap = originalFetch('/api/session', { credentials: 'include' })
        .then(() => undefined)
        .catch(() => undefined)
        .finally(() => {
          sessionBootstrap = null;
        });
    }
    return sessionBootstrap;
  };

  const withCsrfHeader = (input: RequestInfo | URL, init?: RequestInit): RequestInit | undefined => {
    const token = readCookie(CSRF_COOKIE);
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
        await ensureSession(true);
        response = await originalFetch(input, withCsrfHeader(input, init));
      }
    }

    return response;
  };

  void ensureSession(true);
}
