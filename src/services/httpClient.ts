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

/**
 * Adiciona o token CSRF (cookie de duplo envio) em todas as requisições /api.
 * O bootstrap /api/session garante o cookie antes de qualquer POST.
 */
export function installCsrfFetchInterceptor(): void {
  if (installed) return;
  installed = true;
  const originalFetch = globalThis.fetch.bind(globalThis);

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    let nextInit = init;
    const apiRequest = isApiRequest(input);
    const mutating = !SAFE_METHODS.has(requestMethod(input, init));

    if (apiRequest && mutating && !readCookie(CSRF_COOKIE)) {
      try {
        await originalFetch('/api/session', { credentials: 'include' });
      } catch {
        // Se o bootstrap falhar, a requisição seguirá e o servidor responderá 403.
      }
    }

    if (apiRequest) {
      const token = readCookie(CSRF_COOKIE);
      if (token) {
        const headers = new Headers(
          init?.headers ?? (input instanceof Request ? input.headers : undefined)
        );
        headers.set('X-CSRF-Token', token);
        nextInit = { ...init, headers };
      }
    }

    return originalFetch(input, nextInit);
  };
}
