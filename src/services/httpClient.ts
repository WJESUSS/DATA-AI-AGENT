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

import { getIdTokenHeader } from './firebase';
import { invalidateQueryCache } from './queryCache';

export const BASE_API_HEADERS: Record<string, string> = {
  'X-Requested-With': 'XMLHttpRequest',
};

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const authHeader = await getIdTokenHeader();
  return authHeader.Authorization
    ? { ...BASE_API_HEADERS, ...authHeader }
    : { ...BASE_API_HEADERS };
}

const nativeFetch = globalThis.fetch.bind(globalThis);

interface GetCacheEntry {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: ArrayBuffer;
  expiresAt: number;
}

const GET_CACHE_TTL_MS = 60_000;
const getResponseCache = new Map<string, GetCacheEntry>();
const getInflight = new Map<string, Promise<Response>>();

function isCacheableGetUrl(url: string): boolean {
  if (!url.includes('/api/')) return false;
  if (url.includes('/api/session') || url.includes('/api/health')) return false;
  if (/\/api\/reports\/[^/]+\/export/.test(url)) return false;
  return true;
}

export function clearGetResponseCache(): void {
  getResponseCache.clear();
  getInflight.clear();
  invalidateQueryCache();
}

function getCacheKey(url: string, authHeader: Record<string, string>): string {
  return `${url}::${authHeader.Authorization || ''}`;
}

async function fetchWithGetCache(
  cacheKey: string,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  doFetch: () => Promise<Response>
): Promise<Response> {
  const signal = init?.signal;
  if (signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }
  if (signal || init?.cache === 'no-store' || init?.cache === 'reload') {
    return doFetch();
  }
  const cached = getResponseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return new Response(cached.body.slice(0), {
      status: cached.status,
      statusText: cached.statusText,
      headers: cached.headers,
    });
  }
  const pending = getInflight.get(cacheKey);
  if (pending) return pending.then((res) => res.clone());

  const requestPromise = (async () => {
    const response = await doFetch();
    return response;
  })();
  // Keep the original response for the caller and store a clone for subsequent reads.
  const wrappingPromise = requestPromise.then(async (response) => {
    const contentType = response.headers.get('content-type') || '';
    if (response.ok && contentType.includes('application/json')) {
      try {
        const body = await response.clone().arrayBuffer();
        getResponseCache.set(cacheKey, {
          status: response.status,
          statusText: response.statusText,
          headers: Array.from(response.headers.entries()),
          body,
          expiresAt: Date.now() + GET_CACHE_TTL_MS,
        });
      } catch {
        // Sem cache se o corpo não puder ser clonado.
      }
    }
    return response;
  });
  getInflight.set(cacheKey, wrappingPromise);
  wrappingPromise.finally(() => {
    if (getInflight.get(cacheKey) === wrappingPromise) getInflight.delete(cacheKey);
  }).catch(() => undefined);
  return wrappingPromise;
}

const READ_ONLY_POST_PATHS = [
  '/api/bi/overview',
  '/api/bi/chart',
  '/api/bi/decompose',
  '/api/bi/insights',
  '/api/bi/scenario',
  '/api/bi/ai-chart',
];

function isReadOnlyPost(url: string): boolean {
  try {
    const pathname = new URL(url, window.location.origin).pathname;
    return READ_ONLY_POST_PATHS.includes(pathname);
  } catch {
    return false;
  }
}

let installed = false;
let sessionBootstrap: Promise<void> | null = null;

function ensureSession(force = false): Promise<void> {
  if (!force && currentToken()) return Promise.resolve();
  if (!sessionBootstrap) {
    sessionBootstrap = getIdTokenHeader().then((authHeader) =>
      nativeFetch('/api/session', {
        credentials: 'include',
        cache: 'no-store',
        headers: authHeader,
      })
    )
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

  const withRequestHeaders = (
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    authHeader: Record<string, string>
  ): RequestInit | undefined => {
    const token = currentToken();
    const hasAuth = Object.keys(authHeader).length > 0;
    if (!token && !hasAuth) return init;
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    for (const [name, value] of Object.entries(authHeader)) headers.set(name, value);
    if (token) headers.set('X-CSRF-Token', token);
    return { ...init, headers };
  };

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!isApiRequest(input)) return originalFetch(input, init);
    const method = requestMethod(input, init);
    const mutating = !SAFE_METHODS.has(method);
    const url = requestUrl(input);

    if (mutating) await ensureSession();

    let authHeader = await getIdTokenHeader();
    const execute = () => originalFetch(input, withRequestHeaders(input, init, authHeader));
    const cacheableGet = method === 'GET' && isCacheableGetUrl(url) && !init?.signal;
    let response = cacheableGet
      ? await fetchWithGetCache(getCacheKey(url, authHeader), input, init, execute)
      : await execute();

    // Token expirado/inválido: renova uma vez e repete a requisição.
    if (response.status === 401 && authHeader.Authorization) {
      authHeader = await getIdTokenHeader(true);
      const retryExecute = () => originalFetch(input, withRequestHeaders(input, init, authHeader));
      response = cacheableGet
        ? await fetchWithGetCache(getCacheKey(url, authHeader), input, init, retryExecute)
        : await retryExecute();
    }

    if (mutating && response.status === 403) {
      const payload = (await response
        .clone()
        .json()
        .catch(() => null)) as { error?: string } | null;
      if (payload?.error && /csrf/i.test(payload.error)) {
        memoryToken = null;
        await ensureSession(true);
        response = await originalFetch(input, withRequestHeaders(input, init, authHeader));
      }
    }

    if (mutating && response.status < 500 && !isReadOnlyPost(url)) {
      clearGetResponseCache();
    }

    return response;
  };

  void ensureSession(true);
}
