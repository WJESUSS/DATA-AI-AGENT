import { ComponentType, lazy, LazyExoticComponent } from 'react';

const RELOAD_STORAGE_KEY = 'data_ai_agent_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 15_000;

/**
 * Detecta erros de carregamento de módulo dinâmico (chunk expirado após novo deploy
 * ou falha momentânea de rede depois de a aba ficar inativa).
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
      ? `${error.name} ${error.message}`
      : String(error);

  const normalized = message.toLowerCase();
  return (
    normalized.includes('failed to fetch dynamically imported module') ||
    normalized.includes('error loading dynamically imported module') ||
    normalized.includes('importing a module script failed') ||
    normalized.includes('loading chunk') ||
    normalized.includes('loading css chunk') ||
    normalized.includes('chunkloaderror') ||
    normalized.includes('unable to preload css')
  );
}

/**
 * Detecta falha geral de conexão / rede (ex.: servidor ou internet oscilou).
 */
export function isNetworkError(error: unknown): boolean {
  if (!error) return false;
  const message = error instanceof Error ? error.message : String(error);
  const normalized = message.toLowerCase();
  return (
    normalized.includes('failed to fetch') ||
    normalized.includes('networkerror') ||
    normalized.includes('network request failed') ||
    normalized.includes('load failed')
  );
}

function canAutoReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(RELOAD_STORAGE_KEY);
    if (!raw) return true;
    const lastAttempt = Number(raw);
    if (!Number.isFinite(lastAttempt)) return true;
    return Date.now() - lastAttempt > RELOAD_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export function triggerSafeChunkReload(): boolean {
  if (!canAutoReload()) return false;
  try {
    window.sessionStorage.setItem(RELOAD_STORAGE_KEY, String(Date.now()));
  } catch {
    // sessionStorage indisponível — segue sem travar
  }
  window.location.reload();
  return true;
}

export function clearChunkReloadFlag(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(RELOAD_STORAGE_KEY);
  } catch {
    // ignora erro de armazenamento
  }
}

/**
 * Wrapper seguro para React.lazy:
 * 1. Tenta novamente uma vez após um pequeno intervalo (rede voltando de idle).
 * 2. Se for chunk desatualizado após deploy, recarrega automaticamente uma única vez.
 * 3. Se persistir (ex.: offline), deixa o ErrorBoundary exibir uma mensagem elegante.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      const mod = await factory();
      clearChunkReloadFlag();
      return mod;
    } catch (firstError) {
      if (!isChunkLoadError(firstError) && !isNetworkError(firstError)) {
        throw firstError;
      }

      // Pequena espera para casos de oscilação rápida ao acordar a aba
      await new Promise((resolve) => window.setTimeout(resolve, 450));

      try {
        const mod = await factory();
        clearChunkReloadFlag();
        return mod;
      } catch (secondError) {
        if (isChunkLoadError(secondError) && triggerSafeChunkReload()) {
          // Mantém a Promise pendente enquanto o navegador conclui o reload limpo
          return new Promise<{ default: T }>(() => {});
        }
        throw secondError;
      }
    }
  });
}

/**
 * Captura o evento nativo do Vite quando um chunk pré-carregado expira após deploy.
 */
export function installVitePreloadErrorHandler(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('vite:preloadError', (event) => {
    if (triggerSafeChunkReload()) {
      event.preventDefault();
    }
  });
}
