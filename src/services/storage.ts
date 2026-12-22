const STORAGE_PREFIX = 'data_ai_agent_v1_';
const NAMESPACE_KEY = `${STORAGE_PREFIX}namespace`;
const ANONYMOUS_NAMESPACE = 'anon';

function safeGetItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    // Armazenamento indisponível
    return false;
  }
}

const storedNamespace = safeGetItem(NAMESPACE_KEY);
let namespaceConfigured = storedNamespace !== null;
let storageNamespace = storedNamespace || ANONYMOUS_NAMESPACE;

function namespacedKey(namespace: string, key: string): string {
  return `${STORAGE_PREFIX}${namespace}:${key}`;
}

/** Copia chaves antigas (sem namespace) para o namespace alvo. Retorna quantas foram copiadas. */
function migrateLegacyKeys(targetNamespace: string): number {
  try {
    const legacyEntries: Array<[string, string]> = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const fullKey = window.localStorage.key(i);
      if (!fullKey || !fullKey.startsWith(STORAGE_PREFIX)) continue;
      const rest = fullKey.slice(STORAGE_PREFIX.length);
      if (rest === 'namespace' || rest.includes(':')) continue;
      const value = window.localStorage.getItem(fullKey);
      if (value !== null) legacyEntries.push([rest, value]);
    }
    let migrated = 0;
    for (const [key, value] of legacyEntries) {
      const target = namespacedKey(targetNamespace, key);
      if (window.localStorage.getItem(target) === null) {
        window.localStorage.setItem(target, value);
        migrated += 1;
      }
    }
    return migrated;
  } catch {
    return 0;
  }
}

export function getStorageNamespace(): string {
  return storageNamespace;
}

/**
 * Alinha o namespace do storage com a conta autenticada (uid) ou anônima.
 * Retorna true quando a troca exige recarregar a página para reidratar o estado.
 */
export function syncStorageNamespace(uid: string | null): boolean {
  const target = uid ? `uid:${uid}` : ANONYMOUS_NAMESPACE;
  if (!namespaceConfigured) {
    namespaceConfigured = true;
    const migrated = migrateLegacyKeys(target);
    storageNamespace = target;
    // Sem persistência do namespace, recarregar entraria em loop.
    const persisted = safeSetItem(NAMESPACE_KEY, target);
    return persisted && (Boolean(uid) || migrated > 0);
  }
  if (target === storageNamespace) return false;
  storageNamespace = target;
  return safeSetItem(NAMESPACE_KEY, target);
}

export function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(namespacedKey(storageNamespace, key));
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveToStorage<T>(key: string, value: T): void {
  safeSetItem(namespacedKey(storageNamespace, key), JSON.stringify(value));
}

export function removeFromStorage(key: string): void {
  try {
    window.localStorage.removeItem(namespacedKey(storageNamespace, key));
  } catch {
    // Ignorar erros de storage
  }
}
