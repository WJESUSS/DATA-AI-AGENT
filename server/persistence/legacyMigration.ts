import fs from 'node:fs/promises';
import path from 'node:path';
import { MetadataStore } from './types.ts';

const LEGACY_FILES: Record<string, string> = {
  'chats.json': 'chats',
  'traces.json': 'traces',
  'python_history.json': 'python_history',
  'bi_dashboards.json': 'bi_dashboards',
  'executive_reports.json': 'reports',
  'db_connections.json': 'connections',
  'sql_history.json': 'sql_history',
};

/**
 * Importa os JSONs legados de data/sessions/<id>/ para o MetadataStore,
 * sem apagar os arquivos originais. Registros já existentes não são sobrescritos.
 */
export async function migrateLegacySessionFiles(
  store: MetadataStore,
  sessionsRoot: string
): Promise<{ sessions: number; records: number }> {
  let entries;
  try {
    entries = await fs.readdir(sessionsRoot, { withFileTypes: true });
  } catch {
    return { sessions: 0, records: 0 };
  }

  let sessions = 0;
  let records = 0;
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    sessions += 1;
    const sessionId = entry.name;
    for (const [fileName, namespace] of Object.entries(LEGACY_FILES)) {
      const filePath = path.join(sessionsRoot, sessionId, fileName);
      let raw: string;
      try {
        raw = await fs.readFile(filePath, 'utf-8');
      } catch {
        continue;
      }
      const existing = await store.get(namespace, sessionId);
      if (existing) continue;
      try {
        await store.set(namespace, sessionId, JSON.parse(raw));
        records += 1;
      } catch {
        // Arquivo legado inválido é ignorado; o original permanece no disco.
      }
    }
  }
  return { sessions, records };
}
