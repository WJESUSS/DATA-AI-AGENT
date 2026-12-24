import 'dotenv/config';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express, { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import {
  formatGeminiError,
  GEMINI_MODEL,
  runDataAgent,
} from './server/geminiAgent.ts';
import {
  AnalysisTrace,
  executeMultiAgentAnalysis,
  ORCHESTRATOR_MODEL,
} from './server/orchestrator.ts';
import {
  DbConnectionPermissions,
  DbEngineType,
  decryptCredentials,
  encryptCredentials,
  parseConnectionUri,
  readConnectionsFile,
  readSqlHistoryFile,
  StoredDbConnection,
  StoredSqlHistoryEntry,
  toPublicConnection,
  writeConnectionsFile,
  writeSqlHistoryFile,
} from './server/dbStore.ts';
import { explainSqlWithAi, generateSqlWithAi } from './server/sqlAiHelper.ts';
import { generatePythonAnalysisCode } from './server/pythonAiHelper.ts';
import { recommendChartWithAi } from './server/biAiHelper.ts';
import { generateExecutiveNarrative } from './server/reportAiHelper.ts';
import { createAiRouter } from './server/ai/api/aiRoutes.ts';
import { getAIService } from './server/ai/service/aiService.ts';
import { AIProviderId, isAIProviderId } from './server/ai/schemas/providerConfig.ts';
import { formatFriendlySqlError } from './src/utils/sqlErrorFormatter.ts';
import type { ConfidenceSeal } from './src/types/platform.ts';
import {
  isValidAdminApiToken,
  requireAuthenticatedAdmin,
  verifyFirebaseIdToken,
  type VerifiedAuthUser,
} from './server/authGuard.ts';
import { getSanitizedPythonEnv, parsePythonStderr } from './server/pythonEnv.ts';
import { createSlidingRateLimiter } from './server/rateLimiter.ts';
import { PythonWorkerPool } from './server/pythonWorkerPool.ts';
import { SqliteResultCache, stableCacheStringify } from './server/resultCache.ts';
import { createPersistenceFromEnv } from './server/persistence/index.ts';
import { configureSessionMetadataCache } from './server/persistence/sessionCache.ts';
import {
  MetricStore,
  currentMetricVersion,
  sanitizeMetricInput,
  type MetricValidationSnapshot,
} from './server/semantic/metricStore.ts';
import {
  CorrectionMemory,
  sanitizeCorrectionInput,
  type SqlCorrectionExample,
} from './server/semantic/correctionMemory.ts';
import { migrateLegacySessionFiles } from './server/persistence/legacyMigration.ts';
import { SessionFileSync } from './server/persistence/sessionFileSync.ts';
import {
  buildSandboxCommand,
  detectBubblewrap,
  detectPythonRuntime,
  SANDBOX_CSV_DEST,
} from './server/security/sandboxRunner.ts';
import {
  createPrecompressedStatic,
  jsonCompressionMiddleware,
  staticCacheHeaders,
} from './server/httpCompression.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_COOKIE = 'data_ai_sid';
const CSRF_COOKIE = 'data_ai_csrf';
const envSessionSecret = process.env.SESSION_SECRET?.trim();
const envDbEncryptionKey = process.env.DB_ENCRYPTION_KEY?.trim();
if (IS_PROD && (!envSessionSecret || !envDbEncryptionKey)) {
  throw new Error(
    'Em produção (NODE_ENV=production), defina SESSION_SECRET e DB_ENCRYPTION_KEY persistentes nas variáveis de ambiente.'
  );
}
const SESSION_SECRET = envSessionSecret || crypto.randomBytes(32).toString('hex');
const DB_VAULT_SECRET = envDbEncryptionKey || SESSION_SECRET;
const DB_VAULT_PREVIOUS_SECRET = process.env.DB_ENCRYPTION_KEY_PREVIOUS?.trim() || '';
if (!IS_PROD && (!envSessionSecret || !envDbEncryptionKey)) {
  console.warn(
    '[segurança] SESSION_SECRET ou DB_ENCRYPTION_KEY ausente em desenvolvimento; usando chave efêmera em memória.'
  );
}

const DATA_ROOT = path.resolve(__dirname, 'data', 'sessions');
const persistence = createPersistenceFromEnv();
const sessionMetadataCache = configureSessionMetadataCache(persistence.metadata);
const metricStore = new MetricStore(persistence.metadata);
const correctionMemory = new CorrectionMemory(persistence.metadata);
const sessionFileSync =
  persistence.mode === 'local' ? null : new SessionFileSync(persistence.objects, DATA_ROOT);
const PYTHON_SCRIPT = path.resolve(__dirname, 'python', 'data_processor.py');
const ANALYTICS_TOOLS_SCRIPT = path.resolve(__dirname, 'python', 'analytics_tools.py');
const SQL_ENGINE_SCRIPT = path.resolve(__dirname, 'python', 'sql_engine.py');
const DB_ENGINE_SCRIPT = path.resolve(__dirname, 'python', 'db_engine.py');
const PYTHON_SANDBOX_SCRIPT = path.resolve(__dirname, 'python', 'python_sandbox.py');
const BI_ENGINE_SCRIPT = path.resolve(__dirname, 'python', 'bi_engine.py');
const REPORT_EXPORTER_SCRIPT = path.resolve(__dirname, 'python', 'report_exporter.py');

const pythonWorkers = new PythonWorkerPool('python3', getSanitizedPythonEnv());
pythonWorkers.register('processor', PYTHON_SCRIPT, { maxWorkers: 2 });
pythonWorkers.register('db', DB_ENGINE_SCRIPT, { maxWorkers: 2 });
pythonWorkers.register('bi', BI_ENGINE_SCRIPT, { maxWorkers: 2 });
pythonWorkers.register('report', REPORT_EXPORTER_SCRIPT, { maxWorkers: 2 });
const resultCache = new SqliteResultCache(
  process.env.RESULT_CACHE_PATH?.trim() || path.resolve(__dirname, 'data', 'result-cache.sqlite')
);
const BI_CACHE_TTL_MS = 5 * 60 * 1000;
const BI_INSIGHTS_CACHE_TTL_MS = 30 * 60 * 1000;
const BI_SCENARIO_CACHE_TTL_MS = 60 * 1000;
const DB_SCHEMA_CACHE_TTL_MS = 10 * 60 * 1000;

function fileSignature(filePath: string): string {
  try {
    const st = fs.statSync(filePath, { bigint: true });
    return `${st.mtimeNs}:${st.size}:${st.ino}`;
  } catch {
    return 'missing';
  }
}

function hashCacheKey(prefix: string, value: unknown): string {
  return `${prefix}:${crypto.createHash('sha256').update(stableCacheStringify(value)).digest('hex')}`;
}

process.once('exit', () => {
  pythonWorkers.shutdown();
  resultCache.close();
});
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    pythonWorkers.shutdown();
    resultCache.close();
    process.exit(0);
  });
}
const ALLOWED_EXTS = new Set(['.csv', '.xlsx', '.xls']);
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{6,64}$/;
const CHAT_RATE_LIMIT_PER_MIN = 20;
const CHAT_MIN_INTERVAL_MS = 1000;

/* Isolamento de SO do sandbox Python (namespaces via bubblewrap quando disponível) */
const SANDBOX_ISOLATION = detectBubblewrap() ? 'bubblewrap' : 'ast-only';
const PYTHON_RUNTIME = detectPythonRuntime();
if (SANDBOX_ISOLATION === 'ast-only') {
  console.warn(
    '[security] bubblewrap indisponível: o sandbox Python usa apenas auditoria AST/runtime, sem namespaces de SO.'
  );
}

/* Controle de chamadas por sessão (sliding window + cooldown + concorrência) */
const chatRateBuckets = new Map<string, number[]>();
const chatActiveRequests = new Set<string>();

fs.mkdirSync(DATA_ROOT, { recursive: true });

/* ---------- Segurança de sessão (cookie assinado HttpOnly) ---------- */
function signSessionId(sid: string): string {
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(sid).digest('base64url');
  return `${sid}.${sig}`;
}

function verifySessionToken(token?: string): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [sid, sig] = parts;
  if (!SAFE_ID_RE.test(sid)) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(sid).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return sid;
}

function csrfTokenFor(sessionId: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(`csrf:${sessionId}`).digest('base64url');
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function appendSetCookie(res: Response, cookie: string): void {
  const existing = res.getHeader('Set-Cookie');
  const list = Array.isArray(existing) ? existing.map(String) : existing ? [String(existing)] : [];
  res.setHeader('Set-Cookie', [...list, cookie]);
}

function setCsrfCookie(res: Response, sid: string): void {
  appendSetCookie(
    res,
    `${CSRF_COOKIE}=${csrfTokenFor(sid)}; Path=/;${IS_PROD ? ' Secure;' : ''} SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`
  );
}

function setSessionCookie(res: Response, sid: string): void {
  appendSetCookie(
    res,
    `${SESSION_COOKIE}=${signSessionId(sid)}; Path=/; HttpOnly;${IS_PROD ? ' Secure;' : ''} SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`
  );
  setCsrfCookie(res, sid);
}

interface SessionRequest extends Request {
  sessionId?: string;
  authUser?: VerifiedAuthUser;
}

/** Sessão do backend vinculada à conta Firebase (uid), sem depender do cookie. */
function authSessionId(uid: string): string {
  const digest = crypto.createHash('sha256').update(`uid:${uid}`).digest('hex').slice(0, 32);
  return `uid_${digest}`;
}

async function getOrCreateSession(
  req: SessionRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  const bearer =
    typeof header === 'string' ? header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() : undefined;
  if (bearer && !isValidAdminApiToken(bearer)) {
    try {
      const user = await verifyFirebaseIdToken(bearer);
      if (!user) {
        res.status(401).json({
          ok: false,
          error: 'Sessão de autenticação inválida ou expirada. Faça login novamente com sua conta Google.',
        });
        return;
      }
      // Conta autenticada: os dados ficam isolados por uid, ignorando o cookie anônimo.
      req.authUser = user;
      req.sessionId = authSessionId(user.uid);
      next();
      return;
    } catch {
      res.status(503).json({
        ok: false,
        error: 'Não foi possível validar sua autenticação neste momento. Tente novamente em instantes.',
      });
      return;
    }
  }

  const existing = verifySessionToken(req.cookies?.[SESSION_COOKIE]);
  if (existing) {
    req.sessionId = existing;
    if (req.cookies?.[CSRF_COOKIE] !== csrfTokenFor(existing)) {
      setCsrfCookie(res, existing);
    }
    next();
    return;
  }
  const newSid = `sess_${crypto.randomBytes(16).toString('hex')}`;
  setSessionCookie(res, newSid);
  req.sessionId = newSid;
  next();
}

function requireCsrfCheck(req: SessionRequest, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  // Requisições autenticadas por ID Token no header Authorization não são
  // vulneráveis a CSRF: o navegador não anexa esse header automaticamente.
  if (req.authUser) {
    next();
    return;
  }
  const sid = req.sessionId;
  const expected = sid ? csrfTokenFor(sid) : '';
  const provided = req.headers['x-csrf-token'];
  if (expected && typeof provided === 'string' && timingSafeEqualStrings(provided, expected)) {
    next();
    return;
  }
  res.status(403).json({
    ok: false,
    error: 'Token CSRF ausente ou inválido. Recarregue a página e tente novamente.',
  });
}

/* ---------- Utilitários seguros de caminho (anti path traversal) ---------- */
function resolveSessionDir(sessionId: string): string {
  if (!SAFE_ID_RE.test(sessionId)) {
    throw new Error('Sessão inválida.');
  }
  const dir = path.resolve(DATA_ROOT, sessionId);
  if (!dir.startsWith(DATA_ROOT + path.sep)) {
    throw new Error('Acesso negado ao diretório da sessão.');
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function resolveDatasetDir(sessionId: string, datasetId: string): string {
  if (!SAFE_ID_RE.test(datasetId)) {
    throw new Error('Identificador de base inválido.');
  }
  const sessionDir = resolveSessionDir(sessionId);
  const dir = path.resolve(sessionDir, datasetId);
  if (!dir.startsWith(sessionDir + path.sep)) {
    throw new Error('Acesso negado à base de dados.');
  }
  return dir;
}

/* ---------- Execução segura do motor Python/Pandas ---------- */
interface PythonResponse {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

async function runPythonProcessor(
  action: 'ingest' | 'reprofile' | 'preview_transform' | 'apply_transform' | 'reset_original',
  payload: Record<string, unknown>
): Promise<PythonResponse> {
  const parsed = await pythonWorkers.call<PythonResponse>(
    'processor',
    { ...payload, action },
    60_000,
    'O processamento do arquivo excedeu o tempo limite.'
  );
  if (!parsed.ok) {
    throw new Error(parsed.error || 'Erro retornado pelo motor Pandas.');
  }
  return parsed;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

function safeBaseName(originalName: string): string {
  const withoutExt = path.basename(originalName, path.extname(originalName));
  return withoutExt.replace(/[\r\n\0<>:"/\\|?*]+/g, ' ').trim().slice(0, 120) || 'Base importada';
}

/* ---------- Validação de plano de tratamento ---------- */
const ALLOWED_MISSING_ACTIONS = new Set([
  'keep',
  'drop_rows',
  'mean',
  'median',
  'mode',
  'zero',
  'empty',
  'constant',
]);
const ALLOWED_TYPES = new Set(['string', 'integer', 'float', 'datetime', 'boolean']);

function sanitizePlan(raw: unknown): Record<string, unknown> {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const missingStrategies: Record<string, { action: string; value?: string }> = {};
  if (input.missingStrategies && typeof input.missingStrategies === 'object') {
    for (const [col, cfg] of Object.entries(input.missingStrategies as Record<string, unknown>)) {
      if (!cfg || typeof cfg !== 'object') continue;
      const c = cfg as Record<string, unknown>;
      const action = typeof c.action === 'string' && ALLOWED_MISSING_ACTIONS.has(c.action) ? c.action : 'keep';
      if (action === 'keep') continue;
      missingStrategies[col.slice(0, 128)] = {
        action,
        value: typeof c.value === 'string' ? c.value.slice(0, 120) : undefined,
      };
    }
  }

  const typeCasts: Record<string, string> = {};
  if (input.typeCasts && typeof input.typeCasts === 'object') {
    for (const [col, target] of Object.entries(input.typeCasts as Record<string, unknown>)) {
      if (typeof target === 'string' && ALLOWED_TYPES.has(target)) {
        typeCasts[col.slice(0, 128)] = target;
      }
    }
  }

  const duplicateSubset = Array.isArray(input.duplicateSubset)
    ? input.duplicateSubset.filter((x): x is string => typeof x === 'string').slice(0, 50)
    : undefined;

  return {
    removeDuplicates: Boolean(input.removeDuplicates),
    duplicateKeep: input.duplicateKeep === 'last' ? 'last' : 'first',
    duplicateSubset,
    trimStrings: Boolean(input.trimStrings),
    missingStrategies,
    typeCasts,
  };
}

interface StoredDatasetMeta {
  id: string;
  sessionId: string;
  name: string;
  originalFileName: string;
  description: string;
  sourceType: 'csv' | 'xlsx' | 'xls';
  sizeBytes: number;
  sizeLabel: string;
  uploadedAt: string;
  updatedAt: string;
  treatmentHistory: {
    id: string;
    appliedAt: string;
    changes: unknown[];
    warnings: string[];
    beforeRows: number;
    afterRows: number;
  }[];
  profile: Record<string, unknown>;
}

function readDatasetMeta(datasetDir: string): StoredDatasetMeta | null {
  const metaPath = path.join(datasetDir, 'metadata.json');
  if (!fs.existsSync(metaPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as StoredDatasetMeta;
  } catch {
    return null;
  }
}

function writeDatasetMeta(datasetDir: string, meta: StoredDatasetMeta): void {
  fs.writeFileSync(path.join(datasetDir, 'metadata.json'), JSON.stringify(meta, null, 2), 'utf-8');
}

/* ---------- Express App ---------- */
const app = express();
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (IS_PROD) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});
app.use(cookieParser());
app.use(express.json({ limit: '5mb' }));
app.use(jsonCompressionMiddleware);

// Upload em memória com validação rigorosa de extensão e tamanho
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      cb(new Error('Formato inválido. Envie apenas arquivos CSV, XLSX ou XLS.'));
      return;
    }
    cb(null, true);
  },
});

const SERVER_BOOT_TS = Date.now();

const globalApiLimiter = createSlidingRateLimiter({
  windowMs: 60_000,
  maxRequests: 180,
  message: 'Limite global de requisições atingido. Aguarde alguns segundos e tente novamente.',
});

const aiRouteLimiter = createSlidingRateLimiter({
  windowMs: 60_000,
  maxRequests: 35,
  message: 'Muitas chamadas aos modelos de IA em pouco tempo. Aguarde alguns segundos.',
});

const uploadRouteLimiter = createSlidingRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  message: 'Muitos uploads em sequência. Aguarde alguns segundos antes de enviar outro arquivo.',
});

const api = express.Router();
api.use(getOrCreateSession);
api.use((req: SessionRequest, res, next) => {
  const sessionId = req.sessionId!;
  Promise.all([
    sessionMetadataCache.hydrate(sessionId),
    sessionFileSync ? sessionFileSync.hydrateSession(sessionId) : Promise.resolve(),
  ])
    .then(() => {
      res.on('finish', () => {
        void sessionMetadataCache.flush(sessionId).catch((err) => {
          console.error('[persistence] Falha ao gravar metadados da sessão:', err);
        });
        if (sessionFileSync && !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
          void sessionFileSync.syncSession(sessionId).catch((err) => {
            console.error('[persistence] Falha ao sincronizar arquivos da sessão:', err);
          });
        }
      });
      next();
    })
    .catch(next);
});
api.use(requireCsrfCheck);
api.use(globalApiLimiter);

api.get('/health', (_req, res) => {
  res.json({
    ok: true,
    engine: 'python3-pandas',
    formats: ['csv', 'xlsx', 'xls'],
    uptimeSec: Math.floor((Date.now() - SERVER_BOOT_TS) / 1000),
    rateLimitActive: true,
    providers: {
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      anthropic: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
      deepseek: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
      openai: Boolean(process.env.OPENAI_API_KEY?.trim()),
    },
    sandboxIsolation: SANDBOX_ISOLATION,
    persistence: persistence.mode,
  });
});

api.get('/session', (req: SessionRequest, res) => {
  res.json({ ok: true, csrfToken: csrfTokenFor(req.sessionId!) });
});

/* ---------- Camada Multi-IA (Strategy/Factory/Registry/Router/Fallback) ---------- */
api.use('/ai', aiRouteLimiter, createAiRouter(getAIService()));
api.use('/datasets/upload', uploadRouteLimiter);

/* Listar datasets da sessão */
api.get('/datasets', (req: SessionRequest, res) => {
  try {
    const sessionDir = resolveSessionDir(req.sessionId!);
    const entries = fs.readdirSync(sessionDir, { withFileTypes: true });
    const list: StoredDatasetMeta[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;
      const meta = readDatasetMeta(path.join(sessionDir, entry.name));
      if (meta && meta.sessionId === req.sessionId) {
        list.push(meta);
      }
    }

    list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    res.json({ ok: true, datasets: list });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao listar bases.' });
  }
});

/* Upload e processamento real com Python/Pandas */
api.post('/datasets/upload', (req: SessionRequest, res) => {
  upload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      const msg =
        uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
          ? 'O arquivo excede o limite máximo de 25 MB.'
          : uploadErr.message || 'Falha no upload do arquivo.';
      res.status(400).json({ ok: false, error: msg });
      return;
    }

    if (!req.file) {
      res.status(400).json({ ok: false, error: 'Nenhum arquivo foi enviado.' });
      return;
    }

    const originalName = req.file.originalname;
    const ext = path.extname(originalName).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      res.status(400).json({ ok: false, error: 'Formato inválido. Utilize CSV, XLSX ou XLS.' });
      return;
    }

    // Validação básica de assinatura binária para XLSX (ZIP) e XLS (OLE2)
    if (ext === '.xlsx') {
      const sig = req.file.buffer.subarray(0, 4);
      if (!(sig[0] === 0x50 && sig[1] === 0x4b)) {
        res.status(400).json({ ok: false, error: 'Arquivo XLSX corrompido ou formato incompatível.' });
        return;
      }
    } else if (ext === '.xls') {
      const sig = req.file.buffer.subarray(0, 4);
      if (!(sig[0] === 0xd0 && sig[1] === 0xcf && sig[2] === 0x11 && sig[3] === 0xe0)) {
        res.status(400).json({ ok: false, error: 'Arquivo XLS inválido ou corrompido.' });
        return;
      }
    }

    const datasetId = `ds_${crypto.randomBytes(10).toString('hex')}`;
    let datasetDir = '';

    try {
      datasetDir = resolveDatasetDir(req.sessionId!, datasetId);
      fs.mkdirSync(datasetDir, { recursive: true });

      const rawPath = path.join(datasetDir, `upload${ext}`);
      const originalCsv = path.join(datasetDir, 'original.csv');
      const currentCsv = path.join(datasetDir, 'current.csv');
      fs.writeFileSync(rawPath, req.file.buffer);

      const sheetName =
        typeof req.body?.sheetName === 'string' && req.body.sheetName.trim()
          ? req.body.sheetName.trim().slice(0, 120)
          : undefined;

      const pyResult = await runPythonProcessor('ingest', {
        rawPath,
        ext,
        originalCsv,
        currentCsv,
        sheetName,
      });

      const now = new Date().toISOString();
      const profile = pyResult.profile as Record<string, unknown>;
      const customName =
        typeof req.body?.name === 'string' && req.body.name.trim()
          ? req.body.name.trim().slice(0, 120)
          : safeBaseName(originalName);
      const customDesc =
        typeof req.body?.description === 'string' && req.body.description.trim()
          ? req.body.description.trim().slice(0, 400)
          : `Base importada de ${originalName} e processada via Python/Pandas.`;

      const meta: StoredDatasetMeta = {
        id: datasetId,
        sessionId: req.sessionId!,
        name: customName,
        originalFileName: path.basename(originalName).slice(0, 180),
        description: customDesc,
        sourceType: ext.slice(1) as 'csv' | 'xlsx' | 'xls',
        sizeBytes: req.file.size,
        sizeLabel: formatBytes(req.file.size),
        uploadedAt: now,
        updatedAt: now,
        treatmentHistory: [],
        profile,
      };

      writeDatasetMeta(datasetDir, meta);
      res.status(201).json({ ok: true, dataset: meta });
    } catch (err) {
      if (datasetDir && fs.existsSync(datasetDir)) {
        fs.rmSync(datasetDir, { recursive: true, force: true });
      }
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao interpretar arquivo com Pandas.',
      });
    }
  });
});

/* Detalhe completo de um dataset */
api.get('/datasets/:id', (req: SessionRequest, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId!, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: 'Base de dados não encontrada nesta sessão.' });
      return;
    }
    res.json({ ok: true, dataset: meta });
  } catch {
    res.status(400).json({ ok: false, error: 'Identificador de base inválido.' });
  }
});

/* Endpoint dedicado de metadados estruturados para o Gemini */
api.get('/datasets/:id/gemini-context', (req: SessionRequest, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId!, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: 'Base não encontrada.' });
      return;
    }
    res.json({
      ok: true,
      context: {
        datasetId: meta.id,
        name: meta.name,
        sourceType: meta.sourceType,
        sizeLabel: meta.sizeLabel,
        updatedAt: meta.updatedAt,
        geminiContext: (meta.profile as Record<string, unknown>).geminiContext,
      },
    });
  } catch {
    res.status(400).json({ ok: false, error: 'Identificador inválido.' });
  }
});

/* Trocar aba de planilha Excel (re-ingere a partir do arquivo bruto salvo) */
api.post('/datasets/:id/sheet', async (req: SessionRequest, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId!, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: 'Base não encontrada.' });
      return;
    }
    const sheetName = typeof req.body?.sheetName === 'string' ? req.body.sheetName.trim() : '';
    if (!sheetName) {
      res.status(400).json({ ok: false, error: 'Informe o nome da planilha.' });
      return;
    }
    const rawPath = path.join(dir, `upload.${meta.sourceType}`);
    const pyResult = await runPythonProcessor('ingest', {
      rawPath,
      ext: `.${meta.sourceType}`,
      originalCsv: path.join(dir, 'original.csv'),
      currentCsv: path.join(dir, 'current.csv'),
      sheetName,
    });
    meta.profile = pyResult.profile as Record<string, unknown>;
    meta.treatmentHistory = [];
    meta.updatedAt = new Date().toISOString();
    writeDatasetMeta(dir, meta);
    res.json({ ok: true, dataset: meta });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao alternar planilha.',
    });
  }
});

/* Pré-visualizar alterações de limpeza/tratamento SEM alterar os dados salvos */
api.post('/datasets/:id/transform/preview', async (req: SessionRequest, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId!, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: 'Base não encontrada.' });
      return;
    }
    const plan = sanitizePlan(req.body?.plan);
    const pyResult = await runPythonProcessor('preview_transform', {
      currentCsv: path.join(dir, 'current.csv'),
      plan,
    });
    res.json(pyResult);
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao simular tratamento.',
    });
  }
});

/* Aplicar alterações de limpeza/tratamento definitivamente na versão atual */
api.post('/datasets/:id/transform/apply', async (req: SessionRequest, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId!, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: 'Base não encontrada.' });
      return;
    }
    const plan = sanitizePlan(req.body?.plan);
    const pyResult = await runPythonProcessor('apply_transform', {
      currentCsv: path.join(dir, 'current.csv'),
      plan,
    });

    const before = pyResult.before as { rowCount: number };
    const after = pyResult.after as { rowCount: number };
    const changes = (pyResult.changes as unknown[]) || [];
    const warnings = (pyResult.warnings as string[]) || [];

    meta.profile = pyResult.profile as Record<string, unknown>;
    meta.updatedAt = new Date().toISOString();
    meta.treatmentHistory = [
      {
        id: `tr_${crypto.randomBytes(6).toString('hex')}`,
        appliedAt: meta.updatedAt,
        changes,
        warnings,
        beforeRows: before.rowCount,
        afterRows: after.rowCount,
      },
      ...meta.treatmentHistory.slice(0, 19),
    ];
    writeDatasetMeta(dir, meta);

    res.json({
      ok: true,
      dataset: meta,
      before: pyResult.before,
      after: pyResult.after,
      changes,
      warnings,
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao aplicar tratamento.',
    });
  }
});

/* Restaurar base ao arquivo original */
api.post('/datasets/:id/reset', async (req: SessionRequest, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId!, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: 'Base não encontrada.' });
      return;
    }
    const pyResult = await runPythonProcessor('reset_original', {
      originalCsv: path.join(dir, 'original.csv'),
      currentCsv: path.join(dir, 'current.csv'),
    });
    meta.profile = pyResult.profile as Record<string, unknown>;
    meta.treatmentHistory = [];
    meta.updatedAt = new Date().toISOString();
    writeDatasetMeta(dir, meta);
    res.json({ ok: true, dataset: meta });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao restaurar base original.',
    });
  }
});

/* Exportar CSV tratado */
api.get('/datasets/:id/export', (req: SessionRequest, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId!, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: 'Base não encontrada.' });
      return;
    }
    const currentCsv = path.join(dir, 'current.csv');
    if (!fs.existsSync(currentCsv)) {
      res.status(404).json({ ok: false, error: 'Arquivo processado não encontrado.' });
      return;
    }
    const safeDownload = `${safeBaseName(meta.name).replace(/\s+/g, '_').toLowerCase()}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownload}"`);
    res.sendFile(currentCsv);
  } catch {
    res.status(400).json({ ok: false, error: 'Falha ao exportar arquivo.' });
  }
});

/* Remover dataset */
api.delete('/datasets/:id', (req: SessionRequest, res) => {
  try {
    const dir = resolveDatasetDir(req.sessionId!, req.params.id);
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== req.sessionId) {
      res.status(404).json({ ok: false, error: 'Base não encontrada.' });
      return;
    }
    fs.rmSync(dir, { recursive: true, force: true });
    res.json({ ok: true });
  } catch {
    res.status(400).json({ ok: false, error: 'Falha ao remover base.' });
  }
});

/* ---------- Chat com Gemini (histórico por sessão + controle de chamadas) ---------- */
interface StoredChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  datasetId?: string;
  datasetName?: string;
  attachments?: unknown[];
  toolTrace?: unknown[];
  traceId?: string;
  agentsUsed?: string[];
  provider?: string;
  model?: string;
  durationMs?: number;
  confidenceSeal?: ConfidenceSeal;
}

interface StoredChatSession {
  id: string;
  title: string;
  datasetId?: string;
  updatedAt: string;
  messages: StoredChatMessage[];
}

function readSessionChats(sessionId: string): StoredChatSession[] {
  return sessionMetadataCache.get<StoredChatSession[]>(sessionId, 'chats', []);
}

function writeSessionChats(sessionId: string, sessions: StoredChatSession[]): void {
  sessionMetadataCache.set(sessionId, 'chats', sessions.slice(0, 30));
}

function checkChatRateLimit(sessionId: string): { ok: boolean; error?: string; retryAfter?: number } {
  if (chatActiveRequests.has(sessionId)) {
    return {
      ok: false,
      error: 'Aguarde a resposta da pergunta atual antes de enviar uma nova mensagem.',
      retryAfter: 2,
    };
  }
  const now = Date.now();
  const windowStart = now - 60_000;
  const timestamps = (chatRateBuckets.get(sessionId) || []).filter((ts) => ts > windowStart);

  if (timestamps.length > 0 && now - timestamps[timestamps.length - 1] < CHAT_MIN_INTERVAL_MS) {
    return {
      ok: false,
      error: 'Muitas mensagens seguidas. Aguarde um segundo antes de enviar novamente.',
      retryAfter: 2,
    };
  }
  if (timestamps.length >= CHAT_RATE_LIMIT_PER_MIN) {
    const retryAfter = Math.max(1, Math.ceil((timestamps[0] + 60_000 - now) / 1000));
    return {
      ok: false,
      error: `Limite de ${CHAT_RATE_LIMIT_PER_MIN} perguntas por minuto atingido. Tente novamente em ${retryAfter}s.`,
      retryAfter,
    };
  }
  timestamps.push(now);
  chatRateBuckets.set(sessionId, timestamps);
  return { ok: true };
}

api.get('/chat/status', (req: SessionRequest, res) => {
  const now = Date.now();
  const recent = (chatRateBuckets.get(req.sessionId!) || []).filter((ts) => ts > now - 60_000);
  res.json({
    ok: true,
    configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    model: GEMINI_MODEL,
    rateLimitPerMinute: CHAT_RATE_LIMIT_PER_MIN,
    remainingInWindow: Math.max(0, CHAT_RATE_LIMIT_PER_MIN - recent.length),
  });
});

api.get('/chat/sessions', (req: SessionRequest, res) => {
  try {
    const sessions = readSessionChats(req.sessionId!);
    sessions.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    res.json({ ok: true, sessions });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao carregar conversas.' });
  }
});

api.post('/chat/sessions', (req: SessionRequest, res) => {
  try {
    const sessions = readSessionChats(req.sessionId!);
    const datasetId =
      typeof req.body?.datasetId === 'string' && SAFE_ID_RE.test(req.body.datasetId)
        ? req.body.datasetId
        : undefined;
    const newSession: StoredChatSession = {
      id: `chat_${crypto.randomBytes(8).toString('hex')}`,
      title: 'Nova conversa',
      datasetId,
      updatedAt: new Date().toISOString(),
      messages: [],
    };
    const next = [newSession, ...sessions];
    writeSessionChats(req.sessionId!, next);
    res.status(201).json({ ok: true, session: newSession });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao criar conversa.' });
  }
});

api.delete('/chat/sessions/:id', (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador de conversa inválido.' });
      return;
    }
    const sessions = readSessionChats(req.sessionId!);
    const next = sessions.filter((s) => s.id !== req.params.id);
    writeSessionChats(req.sessionId!, next);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao remover conversa.' });
  }
});

api.post('/chat', async (req: SessionRequest, res) => {
  const sessionId = req.sessionId!;
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const requestedChatId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
  const requestedDatasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';

  if (!message) {
    res.status(400).json({ ok: false, error: 'Digite uma pergunta antes de enviar.' });
    return;
  }
  if (message.length > 4000) {
    res.status(400).json({ ok: false, error: 'A pergunta excede o limite de 4.000 caracteres.' });
    return;
  }

  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({
      ok: false,
      error: limitCheck.error,
      retryAfterSeconds: limitCheck.retryAfter,
    });
    return;
  }

  chatActiveRequests.add(sessionId);
  try {
    let datasetMeta: {
      id: string;
      name: string;
      originalFileName: string;
      sizeLabel: string;
      geminiContext: Record<string, unknown>;
    } | null = null;
    let currentCsvPath: string | null = null;

    if (requestedDatasetId) {
      if (!SAFE_ID_RE.test(requestedDatasetId)) {
        res.status(400).json({ ok: false, error: 'Identificador de base inválido.' });
        return;
      }
      const dir = resolveDatasetDir(sessionId, requestedDatasetId);
      const meta = readDatasetMeta(dir);
      if (meta && meta.sessionId === sessionId) {
        datasetMeta = {
          id: meta.id,
          name: meta.name,
          originalFileName: meta.originalFileName,
          sizeLabel: meta.sizeLabel,
          geminiContext: ((meta.profile as Record<string, unknown>).geminiContext || {}) as Record<string, unknown>,
        };
        currentCsvPath = path.join(dir, 'current.csv');
      }
    }

    const sessions = readSessionChats(sessionId);
    let session = requestedChatId ? sessions.find((s) => s.id === requestedChatId) : undefined;
    if (!session) {
      session = {
        id: SAFE_ID_RE.test(requestedChatId) ? requestedChatId : `chat_${crypto.randomBytes(8).toString('hex')}`,
        title: message.length > 46 ? `${message.slice(0, 46)}...` : message,
        datasetId: datasetMeta?.id,
        updatedAt: new Date().toISOString(),
        messages: [],
      };
      sessions.unshift(session);
    }

    const historyForGemini = session.messages.slice(-10).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const agentResult = await runDataAgent({
      question: message,
      history: historyForGemini,
      datasetMeta,
      currentCsvPath,
      analyticsScriptPath: ANALYTICS_TOOLS_SCRIPT,
    });

    const now = new Date().toISOString();
    const userMessage: StoredChatMessage = {
      id: `msg_${crypto.randomBytes(6).toString('hex')}`,
      role: 'user',
      content: message,
      timestamp: now,
      datasetId: datasetMeta?.id,
      datasetName: datasetMeta?.name,
    };
    const assistantMessage: StoredChatMessage = {
      id: `msg_${crypto.randomBytes(6).toString('hex')}`,
      role: 'assistant',
      content: agentResult.reply,
      timestamp: new Date().toISOString(),
      datasetId: datasetMeta?.id,
      datasetName: datasetMeta?.name,
      attachments: agentResult.attachments,
      toolTrace: agentResult.toolTrace,
      model: agentResult.model,
      durationMs: agentResult.durationMs,
    };

    if (session.messages.length === 0) {
      session.title = message.length > 46 ? `${message.slice(0, 46)}...` : message;
    }
    session.datasetId = datasetMeta?.id ?? session.datasetId;
    session.updatedAt = assistantMessage.timestamp;
    session.messages = [...session.messages, userMessage, assistantMessage].slice(-60);

    const updatedSessions = [session, ...sessions.filter((s) => s.id !== session!.id)];
    writeSessionChats(sessionId, updatedSessions);

    res.json({
      ok: true,
      session,
      userMessage,
      assistantMessage,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});

/* ---------- Arquitetura Multiagente (Orquestrador + SQL + Python + Visualização + Analista) ---------- */
function readSessionTraces(sessionId: string): AnalysisTrace[] {
  return sessionMetadataCache.get<AnalysisTrace[]>(sessionId, 'traces', []);
}

function writeSessionTraces(sessionId: string, traces: AnalysisTrace[]): void {
  sessionMetadataCache.set(sessionId, 'traces', traces.slice(0, 40));
}

function traceToAttachments(trace: AnalysisTrace): unknown[] {
  const attachments: unknown[] = [];
  if (trace.metrics && trace.metrics.length > 0) {
    attachments.push({
      type: 'metrics',
      metrics: trace.metrics.map((m) => ({ label: m.label, value: m.value })),
    });
  }
  if (trace.chart && trace.chart.data.length > 0) {
    attachments.push({
      type: 'chart',
      title: trace.chart.title,
      chartType: trace.chart.chartType,
      seriesLabels: { primary: trace.chart.primaryLabel },
      chartData: trace.chart.data,
    });
  }
  if (trace.table && trace.table.rows.length > 0) {
    attachments.push({
      type: 'table',
      title: trace.table.title,
      columns: trace.table.columns,
      rows: trace.table.rows,
    });
  }
  if (trace.sqlResult && trace.sqlResult.sql) {
    attachments.push({
      type: 'code',
      title: trace.sqlResult.error ? 'Consulta SQL (com erro)' : 'Consulta SQL executada',
      language: 'sql',
      code: trace.sqlResult.sql,
    });
  }
  return attachments;
}

function loadSessionDatasetForAgent(
  sessionId: string,
  requestedDatasetId: string
): {
  datasetMeta: {
    id: string;
    name: string;
    originalFileName: string;
    sizeLabel: string;
    geminiContext: Record<string, unknown>;
  } | null;
  currentCsvPath: string | null;
} {
  if (!requestedDatasetId) {
    return { datasetMeta: null, currentCsvPath: null };
  }
  if (!SAFE_ID_RE.test(requestedDatasetId)) {
    throw new Error('Identificador de base inválido.');
  }
  const dir = resolveDatasetDir(sessionId, requestedDatasetId);
  const meta = readDatasetMeta(dir);
  if (!meta || meta.sessionId !== sessionId) {
    return { datasetMeta: null, currentCsvPath: null };
  }
  return {
    datasetMeta: {
      id: meta.id,
      name: meta.name,
      originalFileName: meta.originalFileName,
      sizeLabel: meta.sizeLabel,
      geminiContext: ((meta.profile as Record<string, unknown>).geminiContext || {}) as Record<string, unknown>,
    },
    currentCsvPath: path.join(dir, 'current.csv'),
  };
}

api.get('/agents/status', (_req, res) => {
  const aiProviders = getAIService().listProviders();
  res.json({
    ok: true,
    configured: aiProviders.some((provider) => provider.configured && provider.enabled),
    model: ORCHESTRATOR_MODEL,
    providers: aiProviders.map((provider) => ({
      id: provider.id,
      label: provider.label,
      model: provider.model,
      enabled: provider.enabled,
      configured: provider.configured,
    })),
    agents: [
      'Agente Orquestrador',
      'Agente SQL',
      'Agente Python',
      'Agente Visualização',
      'Agente Analista',
    ],
  });
});

api.get('/agents/traces', (req: SessionRequest, res) => {
  try {
    const traces = readSessionTraces(req.sessionId!);
    traces.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json({ ok: true, traces });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao listar execuções.' });
  }
});

api.get('/agents/traces/:id', (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador de execução inválido.' });
      return;
    }
    const traces = readSessionTraces(req.sessionId!);
    const found = traces.find((t) => t.id === req.params.id);
    if (!found) {
      res.status(404).json({ ok: false, error: 'Execução de análise não encontrada.' });
      return;
    }
    res.json({ ok: true, trace: found });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao consultar execução.' });
  }
});

api.delete('/agents/traces/:id', (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador de execução inválido.' });
      return;
    }
    const traces = readSessionTraces(req.sessionId!);
    writeSessionTraces(
      req.sessionId!,
      traces.filter((t) => t.id !== req.params.id)
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao excluir execução.' });
  }
});

api.post('/agents/run', async (req: SessionRequest, res) => {
  const sessionId = req.sessionId!;
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  const requestedDatasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
  const requestedChatId = typeof req.body?.chatSessionId === 'string' ? req.body.chatSessionId.trim() : '';
  const extraGuidance =
    typeof req.body?.extraGuidance === 'string' ? req.body.extraGuidance.trim().slice(0, 600) : undefined;
  const rawProvider = typeof req.body?.provider === 'string' ? req.body.provider.trim().toLowerCase() : '';
  let selectedProvider: AIProviderId | undefined;
  if (rawProvider && rawProvider !== 'auto') {
    if (!isAIProviderId(rawProvider)) {
      res.status(400).json({ ok: false, error: 'Provedor de IA inválido. Escolha Gemini, Claude, DeepSeek, ChatGPT ou Automático.' });
      return;
    }
    selectedProvider = rawProvider;
  }
  const syncChat = req.body?.syncChat !== false && Boolean(requestedChatId || req.body?.syncChat === true);

  if (!question) {
    res.status(400).json({ ok: false, error: 'Digite uma pergunta para iniciar a análise multiagente.' });
    return;
  }
  if (question.length > 4000) {
    res.status(400).json({ ok: false, error: 'A pergunta excede o limite de 4.000 caracteres.' });
    return;
  }

  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({
      ok: false,
      error: limitCheck.error,
      retryAfterSeconds: limitCheck.retryAfter,
    });
    return;
  }

  chatActiveRequests.add(sessionId);
  try {
    const { datasetMeta, currentCsvPath } = loadSessionDatasetForAgent(sessionId, requestedDatasetId);
    const sessions = readSessionChats(sessionId);
    let chatSession = requestedChatId ? sessions.find((s) => s.id === requestedChatId) : undefined;
    const historyForAgent = chatSession
      ? chatSession.messages.slice(-8).map((m) => ({ role: m.role, content: m.content }))
      : [];

    const officialMetrics = await metricStore.matches(question);
    const sqlExamples = await correctionMemory.findSimilar(question);
    const trace = await executeMultiAgentAnalysis({
      question,
      history: historyForAgent,
      datasetMeta,
      currentCsvPath,
      sqlScriptPath: SQL_ENGINE_SCRIPT,
      analyticsScriptPath: ANALYTICS_TOOLS_SCRIPT,
      extraGuidance,
      provider: selectedProvider,
      officialMetrics,
      sqlExamples,
    });

    const traces = readSessionTraces(sessionId);
    writeSessionTraces(sessionId, [trace, ...traces.filter((t) => t.id !== trace.id)]);

    if (syncChat) {
      if (!chatSession) {
        chatSession = {
          id: SAFE_ID_RE.test(requestedChatId) ? requestedChatId : `chat_${crypto.randomBytes(8).toString('hex')}`,
          title: question.length > 46 ? `${question.slice(0, 46)}...` : question,
          datasetId: datasetMeta?.id,
          updatedAt: new Date().toISOString(),
          messages: [],
        };
      }

      const agentsUsed = Array.from(
        new Set(
          trace.steps
            .filter((s) => s.status !== 'skipped')
            .map((s) => s.agentName)
        )
      );
      const toolTrace = trace.steps
        .filter((s) => s.status !== 'skipped')
        .map((s) => ({
          tool: s.toolsUsed[0] || s.agent,
          arguments: (s.inputPreview as Record<string, unknown>) || {},
          ok: s.status !== 'failed',
          summary: `${s.agentName}: ${s.summary}`,
        }));

      const userMessage: StoredChatMessage = {
        id: `msg_${crypto.randomBytes(6).toString('hex')}`,
        role: 'user',
        content: question,
        timestamp: new Date().toISOString(),
        datasetId: datasetMeta?.id,
        datasetName: datasetMeta?.name,
      };
      const assistantMessage: StoredChatMessage = {
        id: `msg_${crypto.randomBytes(6).toString('hex')}`,
        role: 'assistant',
        content: trace.finalAnswer,
        timestamp: trace.createdAt,
        datasetId: datasetMeta?.id,
        datasetName: datasetMeta?.name,
        attachments: traceToAttachments(trace),
        toolTrace,
        traceId: trace.id,
        agentsUsed,
        provider: trace.provider,
        model: trace.model,
        durationMs: trace.totalDurationMs,
        confidenceSeal: trace.confidenceSeal,
      };

      if (chatSession.messages.length === 0) {
        chatSession.title = question.length > 46 ? `${question.slice(0, 46)}...` : question;
      }
      chatSession.datasetId = datasetMeta?.id ?? chatSession.datasetId;
      chatSession.updatedAt = assistantMessage.timestamp;
      chatSession.messages = [...chatSession.messages, userMessage, assistantMessage].slice(-60);

      writeSessionChats(sessionId, [chatSession, ...sessions.filter((s) => s.id !== chatSession!.id)]);
      res.json({ ok: true, trace, session: chatSession, userMessage, assistantMessage });
      return;
    }

    res.json({ ok: true, trace });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});

api.post('/agents/traces/:id/retry', async (req: SessionRequest, res) => {
  const sessionId = req.sessionId!;
  if (!SAFE_ID_RE.test(req.params.id)) {
    res.status(400).json({ ok: false, error: 'Identificador de execução inválido.' });
    return;
  }

  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({
      ok: false,
      error: limitCheck.error,
      retryAfterSeconds: limitCheck.retryAfter,
    });
    return;
  }

  const existingTraces = readSessionTraces(sessionId);
  const original = existingTraces.find((t) => t.id === req.params.id);
  if (!original) {
    res.status(404).json({ ok: false, error: 'Execução original não encontrada.' });
    return;
  }

  const extraGuidance =
    typeof req.body?.extraGuidance === 'string' && req.body.extraGuidance.trim()
      ? req.body.extraGuidance.trim().slice(0, 600)
      : `Nova execução solicitada pelo usuário após revisão da análise anterior (${original.id}). Revise possíveis inconsistências e valide os cálculos.`;

  chatActiveRequests.add(sessionId);
  try {
    const { datasetMeta, currentCsvPath } = loadSessionDatasetForAgent(
      sessionId,
      original.datasetId || ''
    );

    const officialMetrics = await metricStore.matches(original.question);
    const sqlExamples = await correctionMemory.findSimilar(original.question);
    const trace = await executeMultiAgentAnalysis({
      question: original.question,
      history: [],
      datasetMeta,
      currentCsvPath,
      sqlScriptPath: SQL_ENGINE_SCRIPT,
      analyticsScriptPath: ANALYTICS_TOOLS_SCRIPT,
      extraGuidance,
      officialMetrics,
      sqlExamples,
    });

    writeSessionTraces(sessionId, [trace, ...existingTraces.filter((t) => t.id !== trace.id)]);
    res.json({ ok: true, trace });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});

/* ---------- Módulo de Banco de Dados e Consultas SQL (SQLAlchemy + PostgreSQL/Supabase) ---------- */
async function runDbEngine(
  payload: Record<string, unknown>,
  timeoutMs = 25_000
): Promise<PythonResponse> {
  const action = String(payload.action || '');
  const datasetCsvMap = payload.datasetCsvMap;
  let cacheKey: string | null = null;
  if (
    action === 'inspect_schema' &&
    payload.sourceMode === 'dataset' &&
    datasetCsvMap &&
    typeof datasetCsvMap === 'object'
  ) {
    const map = datasetCsvMap as Record<string, string>;
    cacheKey = hashCacheKey('db:schema', {
      dataset: Object.keys(map)
        .sort()
        .map((table) => [table, map[table], fileSignature(map[table])]),
      allowedTables: payload.allowedTables ?? null,
      filterToAllowed: Boolean(payload.filterToAllowed),
    });
    const cached = resultCache.get<PythonResponse>(cacheKey);
    if (cached) return cached;
  }

  let parsed: PythonResponse;
  try {
    parsed = await pythonWorkers.call<PythonResponse>(
      'db',
      payload,
      timeoutMs,
      'A operação SQLAlchemy excedeu o tempo limite de execução. Tente novamente ou reduza o volume de dados.'
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao executar operação SQLAlchemy.';
    throw new Error(formatFriendlySqlError(message));
  }
  if (!parsed.ok) {
    const error = new Error(
      formatFriendlySqlError(parsed.error || 'Erro retornado pelo motor SQLAlchemy.')
    ) as Error & { validation?: unknown };
    if (parsed.validation) error.validation = parsed.validation;
    throw error;
  }
  if (cacheKey) resultCache.set(cacheKey, parsed, DB_SCHEMA_CACHE_TTL_MS);
  return parsed;
}

function sanitizeDbPermissions(raw: unknown): DbConnectionPermissions {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const role = obj.role === 'viewer' || obj.role === 'admin' ? obj.role : 'analyst';
  const maxAllowedByRole = role === 'viewer' ? 100 : 500;
  const maxRowsRaw = Number(obj.maxRows || (role === 'viewer' ? 100 : 200));
  const timeoutRaw = Number(obj.timeoutSec || 8);
  return {
    role,
    allowOnlySelect: obj.allowOnlySelect === false ? false : true, // SELECT por padrão!
    maxRows: Math.max(1, Math.min(Number.isFinite(maxRowsRaw) ? Math.floor(maxRowsRaw) : 200, maxAllowedByRole)),
    timeoutSec: Math.max(2, Math.min(Number.isFinite(timeoutRaw) ? Math.floor(timeoutRaw) : 8, 15)),
    allowAiAccess: obj.allowAiAccess === false ? false : true,
  };
}

function requestsPrivilegedDbPermissions(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return obj.allowOnlySelect === false || obj.role === 'admin';
}

function requireAdminForPrivilegedDbPermissions(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (requestsPrivilegedDbPermissions(req.body?.permissions)) {
    void requireAuthenticatedAdmin(req, res, next);
    return;
  }
  next();
}

function safeTableIdentifier(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  if (!cleaned) return 'dados';
  return /^[0-9]/.test(cleaned) ? `t_${cleaned}` : cleaned;
}

function buildSessionDatasetCsvMap(sessionId: string, singleDatasetId?: string): {
  csvMap: Record<string, string>;
  labelMap: Record<string, string>;
} {
  const sessionDir = resolveSessionDir(sessionId);
  const entries = fs.readdirSync(sessionDir, { withFileTypes: true });
  const csvMap: Record<string, string> = {};
  const labelMap: Record<string, string> = {};
  const usedNames = new Set<string>();

  for (const entry of entries) {
    if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;
    if (singleDatasetId && entry.name !== singleDatasetId) continue;
    const dir = path.join(sessionDir, entry.name);
    const csvPath = path.join(dir, 'current.csv');
    const meta = readDatasetMeta(dir);
    if (!meta || meta.sessionId !== sessionId || !fs.existsSync(csvPath)) continue;
    let tblName = safeTableIdentifier(meta.name);
    let suffix = 2;
    while (usedNames.has(tblName)) {
      tblName = `${safeTableIdentifier(meta.name)}_${suffix++}`;
    }
    usedNames.add(tblName);
    csvMap[tblName] = csvPath;
    labelMap[tblName] = meta.name;
  }
  return { csvMap, labelMap };
}

function decryptVaultCredentials(blob: string): { username: string; password: string } {
  try {
    return decryptCredentials(blob, DB_VAULT_SECRET);
  } catch (err) {
    if (DB_VAULT_PREVIOUS_SECRET) {
      return decryptCredentials(blob, DB_VAULT_PREVIOUS_SECRET);
    }
    throw err;
  }
}

function buildConnectionPayload(conn: StoredDbConnection): Record<string, unknown> {
  const creds = decryptVaultCredentials(conn.encryptedCredentials);
  return {
    host: conn.host,
    port: conn.port,
    database: conn.database,
    schema: conn.schema,
    sslMode: conn.sslMode,
    username: creds.username,
    password: creds.password,
  };
}

api.get('/db/connections', (req: SessionRequest, res) => {
  try {
    const sessionDir = resolveSessionDir(req.sessionId!);
    const list = readConnectionsFile(sessionDir);
    res.json({ ok: true, connections: list.map(toPublicConnection) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao listar conexões.' });
  }
});

api.post('/db/connections', requireAdminForPrivilegedDbPermissions, async (req: SessionRequest, res) => {
  try {
    const sessionId = req.sessionId!;
    const sessionDir = resolveSessionDir(sessionId);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    const uri = typeof req.body?.uri === 'string' ? req.body.uri.trim() : '';
    const schema = typeof req.body?.schema === 'string' && req.body.schema.trim()
      ? req.body.schema.trim().replace(/[^a-zA-Z0-9_]/g, '').slice(0, 64) || 'public'
      : 'public';
    const testOnSave = req.body?.testOnSave !== false;

    let engine: DbEngineType = req.body?.engine === 'supabase' ? 'supabase' : 'postgresql';
    let host = '';
    let port = 5432;
    let database = '';
    let username = '';
    let password = '';
    let sslMode: StoredDbConnection['sslMode'] = 'require';

    if (uri) {
      const parsed = parseConnectionUri(uri);
      host = parsed.host;
      port = parsed.port;
      database = parsed.database;
      username = parsed.username;
      password = parsed.password;
      sslMode = parsed.sslMode;
      engine = req.body?.engine === 'supabase' || req.body?.engine === 'postgresql'
        ? req.body.engine
        : parsed.engine;
    } else {
      host = typeof req.body?.host === 'string' ? req.body.host.trim().slice(0, 255) : '';
      port = Number(req.body?.port || 5432);
      database = typeof req.body?.database === 'string' ? req.body.database.trim().slice(0, 128) : '';
      username = typeof req.body?.username === 'string' ? req.body.username.trim().slice(0, 128) : '';
      password = typeof req.body?.password === 'string' ? req.body.password : '';
      const rawSsl = String(req.body?.sslMode || 'require').toLowerCase();
      sslMode = (['require', 'verify-ca', 'verify-full', 'prefer', 'disable'].includes(rawSsl)
        ? rawSsl
        : 'require') as StoredDbConnection['sslMode'];
    }

    if (!name || !host || !database || !username) {
      res.status(400).json({ ok: false, error: 'Preencha nome, host, banco de dados e usuário (ou informe uma URI válida).' });
      return;
    }
    if (!Number.isFinite(port) || port < 1 || port > 65535) {
      res.status(400).json({ ok: false, error: 'Porta inválida. Informe um valor entre 1 e 65535.' });
      return;
    }

    const existingConnections = readConnectionsFile(sessionDir);
    const existingByName = existingConnections.find(
      (c) => c.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (existingByName) {
      res.json({ ok: true, connection: toPublicConnection(existingByName) });
      return;
    }

    const permissions = sanitizeDbPermissions(req.body?.permissions);
    const allowedTables = Array.isArray(req.body?.allowedTables)
      ? req.body.allowedTables.filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 200)
      : [];

    const now = new Date().toISOString();
    const record: StoredDbConnection = {
      id: `dbc_${crypto.randomBytes(8).toString('hex')}`,
      sessionId,
      name,
      engine,
      host,
      port,
      database,
      schema,
      sslMode,
      encryptedCredentials: encryptCredentials({ username, password }, DB_VAULT_SECRET),
      status: 'pending',
      allowedTables,
      permissions,
      createdAt: now,
      updatedAt: now,
    };

    if (testOnSave) {
      try {
        const testRes = await runDbEngine({
          action: 'test_connection',
          sourceMode: 'external',
          timeoutSec: permissions.timeoutSec,
          connection: { host, port, database, schema, sslMode, username, password },
        });
        record.status = 'connected';
        record.serverVersion = String(testRes.version || '');
        record.tableCount = Number(testRes.tableCount || 0);
        record.lastChecked = new Date().toISOString();
        record.lastError = undefined;
      } catch (err) {
        record.status = 'error';
        record.lastChecked = new Date().toISOString();
        record.lastError = err instanceof Error ? err.message : 'Falha ao conectar.';
      }
    }

    const existing = readConnectionsFile(sessionDir);
    writeConnectionsFile(sessionDir, [record, ...existing]);
    res.status(201).json({ ok: true, connection: toPublicConnection(record) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao cadastrar conexão.' });
  }
});

api.post('/db/connections/:id/test', async (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const sessionDir = resolveSessionDir(req.sessionId!);
    const list = readConnectionsFile(sessionDir);
    const idx = list.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'Conexão não encontrada.' });
      return;
    }
    const conn = list[idx];
    try {
      const testRes = await runDbEngine({
        action: 'test_connection',
        sourceMode: 'external',
        timeoutSec: conn.permissions.timeoutSec,
        connection: buildConnectionPayload(conn),
      });
      conn.status = 'connected';
      conn.serverVersion = String(testRes.version || '');
      conn.tableCount = Number(testRes.tableCount || 0);
      conn.lastChecked = new Date().toISOString();
      conn.lastError = undefined;
      conn.updatedAt = conn.lastChecked;
      writeConnectionsFile(sessionDir, list);
      res.json({
        ok: true,
        connection: toPublicConnection(conn),
        latencyMs: testRes.latencyMs,
        tableCount: testRes.tableCount,
        version: testRes.version,
      });
    } catch (err) {
      conn.status = 'error';
      conn.lastChecked = new Date().toISOString();
      conn.lastError = err instanceof Error ? err.message : 'Falha no teste de conexão.';
      conn.updatedAt = conn.lastChecked;
      writeConnectionsFile(sessionDir, list);
      res.status(400).json({ ok: false, error: conn.lastError, connection: toPublicConnection(conn) });
    }
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro interno.' });
  }
});

api.patch('/db/connections/:id/permissions', requireAdminForPrivilegedDbPermissions, (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const sessionDir = resolveSessionDir(req.sessionId!);
    const list = readConnectionsFile(sessionDir);
    const conn = list.find((c) => c.id === req.params.id);
    if (!conn) {
      res.status(404).json({ ok: false, error: 'Conexão não encontrada.' });
      return;
    }
    if (Array.isArray(req.body?.allowedTables)) {
      conn.allowedTables = req.body.allowedTables
        .filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0)
        .slice(0, 200);
    }
    if (req.body?.permissions) {
      conn.permissions = sanitizeDbPermissions(req.body.permissions);
    }
    conn.updatedAt = new Date().toISOString();
    writeConnectionsFile(sessionDir, list);
    res.json({ ok: true, connection: toPublicConnection(conn) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao atualizar permissões.' });
  }
});

api.delete('/db/connections/:id', (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const sessionDir = resolveSessionDir(req.sessionId!);
    const list = readConnectionsFile(sessionDir);
    writeConnectionsFile(
      sessionDir,
      list.filter((c) => c.id !== req.params.id)
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao remover conexão.' });
  }
});

/* Inspecionar tabelas, colunas, PKs, FKs (relacionamentos) e índices via SQLAlchemy */
api.get('/db/schema', async (req: SessionRequest, res) => {
  try {
    const sessionId = req.sessionId!;
    const sourceType = req.query.sourceType === 'external' ? 'external' : 'dataset';
    const sourceId = typeof req.query.sourceId === 'string' ? req.query.sourceId.trim() : '';
    const filterToAllowed = req.query.onlyAuthorized === 'true';

    if (sourceType === 'external') {
      if (!SAFE_ID_RE.test(sourceId)) {
        res.status(400).json({ ok: false, error: 'Identificador de conexão inválido.' });
        return;
      }
      const sessionDir = resolveSessionDir(sessionId);
      const list = readConnectionsFile(sessionDir);
      const conn = list.find((c) => c.id === sourceId);
      if (!conn) {
        res.status(404).json({ ok: false, error: 'Conexão não encontrada.' });
        return;
      }
      const out = await runDbEngine({
        action: 'inspect_schema',
        sourceMode: 'external',
        timeoutSec: conn.permissions.timeoutSec,
        connection: buildConnectionPayload(conn),
        allowedTables: conn.allowedTables,
        filterToAllowed,
      });
      conn.tableCount = Number((out.schemaInfo as Record<string, unknown>)?.tableCount || 0);
      conn.status = 'connected';
      conn.lastChecked = new Date().toISOString();
      conn.lastError = undefined;
      writeConnectionsFile(sessionDir, list);
      res.json({ ok: true, schemaInfo: out.schemaInfo, connection: toPublicConnection(conn) });
      return;
    }

    const { csvMap } = buildSessionDatasetCsvMap(sessionId, sourceId && SAFE_ID_RE.test(sourceId) ? sourceId : undefined);
    if (Object.keys(csvMap).length === 0) {
      res.json({
        ok: true,
        schemaInfo: { dialect: 'sqlite', schema: 'main', tableCount: 0, tables: [], relationships: [] },
      });
      return;
    }
    const out = await runDbEngine({
      action: 'inspect_schema',
      sourceMode: 'dataset',
      datasetCsvMap: csvMap,
    });
    res.json({ ok: true, schemaInfo: out.schemaInfo });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao inspecionar schema.' });
  }
});

/* Validar consulta SQL sem executar */
api.post('/db/sql/validate', async (req: SessionRequest, res) => {
  try {
    const sessionId = req.sessionId!;
    const sql = typeof req.body?.sql === 'string' ? req.body.sql : '';
    const sourceType = req.body?.sourceType === 'external' ? 'external' : 'dataset';
    const sourceId = typeof req.body?.sourceId === 'string' ? req.body.sourceId.trim() : '';

    let allowOnlySelect = true;
    let allowedTables: string[] | undefined;

    if (sourceType === 'external' && SAFE_ID_RE.test(sourceId)) {
      const conn = readConnectionsFile(resolveSessionDir(sessionId)).find((c) => c.id === sourceId);
      if (conn) {
        allowOnlySelect = conn.permissions.allowOnlySelect;
        allowedTables = conn.allowedTables;
      }
    }

    const out = await runDbEngine({
      action: 'validate',
      sql,
      allowOnlySelect,
      allowedTables,
    });
    res.json({ ok: true, validation: out.validation });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Falha na validação SQL.' });
  }
});

/* Executar consulta SQL real com parâmetros nomeados (:param), limite e timeout */
api.post('/db/sql/execute', async (req: SessionRequest, res) => {
  const sessionId = req.sessionId!;
  const sessionDir = resolveSessionDir(sessionId);
  const sql = typeof req.body?.sql === 'string' ? req.body.sql.trim() : '';
  const sourceType = req.body?.sourceType === 'external' ? 'external' : 'dataset';
  const sourceId = typeof req.body?.sourceId === 'string' ? req.body.sourceId.trim() : '';
  const params = req.body?.params && typeof req.body.params === 'object' ? (req.body.params as Record<string, unknown>) : {};
  const requestedLimit = Number(req.body?.maxRows || 100);

  if (!sql) {
    res.status(400).json({ ok: false, error: 'Digite uma consulta SQL para executar.' });
    return;
  }

  let sourceName = 'Bases da sessão';
  let dialect = 'sqlite';
  let allowOnlySelect = true;
  let maxRows = Math.max(1, Math.min(Number.isFinite(requestedLimit) ? Math.floor(requestedLimit) : 100, 500));
  let timeoutSec = 8;
  let allowedTables: string[] | undefined;
  let payload: Record<string, unknown>;

  try {
    if (sourceType === 'external') {
      if (!SAFE_ID_RE.test(sourceId)) {
        res.status(400).json({ ok: false, error: 'Selecione uma conexão válida.' });
        return;
      }
      const conn = readConnectionsFile(sessionDir).find((c) => c.id === sourceId);
      if (!conn) {
        res.status(404).json({ ok: false, error: 'Conexão de banco não encontrada.' });
        return;
      }
      sourceName = conn.name;
      dialect = 'postgresql';
      allowOnlySelect = conn.permissions.allowOnlySelect;
      maxRows = Math.min(maxRows, conn.permissions.maxRows);
      timeoutSec = conn.permissions.timeoutSec;
      allowedTables = conn.allowedTables;
      payload = {
        action: 'execute',
        sourceMode: 'external',
        connection: buildConnectionPayload(conn),
        sql,
        params,
        allowOnlySelect,
        allowedTables,
        maxRows,
        timeoutSec,
      };
    } else {
      const { csvMap } = buildSessionDatasetCsvMap(sessionId, sourceId && SAFE_ID_RE.test(sourceId) ? sourceId : undefined);
      if (Object.keys(csvMap).length === 0) {
        res.status(400).json({ ok: false, error: 'Nenhuma base importada na sessão. Importe um CSV/XLSX/XLS ou conecte um banco PostgreSQL/Supabase.' });
        return;
      }
      sourceName = Object.keys(csvMap).length === 1 ? Object.keys(csvMap)[0] : 'Bases da sessão';
      payload = {
        action: 'execute',
        sourceMode: 'dataset',
        datasetCsvMap: csvMap,
        sql,
        params,
        allowOnlySelect: true,
        maxRows,
        timeoutSec,
      };
    }

    const out = await runDbEngine(payload);
    const entry: StoredSqlHistoryEntry = {
      id: `sql_${crypto.randomBytes(6).toString('hex')}`,
      title: sql.replace(/\s+/g, ' ').slice(0, 56),
      sourceType,
      sourceId: sourceId || 'session',
      sourceName,
      dialect: String(out.dialect || dialect),
      query: String(out.sql || sql),
      columns: (out.columns as string[]) || [],
      rows: (out.rows as (string | number | boolean | null)[][]) || [],
      rowCount: Number(out.rowCount || 0),
      truncated: Boolean(out.truncated),
      executionMs: Number(out.executionMs || 0),
      executedAt: new Date().toISOString(),
      status: 'success',
      paramsUsed: (out.boundParamsUsed as string[]) || [],
    };
    const history = readSqlHistoryFile(sessionDir);
    writeSqlHistoryFile(sessionDir, [entry, ...history]);

    res.json({ ok: true, result: entry, warnings: out.warnings || [] });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Erro ao executar consulta SQL.';
    const failedEntry: StoredSqlHistoryEntry = {
      id: `sql_${crypto.randomBytes(6).toString('hex')}`,
      title: sql.replace(/\s+/g, ' ').slice(0, 56),
      sourceType,
      sourceId: sourceId || 'session',
      sourceName,
      dialect,
      query: sql,
      columns: [],
      rows: [],
      rowCount: 0,
      executionMs: 0,
      executedAt: new Date().toISOString(),
      status: 'error',
      errorMessage: errMsg,
    };
    const history = readSqlHistoryFile(sessionDir);
    writeSqlHistoryFile(sessionDir, [failedEntry, ...history]);

    res.status(400).json({
      ok: false,
      error: errMsg,
      validation: (err as Error & { validation?: unknown }).validation,
      result: failedEntry,
    });
  }
});

/* Gerar consulta SQL com IA (SOMENTE sobre tabelas autorizadas) */
api.post('/db/sql/generate', async (req: SessionRequest, res) => {
  const sessionId = req.sessionId!;
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  const sourceType = req.body?.sourceType === 'external' ? 'external' : 'dataset';
  const sourceId = typeof req.body?.sourceId === 'string' ? req.body.sourceId.trim() : '';

  if (!question) {
    res.status(400).json({ ok: false, error: 'Descreva em português a consulta SQL desejada.' });
    return;
  }

  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({ ok: false, error: limitCheck.error });
    return;
  }

  chatActiveRequests.add(sessionId);
  try {
    let schemaInfo: Record<string, unknown>;
    let dialect = 'sqlite';
    let maxRows = 100;

    if (sourceType === 'external') {
      if (!SAFE_ID_RE.test(sourceId)) {
        res.status(400).json({ ok: false, error: 'Selecione uma conexão válida.' });
        return;
      }
      const conn = readConnectionsFile(resolveSessionDir(sessionId)).find((c) => c.id === sourceId);
      if (!conn) {
        res.status(404).json({ ok: false, error: 'Conexão não encontrada.' });
        return;
      }
      if (!conn.permissions.allowAiAccess) {
        res.status(403).json({ ok: false, error: 'O acesso da IA está desativado nas permissões desta conexão.' });
        return;
      }
      dialect = 'postgresql';
      maxRows = conn.permissions.maxRows;
      const schemaOut = await runDbEngine({
        action: 'inspect_schema',
        sourceMode: 'external',
        timeoutSec: conn.permissions.timeoutSec,
        connection: buildConnectionPayload(conn),
        allowedTables: conn.allowedTables,
        filterToAllowed: true, // Envia SOMENTE tabelas autorizadas para a IA!
      });
      schemaInfo = (schemaOut.schemaInfo as Record<string, unknown>) || {};
    } else {
      const { csvMap } = buildSessionDatasetCsvMap(sessionId, sourceId && SAFE_ID_RE.test(sourceId) ? sourceId : undefined);
      if (Object.keys(csvMap).length === 0) {
        res.status(400).json({ ok: false, error: 'Importe uma base de dados ou conecte um banco antes de gerar SQL com IA.' });
        return;
      }
      const schemaOut = await runDbEngine({
        action: 'inspect_schema',
        sourceMode: 'dataset',
        datasetCsvMap: csvMap,
      });
      schemaInfo = (schemaOut.schemaInfo as Record<string, unknown>) || {};
    }

    const generated = await generateSqlWithAi({
      question,
      dialect,
      authorizedSchema: schemaInfo,
      maxRows,
    });
    res.json({ ok: true, generated });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});

/* Explicar consulta SQL com IA */
api.post('/db/sql/explain', async (req: SessionRequest, res) => {
  const sessionId = req.sessionId!;
  const sql = typeof req.body?.sql === 'string' ? req.body.sql.trim() : '';
  const sourceType = req.body?.sourceType === 'external' ? 'external' : 'dataset';
  const sourceId = typeof req.body?.sourceId === 'string' ? req.body.sourceId.trim() : '';

  if (!sql) {
    res.status(400).json({ ok: false, error: 'Informe a consulta SQL que deseja explicar.' });
    return;
  }

  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({ ok: false, error: limitCheck.error });
    return;
  }

  chatActiveRequests.add(sessionId);
  try {
    const dialect = sourceType === 'external' ? 'postgresql' : 'sqlite';
    let allowedTables: string[] | undefined;
    if (sourceType === 'external' && SAFE_ID_RE.test(sourceId)) {
      const conn = readConnectionsFile(resolveSessionDir(sessionId)).find((c) => c.id === sourceId);
      if (conn) allowedTables = conn.allowedTables;
    }
    const validationRes = await runDbEngine({
      action: 'validate',
      sql,
      allowOnlySelect: true,
      allowedTables,
    });
    const validation = validationRes.validation as { warnings?: string[] } | undefined;

    const explanation = await explainSqlWithAi({
      sql,
      dialect,
      validationWarnings: validation?.warnings,
    });
    res.json({ ok: true, explanation, validation });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});

/* Histórico real de consultas SQL salvo na sessão */
api.get('/db/sql/history', (req: SessionRequest, res) => {
  try {
    const sessionDir = resolveSessionDir(req.sessionId!);
    const history = readSqlHistoryFile(sessionDir);
    res.json({ ok: true, history });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao ler histórico.' });
  }
});

api.delete('/db/sql/history/:id', (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const sessionDir = resolveSessionDir(req.sessionId!);
    const history = readSqlHistoryFile(sessionDir);
    writeSqlHistoryFile(
      sessionDir,
      history.filter((h) => h.id !== req.params.id)
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao excluir item.' });
  }
});

/* ---------- Camada semântica de métricas (glossário versionado por workspace) ---------- */
async function validateMetricFormula(
  sessionId: string,
  datasetId: string,
  formula: string
): Promise<{
  snapshot: MetricValidationSnapshot;
  preview: { columns: string[]; rows: unknown[][]; rowCount: number; truncated: boolean };
}> {
  const { csvMap, labelMap } = buildSessionDatasetCsvMap(
    sessionId,
    datasetId && SAFE_ID_RE.test(datasetId) ? datasetId : undefined
  );
  if (Object.keys(csvMap).length === 0) {
    throw new Error('Nenhuma base importada na sessão para validar a fórmula da métrica.');
  }
  const out = await runDbEngine({
    action: 'execute',
    sourceMode: 'dataset',
    datasetCsvMap: csvMap,
    sql: formula,
    params: {},
    allowOnlySelect: true,
    maxRows: 5,
    timeoutSec: 8,
  });
  const tableName = Object.keys(csvMap)[0];
  return {
    snapshot: {
      datasetName: datasetId ? labelMap[tableName] || tableName : 'Bases da sessão',
      tableName,
      columns: (out.columns as string[]) || [],
      rowCount: Number(out.rowCount || 0),
      executedAt: new Date().toISOString(),
    },
    preview: {
      columns: (out.columns as string[]) || [],
      rows: ((out.rows as unknown[][]) || []).slice(0, 5),
      rowCount: Number(out.rowCount || 0),
      truncated: Boolean(out.truncated),
    },
  };
}

function metricActor(req: SessionRequest): string {
  return req.authUser ? `user:${req.authUser.uid}` : `session:${req.sessionId}`;
}

api.get('/metrics', async (req: SessionRequest, res) => {
  try {
    const includeArchived = req.query.includeArchived === 'true';
    const metrics = await metricStore.list(includeArchived);
    res.json({ ok: true, metrics });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao listar métricas.' });
  }
});

api.post('/metrics/resolve', async (req: SessionRequest, res) => {
  try {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) {
      res.status(400).json({ ok: false, error: 'Informe a pergunta para resolver métricas.' });
      return;
    }
    res.json({ ok: true, matches: await metricStore.matches(question) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao resolver métricas.' });
  }
});

api.get('/metrics/:id', async (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const metric = await metricStore.get(req.params.id);
    if (!metric) {
      res.status(404).json({ ok: false, error: 'Métrica não encontrada.' });
      return;
    }
    res.json({ ok: true, metric, current: currentMetricVersion(metric) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao carregar métrica.' });
  }
});

api.post('/metrics', async (req: SessionRequest, res) => {
  try {
    const input = sanitizeMetricInput(req.body);
    const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
    const { snapshot } = await validateMetricFormula(req.sessionId!, datasetId, input.formula);
    const metric = await metricStore.create(input, metricActor(req), snapshot);
    res.status(201).json({ ok: true, metric, current: currentMetricVersion(metric) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao criar métrica.' });
  }
});

api.put('/metrics/:id', async (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const input = sanitizeMetricInput(req.body);
    const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
    const { snapshot } = await validateMetricFormula(req.sessionId!, datasetId, input.formula);
    const metric = await metricStore.update(req.params.id, input, metricActor(req), snapshot);
    res.json({ ok: true, metric, current: currentMetricVersion(metric) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao atualizar métrica.';
    res.status(/não encontrada/i.test(message) ? 404 : 400).json({ ok: false, error: message });
  }
});

api.post('/metrics/:id/archive', async (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const metric = await metricStore.archive(req.params.id);
    res.json({ ok: true, metric });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao arquivar métrica.';
    res.status(/não encontrada/i.test(message) ? 404 : 400).json({ ok: false, error: message });
  }
});

api.post('/metrics/:id/validate', async (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const metric = await metricStore.get(req.params.id);
    if (!metric) {
      res.status(404).json({ ok: false, error: 'Métrica não encontrada.' });
      return;
    }
    const version = currentMetricVersion(metric);
    if (!version) {
      res.status(400).json({ ok: false, error: 'Métrica sem versão vigente.' });
      return;
    }
    const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
    const result = await validateMetricFormula(req.sessionId!, datasetId, version.formula);
    res.json({ ok: true, metricId: metric.id, version: version.version, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Fórmula inválida.' });
  }
});

/* ---------- Memória de correções SQL (exemplos aprovados por workspace) ---------- */
function canReviewCorrection(req: SessionRequest, correction: SqlCorrectionExample): boolean {
  if (req.authUser) return true;
  return correction.createdBy === `session:${req.sessionId}`;
}

api.get('/corrections', async (req: SessionRequest, res) => {
  try {
    const raw = typeof req.query.status === 'string' ? req.query.status : '';
    const status = ['pending', 'approved', 'rejected'].includes(raw)
      ? (raw as 'pending' | 'approved' | 'rejected')
      : undefined;
    res.json({ ok: true, corrections: await correctionMemory.list(status) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao listar correções.' });
  }
});

api.get('/corrections/export', async (_req: SessionRequest, res) => {
  try {
    const examples = await correctionMemory.exportApproved();
    res.json({ ok: true, count: examples.length, examples });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao exportar correções.' });
  }
});

api.post('/corrections', async (req: SessionRequest, res) => {
  try {
    const input = sanitizeCorrectionInput(req.body);
    const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
    const { snapshot } = await validateMetricFormula(req.sessionId!, datasetId, input.correctedSql);
    const correction = await correctionMemory.submit(
      {
        ...input,
        schemaColumns: input.schemaColumns?.length ? input.schemaColumns : snapshot.columns,
        datasetName: input.datasetName || snapshot.datasetName,
      },
      metricActor(req),
      {
        datasetName: snapshot.datasetName,
        columns: snapshot.columns,
        rowCount: snapshot.rowCount,
        executedAt: snapshot.executedAt,
      }
    );
    res.status(201).json({ ok: true, correction });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao registrar correção.' });
  }
});

api.post('/corrections/:id/approve', async (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const existing = await correctionMemory.get(req.params.id);
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Correção não encontrada.' });
      return;
    }
    if (!canReviewCorrection(req, existing)) {
      res.status(403).json({ ok: false, error: 'Apenas Analista/Administrador (ou o autor da sessão) podem aprovar correções.' });
      return;
    }
    const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
    const correction = await correctionMemory.review(req.params.id, 'approved', metricActor(req), note);
    res.json({ ok: true, correction });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao aprovar correção.' });
  }
});

api.post('/corrections/:id/reject', async (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const existing = await correctionMemory.get(req.params.id);
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Correção não encontrada.' });
      return;
    }
    if (!canReviewCorrection(req, existing)) {
      res.status(403).json({ ok: false, error: 'Apenas Analista/Administrador (ou o autor da sessão) podem rejeitar correções.' });
      return;
    }
    const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
    const correction = await correctionMemory.review(req.params.id, 'rejected', metricActor(req), note);
    res.json({ ok: true, correction });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao rejeitar correção.' });
  }
});

interface StoredMessageFeedback {
  messageId: string;
  chatSessionId: string;
  rating: 'correct' | 'incorrect';
  note?: string;
  correctionId?: string;
  createdAt: string;
  createdBy: string;
  [key: string]: unknown;
}

api.get('/chat/feedback', (req: SessionRequest, res) => {
  try {
    const feedback = sessionMetadataCache.get<Record<string, StoredMessageFeedback>>(
      req.sessionId!,
      'feedback',
      {}
    );
    res.json({ ok: true, feedback });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao ler feedback.' });
  }
});

api.post('/chat/feedback', async (req: SessionRequest, res) => {
  const sessionId = req.sessionId!;
  const chatSessionId = typeof req.body?.chatSessionId === 'string' ? req.body.chatSessionId.trim() : '';
  const messageId = typeof req.body?.messageId === 'string' ? req.body.messageId.trim() : '';
  const rating = req.body?.rating === 'correct' ? 'correct' : req.body?.rating === 'incorrect' ? 'incorrect' : '';
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : '';
  const correctedSql = typeof req.body?.correctedSql === 'string' ? req.body.correctedSql.trim() : '';
  const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';

  if (!SAFE_ID_RE.test(chatSessionId) || !SAFE_ID_RE.test(messageId) || !rating) {
    res.status(400).json({ ok: false, error: 'Informe conversa, mensagem e avaliação (correta/incorreta).' });
    return;
  }

  try {
    const chat = readSessionChats(sessionId).find((s) => s.id === chatSessionId);
    if (!chat) {
      res.status(404).json({ ok: false, error: 'Conversa não encontrada nesta sessão.' });
      return;
    }
    const messageIndex = chat.messages.findIndex((m) => m.id === messageId && m.role === 'assistant');
    if (messageIndex === -1) {
      res.status(404).json({ ok: false, error: 'Resposta do agente não encontrada nesta conversa.' });
      return;
    }
    const userQuestion =
      [...chat.messages.slice(0, messageIndex)].reverse().find((m) => m.role === 'user')?.content || chat.title;

    let correction: SqlCorrectionExample | null = null;
    if (rating === 'incorrect' && correctedSql) {
      const { snapshot } = await validateMetricFormula(sessionId, datasetId, correctedSql);
      correction = await correctionMemory.submit(
        {
          question: userQuestion,
          correctedSql,
          schemaColumns: snapshot.columns,
          datasetName: snapshot.datasetName,
          notes: note,
          sourceChatId: chatSessionId,
          sourceMessageId: messageId,
        },
        metricActor(req),
        {
          datasetName: snapshot.datasetName,
          columns: snapshot.columns,
          rowCount: snapshot.rowCount,
          executedAt: snapshot.executedAt,
        }
      );
    }

    const feedbackMap = sessionMetadataCache.get<Record<string, StoredMessageFeedback>>(
      sessionId,
      'feedback',
      {}
    );
    const entry: StoredMessageFeedback = {
      messageId,
      chatSessionId,
      rating,
      note: note || undefined,
      correctionId: correction?.id,
      createdAt: new Date().toISOString(),
      createdBy: metricActor(req),
    };
    feedbackMap[messageId] = entry;
    const trimmed = Object.fromEntries(
      Object.entries(feedbackMap)
        .sort((a, b) => b[1].createdAt.localeCompare(a[1].createdAt))
        .slice(0, 200)
    );
    sessionMetadataCache.set(sessionId, 'feedback', trimmed);
    res.json({ ok: true, feedback: entry, correction });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao registrar feedback da resposta.',
    });
  }
});

/* ---------- Laboratório Python (Sandbox isolado Pandas + NumPy + SciPy) ---------- */
interface StoredPythonRun {
  id: string;
  title: string;
  datasetId?: string;
  datasetName?: string;
  code: string;
  aiGenerated?: boolean;
  aiExplanation?: string;
  status: 'completed' | 'error' | 'blocked';
  stdout: string;
  error?: string;
  securityViolations?: string[];
  tables: unknown[];
  charts: unknown[];
  metrics: unknown[];
  executionMs: number;
  executedAt: string;
  limits?: Record<string, unknown>;
  versions?: Record<string, string>;
}

function readPythonHistory(sessionId: string): StoredPythonRun[] {
  return sessionMetadataCache.get<StoredPythonRun[]>(sessionId, 'python_history', []);
}

function writePythonHistory(sessionId: string, list: StoredPythonRun[]): void {
  sessionMetadataCache.set(sessionId, 'python_history', list.slice(0, 40));
}

function runPythonSandboxSubprocess(payload: Record<string, unknown>, timeoutMs = 15_000): Promise<PythonResponse> {
  return new Promise((resolve, reject) => {
    const csvPath = typeof payload.currentCsv === 'string' ? payload.currentCsv : undefined;
    const isolated =
      SANDBOX_ISOLATION === 'bubblewrap'
        ? buildSandboxCommand({
            scriptPath: PYTHON_SANDBOX_SCRIPT,
            csvPath,
            pythonExecutable: PYTHON_RUNTIME.executable,
            pythonPrefix: PYTHON_RUNTIME.prefix,
          })
        : { command: 'python3', args: [PYTHON_SANDBOX_SCRIPT] };
    const sandboxPayload =
      SANDBOX_ISOLATION === 'bubblewrap' && csvPath
        ? { ...payload, currentCsv: SANDBOX_CSV_DEST }
        : payload;
    const child = execFile(
      isolated.command,
      isolated.args,
      {
        timeout: timeoutMs,
        maxBuffer: 15 * 1024 * 1024,
        // Ambiente mínimo sem segredos (sem GEMINI_API_KEY, SESSION_SECRET, etc.)
        env: getSanitizedPythonEnv(),
      },
      (err, stdout, stderr) => {
        if (err) {
          if ((err as NodeJS.ErrnoException & { killed?: boolean }).killed) {
            resolve({
              ok: false,
              error: 'Tempo máximo de execução do sandbox excedido.',
              blocked: false,
              securityViolations: [],
              stdout: '',
              tables: [],
              charts: [],
              metrics: [],
              executionMs: timeoutMs,
            });
            return;
          }
          let msg = 'Falha ao iniciar processo isolado Python.';
          if (stderr) {
            try {
              const p = JSON.parse(stderr.trim());
              if (p?.error) msg = String(p.error);
            } catch {
              msg = stderr.trim().slice(0, 300) || msg;
            }
          }
          reject(new Error(msg));
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as PythonResponse;
          resolve(parsed);
        } catch {
          reject(new Error('Resposta inválida retornada pelo sandbox Python.'));
        }
      }
    );
    child.stdin?.write(JSON.stringify(sandboxPayload));
    child.stdin?.end();
  });
}

api.post('/python/validate', async (req: SessionRequest, res) => {
  try {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    // Folga para inicialização do Python e import de pandas/numpy/scipy em hosts com CPU limitada.
    const out = await runPythonSandboxSubprocess({ action: 'validate', code }, 30_000);
    res.json(out);
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao validar código.' });
  }
});

api.post('/python/execute', async (req: SessionRequest, res) => {
  const sessionId = req.sessionId!;
  const code = typeof req.body?.code === 'string' ? req.body.code : '';
  const title =
    typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 120)
      : 'Execução Python';
  const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
  const aiGenerated = Boolean(req.body?.aiGenerated);
  const aiExplanation =
    typeof req.body?.aiExplanation === 'string' ? req.body.aiExplanation.slice(0, 1200) : undefined;
  const timeoutSec = Math.max(2, Math.min(Number(req.body?.timeoutSec || 8), 12));

  if (!code.trim()) {
    res.status(400).json({ ok: false, error: 'Digite o código Python antes de executar.' });
    return;
  }

  let currentCsv: string | undefined;
  let datasetName: string | undefined;
  try {
    if (datasetId) {
      if (!SAFE_ID_RE.test(datasetId)) {
        res.status(400).json({ ok: false, error: 'Identificador de base inválido.' });
        return;
      }
      const dir = resolveDatasetDir(sessionId, datasetId);
      const meta = readDatasetMeta(dir);
      if (meta && meta.sessionId === sessionId) {
        currentCsv = path.join(dir, 'current.csv');
        datasetName = meta.name;
      }
    }

    const out = await runPythonSandboxSubprocess(
      {
        action: 'execute',
        code,
        currentCsv,
        timeoutSec,
      },
      // O alarme interno do sandbox já limita a execução do código a timeoutSec.
      // Este timeout externo é apenas um backstop e precisa cobrir a inicialização
      // do Python + import de pandas/numpy/scipy + leitura do CSV (lenta em CPU limitada).
      timeoutSec * 1000 + 45_000
    );

    const runRecord: StoredPythonRun = {
      id: `py_${crypto.randomBytes(6).toString('hex')}`,
      title,
      datasetId: datasetId || undefined,
      datasetName,
      code,
      aiGenerated,
      aiExplanation,
      status: out.blocked ? 'blocked' : out.ok ? 'completed' : 'error',
      stdout: String(out.stdout || ''),
      error: out.error ? String(out.error) : undefined,
      securityViolations: Array.isArray(out.securityViolations)
        ? (out.securityViolations as string[])
        : [],
      tables: Array.isArray(out.tables) ? out.tables : [],
      charts: Array.isArray(out.charts) ? out.charts : [],
      metrics: Array.isArray(out.metrics) ? out.metrics : [],
      executionMs: Number(out.executionMs || 0),
      executedAt: new Date().toISOString(),
      limits: (out.limits as Record<string, unknown>) || undefined,
      versions: (out.versions as Record<string, string>) || undefined,
    };

    const hist = readPythonHistory(sessionId);
    writePythonHistory(sessionId, [runRecord, ...hist]);
    res.json({ ok: true, run: runRecord });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao executar sandbox Python.' });
  }
});

api.post('/python/generate', async (req: SessionRequest, res) => {
  const sessionId = req.sessionId!;
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
  const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';

  if (!prompt) {
    res.status(400).json({ ok: false, error: 'Descreva a análise Python desejada.' });
    return;
  }

  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({ ok: false, error: limitCheck.error });
    return;
  }

  chatActiveRequests.add(sessionId);
  try {
    const { datasetMeta } = loadSessionDatasetForAgent(sessionId, datasetId);
    const generated = await generatePythonAnalysisCode({
      prompt,
      datasetMeta: datasetMeta
        ? { name: datasetMeta.name, geminiContext: datasetMeta.geminiContext }
        : null,
    });
    res.json({ ok: true, generated });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});

api.get('/python/history', (req: SessionRequest, res) => {
  try {
    res.json({ ok: true, history: readPythonHistory(req.sessionId!) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao ler histórico Python.' });
  }
});

api.delete('/python/history/:id', (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const list = readPythonHistory(req.sessionId!);
    writePythonHistory(
      req.sessionId!,
      list.filter((r) => r.id !== req.params.id)
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao excluir item.' });
  }
});

/* ---------- Módulo Business Intelligence (Dashboard Inteligente) ---------- */
async function runBiEngine(
  action: 'overview' | 'chart' | 'decompose' | 'insights' | 'scenario',
  payload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const currentCsv = typeof payload.currentCsv === 'string' ? payload.currentCsv : '';
  let cacheKey: string | null = null;
  if (currentCsv) {
    const { currentCsv: _csvPath, ...cachePayload } = payload;
    cacheKey = hashCacheKey(`bi:${action}`, {
      path: currentCsv,
      signature: fileSignature(currentCsv),
      payload: cachePayload,
    });
    const cached = resultCache.get<Record<string, unknown>>(cacheKey);
    if (cached) return cached;
  }

  const parsed = await pythonWorkers.call<{
    ok?: boolean;
    result?: Record<string, unknown>;
    error?: string;
  }>(
    'bi',
    { ...payload, action },
    30_000,
    'O cálculo de BI excedeu o tempo limite. Reduza o volume de dados ou simplifique a consulta.'
  );
  if (!parsed.ok || !parsed.result) {
    throw new Error(parsed.error || 'Erro retornado pelo motor de BI.');
  }
  const ttlMs =
    action === 'insights'
      ? BI_INSIGHTS_CACHE_TTL_MS
      : action === 'scenario'
        ? BI_SCENARIO_CACHE_TTL_MS
        : BI_CACHE_TTL_MS;
  if (cacheKey) resultCache.set(cacheKey, parsed.result, ttlMs);
  return parsed.result;
}

function readBiDashboards(sessionId: string): Record<string, unknown>[] {
  return sessionMetadataCache.get<Record<string, unknown>[]>(sessionId, 'bi_dashboards', []);
}

function writeBiDashboards(sessionId: string, list: Record<string, unknown>[]): void {
  sessionMetadataCache.set(sessionId, 'bi_dashboards', list.slice(0, 30));
}

function resolveCurrentCsvForBi(sessionId: string, datasetId: string): {
  currentCsv: string;
  datasetMeta: { id: string; name: string; geminiContext: Record<string, unknown> };
} {
  if (!datasetId || !SAFE_ID_RE.test(datasetId)) {
    throw new Error('Selecione uma base de dados importada válida.');
  }
  const dir = resolveDatasetDir(sessionId, datasetId);
  const currentCsv = path.join(dir, 'current.csv');
  const meta = readDatasetMeta(dir);
  if (!meta || meta.sessionId !== sessionId || !fs.existsSync(currentCsv)) {
    throw new Error('Base de dados não encontrada nesta sessão.');
  }
  const profile = meta.profile as { geminiContext?: Record<string, unknown> } | undefined;
  return {
    currentCsv,
    datasetMeta: {
      id: meta.id,
      name: meta.name,
      geminiContext: profile?.geminiContext || {},
    },
  };
}

api.post('/bi/overview', async (req: SessionRequest, res) => {
  try {
    const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
    const { currentCsv, datasetMeta } = resolveCurrentCsvForBi(req.sessionId!, datasetId);
    const config = req.body?.config && typeof req.body.config === 'object' ? req.body.config : {};
    const filters = req.body?.filters && typeof req.body.filters === 'object' ? req.body.filters : {};
    const overview = await runBiEngine('overview', { currentCsv, config, filters });
    res.json({ ok: true, datasetName: datasetMeta.name, datasetId: datasetMeta.id, overview });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao gerar indicadores do dashboard.',
    });
  }
});

api.post('/bi/chart', async (req: SessionRequest, res) => {
  try {
    const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
    const { currentCsv } = resolveCurrentCsvForBi(req.sessionId!, datasetId);
    const spec = req.body?.spec && typeof req.body.spec === 'object' ? req.body.spec : {};
    const filters = req.body?.filters && typeof req.body.filters === 'object' ? req.body.filters : {};
    const chart = await runBiEngine('chart', { currentCsv, spec, filters });
    res.json({ ok: true, chart });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao gerar gráfico personalizado.',
    });
  }
});

api.post('/bi/decompose', async (req: SessionRequest, res) => {
  try {
    const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
    const { currentCsv, datasetMeta } = resolveCurrentCsvForBi(req.sessionId!, datasetId);
    const config = req.body?.config && typeof req.body.config === 'object' ? req.body.config : {};
    const filters = req.body?.filters && typeof req.body.filters === 'object' ? req.body.filters : {};
    const targetPeriod = typeof req.body?.targetPeriod === 'string' ? req.body.targetPeriod.trim() : '';
    const comparisonPeriod =
      typeof req.body?.comparisonPeriod === 'string' ? req.body.comparisonPeriod.trim() : '';
    if (!targetPeriod || !comparisonPeriod) {
      res.status(400).json({ ok: false, error: 'Informe os períodos alvo e de comparação.' });
      return;
    }
    const decomposition = await runBiEngine('decompose', {
      currentCsv,
      config,
      filters,
      targetPeriod,
      comparisonPeriod,
    });
    res.json({ ok: true, datasetName: datasetMeta.name, datasetId: datasetMeta.id, decomposition });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao decompor a variação entre períodos.',
    });
  }
});

const INSIGHTS_CACHE_TTL_MS = 30 * 60 * 1000;
const INSIGHTS_CACHE_MAX_ENTRIES = 8;

interface InsightsCacheEntry {
  key: string;
  datasetId: string;
  generatedAt: number;
  result: Record<string, unknown>;
}

api.post('/bi/insights', async (req: SessionRequest, res) => {
  try {
    const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
    const { currentCsv, datasetMeta } = resolveCurrentCsvForBi(req.sessionId!, datasetId);
    const config = req.body?.config && typeof req.body.config === 'object' ? req.body.config : {};
    const filters = req.body?.filters && typeof req.body.filters === 'object' ? req.body.filters : {};

    const cacheKey = crypto
      .createHash('sha256')
      .update(fileSignature(currentCsv))
      .update(JSON.stringify({ config, filters }))
      .digest('hex');

    const cache = sessionMetadataCache.get<Record<string, InsightsCacheEntry>>(
      req.sessionId!,
      'insights',
      {}
    );
    const hit = cache[cacheKey];
    if (hit && Date.now() - hit.generatedAt < INSIGHTS_CACHE_TTL_MS) {
      res.json({
        ok: true,
        datasetName: datasetMeta.name,
        datasetId: datasetMeta.id,
        cached: true,
        generatedAt: new Date(hit.generatedAt).toISOString(),
        insights: hit.result,
      });
      return;
    }

    const result = await runBiEngine('insights', { currentCsv, config, filters });
    const entries = Object.entries(cache)
      .filter(([key]) => key !== cacheKey)
      .sort((a, b) => b[1].generatedAt - a[1].generatedAt)
      .slice(0, INSIGHTS_CACHE_MAX_ENTRIES - 1);
    const nextCache: Record<string, InsightsCacheEntry> = Object.fromEntries(entries);
    nextCache[cacheKey] = {
      key: cacheKey,
      datasetId: datasetMeta.id,
      generatedAt: Date.now(),
      result,
    };
    sessionMetadataCache.set(req.sessionId!, 'insights', nextCache);

    res.json({
      ok: true,
      datasetName: datasetMeta.name,
      datasetId: datasetMeta.id,
      cached: false,
      generatedAt: new Date(nextCache[cacheKey].generatedAt).toISOString(),
      insights: result,
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao gerar insights da base.',
    });
  }
});

api.post('/bi/scenario', async (req: SessionRequest, res) => {
  try {
    const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
    const { currentCsv, datasetMeta } = resolveCurrentCsvForBi(req.sessionId!, datasetId);
    const config = req.body?.config && typeof req.body.config === 'object' ? req.body.config : {};
    const filters = req.body?.filters && typeof req.body.filters === 'object' ? req.body.filters : {};
    const scenarios = Array.isArray(req.body?.scenarios) ? req.body.scenarios.slice(0, 5) : [];
    if (scenarios.length === 0) {
      res.status(400).json({ ok: false, error: 'Informe ao menos um cenário para simular.' });
      return;
    }
    const scenario = await runBiEngine('scenario', { currentCsv, config, filters, scenarios });
    res.json({ ok: true, datasetName: datasetMeta.name, datasetId: datasetMeta.id, scenario });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao simular cenários sobre a base.',
    });
  }
});

api.post('/bi/ai-chart', async (req: SessionRequest, res) => {
  const sessionId = req.sessionId!;
  const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  const filters = req.body?.filters && typeof req.body.filters === 'object' ? req.body.filters : {};

  if (!question) {
    res.status(400).json({ ok: false, error: 'Descreva a visualização ou pergunta desejada.' });
    return;
  }

  const limitCheck = checkChatRateLimit(sessionId);
  if (!limitCheck.ok) {
    res.status(429).json({ ok: false, error: limitCheck.error });
    return;
  }

  chatActiveRequests.add(sessionId);
  try {
    const { currentCsv, datasetMeta } = resolveCurrentCsvForBi(sessionId, datasetId);
    const overview = (await runBiEngine('overview', { currentCsv, filters: {}, config: {} })) as {
      schema: {
        allColumns: string[];
        numericColumns: string[];
        dateColumns: string[];
        categoricalColumns: string[];
      };
    };

    const recommendation = await recommendChartWithAi({
      question,
      datasetName: datasetMeta.name,
      schema: overview.schema,
      geminiContext: datasetMeta.geminiContext,
    });

    const chart = await runBiEngine('chart', {
      currentCsv,
      spec: recommendation,
      filters,
    });

    res.json({ ok: true, recommendation, chart });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    chatActiveRequests.delete(sessionId);
  }
});

api.get('/bi/dashboards', (req: SessionRequest, res) => {
  try {
    res.json({ ok: true, dashboards: readBiDashboards(req.sessionId!) });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao carregar dashboards salvos.',
    });
  }
});

api.post('/bi/dashboards', (req: SessionRequest, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 120) : '';
    const datasetId = typeof body?.datasetId === 'string' ? body.datasetId.trim() : '';
    if (!title) {
      res.status(400).json({ ok: false, error: 'Informe um título para o dashboard personalizado.' });
      return;
    }
    const { datasetMeta } = resolveCurrentCsvForBi(req.sessionId!, datasetId);
    const rawWidgets = Array.isArray(body?.widgets) ? body.widgets.slice(0, 12) : [];
    const allowedTypes = new Set(['bar', 'line', 'pie', 'scatter', 'histogram', 'area', 'heatmap', 'comparison']);
    const allowedAggs = new Set(['sum', 'mean', 'median', 'max', 'min', 'count']);

    const widgets = rawWidgets
      .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
      .map((w) => ({
        id: typeof w.id === 'string' && SAFE_ID_RE.test(w.id) ? w.id : `wdg_${crypto.randomBytes(6).toString('hex')}`,
        title: typeof w.title === 'string' ? w.title.trim().slice(0, 120) : 'Gráfico',
        chartType: typeof w.chartType === 'string' && allowedTypes.has(w.chartType) ? w.chartType : 'bar',
        xCol: typeof w.xCol === 'string' ? w.xCol.slice(0, 120) : undefined,
        yCol: typeof w.yCol === 'string' ? w.yCol.slice(0, 120) : undefined,
        seriesCol: typeof w.seriesCol === 'string' ? w.seriesCol.slice(0, 120) : undefined,
        agg: typeof w.agg === 'string' && allowedAggs.has(w.agg) ? w.agg : 'sum',
        limit: Math.max(3, Math.min(Number(w.limit) || 12, 24)),
        aiRationale: typeof w.aiRationale === 'string' ? w.aiRationale.slice(0, 600) : undefined,
        question: typeof w.question === 'string' ? w.question.slice(0, 240) : undefined,
      }));

    const existingId = typeof body?.id === 'string' && SAFE_ID_RE.test(body.id) ? body.id : '';
    const now = new Date().toISOString();
    const record = {
      id: existingId || `bid_${crypto.randomBytes(6).toString('hex')}`,
      title,
      description: typeof body?.description === 'string' ? body.description.trim().slice(0, 300) : '',
      datasetId: datasetMeta.id,
      datasetName: datasetMeta.name,
      widgets,
      updatedAt: now,
    };

    const list = readBiDashboards(req.sessionId!);
    const next = [record, ...list.filter((d) => d.id !== record.id)];
    writeBiDashboards(req.sessionId!, next);
    res.status(201).json({ ok: true, dashboard: record, dashboards: next });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao salvar dashboard personalizado.',
    });
  }
});

api.delete('/bi/dashboards/:id', (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const list = readBiDashboards(req.sessionId!);
    const next = list.filter((d) => d.id !== req.params.id);
    writeBiDashboards(req.sessionId!, next);
    res.json({ ok: true, dashboards: next });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao excluir dashboard.',
    });
  }
});

/* ---------- Módulo Relatórios Executivos (PDF + Excel + IA) ---------- */
function readExecutiveReports(sessionId: string): Record<string, unknown>[] {
  return sessionMetadataCache.get<Record<string, unknown>[]>(sessionId, 'reports', []);
}

function writeExecutiveReports(sessionId: string, list: Record<string, unknown>[]): void {
  sessionMetadataCache.set(sessionId, 'reports', list.slice(0, 40));
}

function formatBrNumber(v: unknown): string {
  if (typeof v !== 'number' || Number.isNaN(v)) return '—';
  if (Math.abs(v - Math.round(v)) < 1e-9) {
    return Math.round(v).toLocaleString('pt-BR');
  }
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function buildReportTablesFromOverview(overview: Record<string, unknown>, profile: Record<string, unknown>): {
  title: string;
  columns: string[];
  rows: (string | number)[][];
}[] {
  const tables: { title: string; columns: string[]; rows: (string | number)[][] }[] = [];
  const charts = (overview.charts || {}) as Record<string, {
    title?: string;
    primaryLabel?: string;
    data?: { label: string; primary: number; [k: string]: unknown }[];
    seriesKeys?: string[];
  } | null>;

  if (charts.categoryBar?.data?.length) {
    const total = charts.categoryBar.data.reduce((s, p) => s + (Number(p.primary) || 0), 0);
    tables.push({
      title: `Desempenho — ${charts.categoryBar.title || 'Por categoria'}`,
      columns: ['Categoria', charts.categoryBar.primaryLabel || 'Valor', 'Participação (%)'],
      rows: charts.categoryBar.data.map((p) => [
        p.label,
        Number(p.primary) || 0,
        total > 0 ? Number(((Number(p.primary) / total) * 100).toFixed(2)) : 0,
      ]),
    });
  }

  if (charts.comparison?.data?.length && charts.comparison.seriesKeys?.length) {
    const keys = charts.comparison.seriesKeys;
    tables.push({
      title: charts.comparison.title || 'Tabela comparativa',
      columns: ['Grupo', ...keys],
      rows: charts.comparison.data.map((row) => [
        String(row.label),
        ...keys.map((k) => Number(row[k] ?? 0)),
      ]),
    });
  }

  if (charts.regionPie?.data?.length) {
    const total = charts.regionPie.data.reduce((s, p) => s + (Number(p.primary) || 0), 0);
    tables.push({
      title: `Participação — ${charts.regionPie.title || 'Por região'}`,
      columns: ['Região', charts.regionPie.primaryLabel || 'Valor', 'Participação (%)'],
      rows: charts.regionPie.data.map((p) => [
        p.label,
        Number(p.primary) || 0,
        total > 0 ? Number(((Number(p.primary) / total) * 100).toFixed(2)) : 0,
      ]),
    });
  }

  const numStats = Array.isArray(profile.numericStats) ? (profile.numericStats as Record<string, unknown>[]) : [];
  if (numStats.length > 0) {
    tables.push({
      title: 'Estatísticas descritivas das colunas numéricas',
      columns: ['Coluna', 'Contagem', 'Média', 'Mediana', 'Desvio padrão', 'Mínimo', 'Máximo'],
      rows: numStats.slice(0, 12).map((s) => [
        String(s.column ?? ''),
        Number(s.count ?? 0),
        Number(s.mean ?? 0),
        Number(s.median ?? 0),
        Number(s.std ?? 0),
        Number(s.min ?? 0),
        Number(s.max ?? 0),
      ]),
    });
  }

  return tables;
}

function buildFactualNarrative(
  datasetInfo: Record<string, unknown>,
  overview: Record<string, unknown>
): Record<string, unknown> {
  const kpis = (overview.kpis || {}) as Record<string, unknown>;
  const trend = (kpis.trend || {}) as Record<string, unknown>;
  const top = (kpis.topPerformer || null) as { dimension?: string; name?: string; value?: number; sharePct?: number } | null;
  const anomalies = (overview.anomalies || {}) as { available?: boolean; iqrCount?: number; zScoreCount?: number; column?: string };
  const rowCount = Number(datasetInfo.rowCount ?? 0);
  const confidenceLevel = rowCount < 30 || !trend.available ? 'limitada' : rowCount < 100 ? 'moderada' : 'alta';

  const findings: string[] = [
    `Base analisada com ${formatBrNumber(rowCount)} registros e ${formatBrNumber(Number(datasetInfo.columnCount ?? 0))} colunas (qualidade estrutural: ${formatBrNumber(Number(datasetInfo.qualityScore ?? 0))}%).`,
  ];
  if (kpis.metricColumn && typeof kpis.metricSum === 'number') {
    findings.push(
      `Soma total de "${String(kpis.metricColumn)}": ${formatBrNumber(kpis.metricSum)} (média ${formatBrNumber(kpis.metricAvg)} e mediana ${formatBrNumber(kpis.metricMedian)}).`
    );
  }
  if (top?.name) {
    findings.push(
      `Maior participação em ${top.dimension || 'categoria'}: "${top.name}" com ${formatBrNumber(top.value)} (${formatBrNumber(top.sharePct)}%).`
    );
  }
  if (trend.available) {
    findings.push(
      `Comportamento temporal classificado como "${String(trend.direction)}" com variação acumulada de ${formatBrNumber(trend.growthPct)}%.`
    );
  }
  if (anomalies.available) {
    findings.push(
      `Foram identificados ${Number(anomalies.iqrCount ?? 0)} registro(s) fora da faixa IQR (${Number(anomalies.zScoreCount ?? 0)} com Z-score > 3) em "${anomalies.column}".`
    );
  }

  return {
    executiveSummary: findings.slice(0, 3).join(' '),
    comparisonsSummary: top?.name
      ? `Entre os grupos analisados, "${top.name}" lidera com ${formatBrNumber(top.value)} (${formatBrNumber(top.sharePct)}% do total exibido).`
      : 'Não há colunas categóricas suficientes para gerar comparações entre grupos.',
    trendsSummary: trend.available
      ? `Ao longo de ${Number(trend.periodsCount ?? 0)} períodos, a série apresenta tendência de ${String(trend.direction)} (${formatBrNumber(trend.growthPct)}% do início ao fim).`
      : 'A base não possui coluna temporal suficiente para calcular tendência estatística.',
    anomaliesSummary: anomalies.available
      ? `${Number(anomalies.iqrCount ?? 0)} ponto(s) fora da faixa esperada (IQR) em "${anomalies.column}" (${Number(anomalies.zScoreCount ?? 0)} com Z-score > 3).`
      : 'Não há valores numéricos suficientes para detecção de anomalias.',
    keyFindings: findings,
    conclusions:
      'Síntese objetiva produzida a partir dos cálculos estatísticos reais da base (sem narrativa gerada por IA). Recomenda-se revisar os valores atípicos e validar eventuais causas de negócio antes de decisões estratégicas.',
    recommendations: [
      'Revisar as anomalias listadas na tabela para diferenciar erros de registro de picos reais de operação.',
      rowCount < 30
        ? 'Ampliar o volume de registros antes de extrapolar conclusões de longo prazo.'
        : 'Acompanhar a evolução dos principais segmentos nos próximos fechamentos.',
    ],
    confidenceLevel,
    dataLimitations:
      rowCount < 30
        ? `Amostra reduzida (${rowCount} registros): os resultados devem ser interpretados como indícios preliminares.`
        : !trend.available
          ? 'Ausência de série temporal suficiente impede avaliar sazonalidade ou tendências de período.'
          : 'Análise restrita às colunas disponíveis na base importada; fatores externos não estão incluídos.',
  };
}

async function runReportExporter(
  format: 'pdf' | 'xlsx',
  reportPayload: Record<string, unknown>,
  outputPath: string
): Promise<{ ok: boolean; sizeBytes: number }> {
  const parsed = await pythonWorkers.call<{
    ok?: boolean;
    sizeBytes?: number;
    error?: string;
  }>(
    'report',
    { ...reportPayload, _workerFormat: format, _workerOutput: outputPath },
    35_000,
    'A geração do relatório excedeu o tempo limite.'
  );
  if (!parsed.ok) {
    throw new Error(parsed.error || `Falha ao exportar relatório em ${format.toUpperCase()}.`);
  }
  return { ok: true, sizeBytes: Number(parsed.sizeBytes || 0) };
}

api.get('/reports', (req: SessionRequest, res) => {
  try {
    res.json({ ok: true, reports: readExecutiveReports(req.sessionId!) });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao listar relatórios.',
    });
  }
});

api.post('/reports/generate', async (req: SessionRequest, res) => {
  const sessionId = req.sessionId!;
  const datasetId = typeof req.body?.datasetId === 'string' ? req.body.datasetId.trim() : '';
  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 140) : '';
  const category = typeof req.body?.category === 'string' ? req.body.category.trim().slice(0, 80) : 'Análise Executiva';
  const author = typeof req.body?.author === 'string' ? req.body.author.trim().slice(0, 80) : 'DATA AI AGENT';
  const extraInstructions = typeof req.body?.extraInstructions === 'string' ? req.body.extraInstructions.trim().slice(0, 400) : '';
  const useAi = req.body?.useAi !== false;

  if (!title) {
    res.status(400).json({ ok: false, error: 'Informe um título para o relatório executivo.' });
    return;
  }

  if (useAi) {
    const limitCheck = checkChatRateLimit(sessionId);
    if (!limitCheck.ok) {
      res.status(429).json({ ok: false, error: limitCheck.error });
      return;
    }
    chatActiveRequests.add(sessionId);
  }

  try {
    const dir = resolveDatasetDir(sessionId, datasetId);
    const meta = readDatasetMeta(dir);
    const currentCsv = path.join(dir, 'current.csv');
    if (!meta || meta.sessionId !== sessionId || !fs.existsSync(currentCsv)) {
      res.status(404).json({ ok: false, error: 'Base de dados não encontrada nesta sessão.' });
      return;
    }

    const profile = (meta.profile || {}) as Record<string, unknown>;
    const overview = await runBiEngine('overview', { currentCsv, config: {}, filters: {} });
    const tables = buildReportTablesFromOverview(overview, profile);

    const datasetInfo = {
      id: meta.id,
      name: meta.name,
      originalFileName: meta.originalFileName,
      sourceType: meta.sourceType,
      sizeLabel: meta.sizeLabel,
      rowCount: Number(profile.rowCount ?? 0),
      columnCount: Number(profile.columnCount ?? 0),
      qualityScore: Number(profile.qualityScore ?? 0),
      duplicateRowCount: Number(profile.duplicateRowCount ?? 0),
      totalNullCount: Number(profile.totalNullCount ?? 0),
    };

    const narrative = useAi
      ? await generateExecutiveNarrative({
          title,
          category,
          datasetName: meta.name,
          datasetInfo,
          overview: {
            kpis: overview.kpis,
            anomalies: overview.anomalies,
            activeConfig: overview.activeConfig,
            topTables: tables.slice(0, 3),
          },
          extraInstructions,
        })
      : buildFactualNarrative(datasetInfo, overview);

    const kpis = (overview.kpis || {}) as Record<string, unknown>;
    const top = (kpis.topPerformer || null) as { name?: string; value?: number; sharePct?: number } | null;
    const trend = (kpis.trend || {}) as Record<string, unknown>;

    const metrics: { label: string; value: string; delta?: string }[] = [
      {
        label: 'Registros analisados',
        value: formatBrNumber(Number(kpis.totalRows ?? datasetInfo.rowCount)),
        delta: `${datasetInfo.columnCount} colunas`,
      },
      {
        label: kpis.isRevenueMetric ? 'Faturamento total' : 'Soma da métrica',
        value: typeof kpis.metricSum === 'number' ? formatBrNumber(kpis.metricSum) : '—',
        delta: kpis.metricColumn ? `média ${formatBrNumber(kpis.metricAvg)}` : 'sem coluna numérica',
      },
      {
        label: 'Qualidade da base',
        value: `${formatBrNumber(datasetInfo.qualityScore)}%`,
        delta: `${datasetInfo.totalNullCount} nulos · ${datasetInfo.duplicateRowCount} dup.`,
      },
      {
        label: 'Tendência',
        value: trend.available ? String(trend.direction) : 'N/D',
        delta:
          trend.available && typeof trend.growthPct === 'number'
            ? `${trend.growthPct >= 0 ? '+' : ''}${formatBrNumber(trend.growthPct)}%`
            : 'sem coluna de data',
      },
      {
        label: 'Desempenho líder',
        value: top?.name || '—',
        delta: top?.sharePct !== undefined ? `${formatBrNumber(top.sharePct)}% do total` : undefined,
      },
      {
        label: 'Anomalias (IQR)',
        value: formatBrNumber(Number(kpis.anomaliesCount ?? 0)),
        delta: `${Number(kpis.zScoreAnomaliesCount ?? 0)} com Z-score > 3`,
      },
    ];

    const now = new Date();
    const analysisDateLabel = now.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    const record: Record<string, unknown> = {
      id: `rep_${crypto.randomBytes(6).toString('hex')}`,
      title,
      category,
      author,
      datasetId: meta.id,
      datasetName: meta.name,
      datasetInfo,
      createdAt: now.toISOString(),
      analysisDateLabel,
      aiGenerated: useAi,
      metrics,
      tables,
      charts: overview.charts,
      anomalies: overview.anomalies,
      ...narrative,
    };

    const list = readExecutiveReports(sessionId);
    const next = [record, ...list];
    writeExecutiveReports(sessionId, next);
    res.status(201).json({ ok: true, report: record, reports: next });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ ok: false, error: formatted.message });
  } finally {
    if (useAi) chatActiveRequests.delete(sessionId);
  }
});

api.get('/reports/:id/export', async (req: SessionRequest, res) => {
  const sessionId = req.sessionId!;
  const reportId = req.params.id;
  const format = String(req.query.format || 'pdf').toLowerCase() === 'xlsx' ? 'xlsx' : 'pdf';

  if (!SAFE_ID_RE.test(reportId)) {
    res.status(400).json({ ok: false, error: 'Identificador de relatório inválido.' });
    return;
  }

  const report = readExecutiveReports(sessionId).find((r) => r.id === reportId);
  if (!report) {
    res.status(404).json({ ok: false, error: 'Relatório não encontrado.' });
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dataai_rep_'));
  const ext = format === 'xlsx' ? 'xlsx' : 'pdf';
  const outPath = path.join(tmpDir, `relatorio.${ext}`);
  const safeFileName = String(report.title || 'relatorio')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'relatorio';

  try {
    await runReportExporter(format, report, outPath);
    const contentType =
      format === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/pdf';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}.${ext}"`);
    res.send(fs.readFileSync(outPath));
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao exportar relatório.',
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

api.delete('/reports/:id', (req: SessionRequest, res) => {
  try {
    if (!SAFE_ID_RE.test(req.params.id)) {
      res.status(400).json({ ok: false, error: 'Identificador inválido.' });
      return;
    }
    const next = readExecutiveReports(req.sessionId!).filter((r) => r.id !== req.params.id);
    writeExecutiveReports(req.sessionId!, next);
    res.json({ ok: true, reports: next });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao excluir relatório.',
    });
  }
});

api.use((_req, res) => {
  res.status(404).json({ ok: false, error: 'Endpoint da API não encontrado.' });
});

api.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const status =
    err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : 500;
  if (status >= 500) {
    console.error('[API Error]', err);
    res.status(status).json({ ok: false, error: 'Erro interno no servidor.' });
    return;
  }
  const message = err instanceof Error ? err.message : 'Requisição inválida.';
  res.status(status).json({ ok: false, error: message });
});

app.use('/api', api);

async function startServer(): Promise<void> {
  try {
    const migrated = await migrateLegacySessionFiles(persistence.metadata, DATA_ROOT);
    if (migrated.records > 0) {
      console.log(`[persistence] ${migrated.records} registro(s) legado(s) migrado(s) para o MetadataStore.`);
    }
  } catch (err) {
    console.warn('[persistence] Falha ao migrar arquivos legados:', err);
  }
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const precompressed = createPrecompressedStatic(distDir);
    precompressed.warm();
    app.use(precompressed.middleware);
    app.use(
      express.static(distDir, {
        setHeaders: staticCacheHeaders(distDir),
      })
    );
    app.get('*', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      if (precompressed.sendIndex(req, res)) return;
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DATA AI AGENT server running on http://0.0.0.0:${PORT}`);
    pythonWorkers.prewarm('db', 1);
    pythonWorkers.prewarm('bi', 1);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
