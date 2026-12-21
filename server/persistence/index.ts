import path from 'node:path';
import fs from 'node:fs';
import { FileMetadataStore } from './fileMetadataStore.ts';
import { PostgresMetadataStore } from './postgresMetadataStore.ts';
import { LocalObjectStorage, SupabaseObjectStorage } from './objectStorage.ts';
import { HealthStatus, MetadataStore, ObjectStorage } from './types.ts';

export type PersistenceMode = 'local' | 'postgres' | 'supabase';

function readSslCa(value: string | undefined): string | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;
  if (raw.includes('-----BEGIN CERTIFICATE-----')) return raw;
  try {
    return fs.readFileSync(raw, 'utf-8');
  } catch {
    return undefined;
  }
}

export interface PersistenceBundle {
  mode: PersistenceMode;
  metadata: MetadataStore;
  objects: ObjectStorage;
}

/**
 * Seleciona o backend conforme o ambiente:
 * - SUPABASE_DB_URL/DATABASE_URL + SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY → Supabase
 * - apenas a URL do banco → PostgreSQL + objetos locais
 * - nada configurado → arquivos locais (desenvolvimento)
 */
export function createPersistenceFromEnv(env: NodeJS.ProcessEnv = process.env): PersistenceBundle {
  const localRoot = env.DATA_LOCAL_ROOT?.trim() || path.resolve(process.cwd(), 'data');
  const databaseUrl = (env.SUPABASE_DB_URL || env.DATABASE_URL || '').trim();
  const supabaseUrl = (env.SUPABASE_URL || '').trim();
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = (env.SUPABASE_STORAGE_BUCKET || 'data-ai-agent').trim();

  if (databaseUrl) {
    const sslCa = readSslCa(env.DATABASE_SSL_CA);
    const metadata = new PostgresMetadataStore(databaseUrl, {
      ssl: env.DATABASE_SSL === 'true',
      sslRejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false',
      sslCa,
    });
    const objects =
      supabaseUrl && serviceRoleKey
        ? new SupabaseObjectStorage({ url: supabaseUrl, serviceRoleKey, bucket })
        : new LocalObjectStorage(path.join(localRoot, 'objects'));
    return {
      mode: supabaseUrl && serviceRoleKey ? 'supabase' : 'postgres',
      metadata,
      objects,
    };
  }

  return {
    mode: 'local',
    metadata: new FileMetadataStore(path.join(localRoot, 'metadata')),
    objects: new LocalObjectStorage(path.join(localRoot, 'objects')),
  };
}

export async function checkPersistence(
  bundle: PersistenceBundle
): Promise<{ metadata: HealthStatus; objects: HealthStatus }> {
  const [metadata, objects] = await Promise.all([
    bundle.metadata.healthCheck(),
    bundle.objects.healthCheck(),
  ]);
  return { metadata, objects };
}
