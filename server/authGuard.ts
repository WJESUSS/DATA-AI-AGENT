import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextFunction, Request, Response } from 'express';

export interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  isAdmin: boolean;
}

export interface AuthenticatedRequest extends Request {
  authUser?: VerifiedAuthUser;
}

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const INITIAL_ADMIN_EMAIL = 'washingtonjesus.santos@ucsal.edu.br';

let certCache: CertCache | null = null;

function resolveFirebaseProjectId(): string {
  const fromEnv = process.env.FIREBASE_PROJECT_ID?.trim();
  if (fromEnv) return fromEnv;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(cfgPath, 'utf-8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return parsed.projectId?.trim() || '';
  } catch {
    return '';
  }
}

export function getAllowedAdminEmails(): Set<string> {
  const envList = process.env.ADMIN_EMAILS?.trim();
  if (envList) {
    return new Set(
      envList
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    );
  }
  return new Set([INITIAL_ADMIN_EMAIL]);
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL, { method: 'GET' });
  if (!res.ok) {
    throw new Error('Não foi possível obter certificados públicos do Firebase Auth.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.max(60, Math.min(Number(maxAgeMatch[1]), 86_400)) : 3600;
  certCache = { certs, expiresAt: now + ttlSec * 1000 };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf-8');
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function isValidAdminApiToken(token: string): boolean {
  const expected = process.env.ADMIN_API_TOKEN?.trim();
  if (!expected || !token) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Valida assinatura RS256 e claims obrigatórios de um ID Token do Firebase Auth.
 * Não exige dependências externas (usa apenas node:crypto + certificados públicos Google).
 */
export async function verifyFirebaseIdToken(
  token: string,
  opts?: { projectId?: string; certsOverride?: Record<string, string> }
): Promise<VerifiedAuthUser | null> {
  const projectId = opts?.projectId ?? resolveFirebaseProjectId();
  if (!projectId) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  }>(payloadB64);

  if (!header || !payload) return null;
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) return null;

  const certs = opts?.certsOverride ?? (await fetchGooglePublicCerts());
  const certPem = certs[header.kid];
  if (!certPem) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureOk = verifier.verify(certPem, Buffer.from(signatureB64, 'base64url'));
  if (!signatureOk) return null;

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;
  const adminEmails = getAllowedAdminEmails();
  const isAdmin = Boolean(email && emailVerified && adminEmails.has(email));

  return {
    uid: payload.sub,
    email,
    emailVerified,
    name: typeof payload.name === 'string' ? payload.name : undefined,
    isAdmin,
  };
}

/**
 * Exige usuário administrador autenticado (via Firebase ID Token verificado ou ADMIN_API_TOKEN).
 * Usado para proteger mutações globais e elevação de privilégios em conexões de banco.
 */
export async function requireAuthenticatedAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      ok: false,
      error: 'Autenticação necessária. Entre com uma conta Google de administrador para realizar esta alteração.',
    });
    return;
  }

  if (isValidAdminApiToken(token)) {
    req.authUser = {
      uid: 'admin-token',
      email: 'admin@server',
      emailVerified: true,
      isAdmin: true,
    };
    next();
    return;
  }

  try {
    const user = await verifyFirebaseIdToken(token);
    if (!user) {
      res.status(401).json({
        ok: false,
        error: 'Sessão de autenticação inválida ou expirada. Faça login novamente com sua conta Google.',
      });
      return;
    }
    if (!user.emailVerified || !user.isAdmin) {
      res.status(403).json({
        ok: false,
        error: 'Acesso restrito a administradores autorizados.',
      });
      return;
    }
    req.authUser = user;
    next();
  } catch {
    res.status(503).json({
      ok: false,
      error: 'Não foi possível validar sua autenticação neste momento. Tente novamente em instantes.',
    });
  }
}
