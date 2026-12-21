import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import { getSanitizedPythonEnv } from '../../server/pythonEnv.ts';
import { createSlidingRateLimiter } from '../../server/rateLimiter.ts';
import { verifyFirebaseIdToken } from '../../server/authGuard.ts';
import { ProviderSettingsStore } from '../../server/ai/config/providerSettingsStore.ts';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const CSRF_HEADERS = {
  'X-Requested-With': 'XMLHttpRequest',
  'Content-Type': 'application/json',
};

function makeFakeCertificateAndKey() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  return {
    publicPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKey,
  };
}

function signTestJwt(
  payload: Record<string, unknown>,
  privateKey: crypto.KeyObject,
  kid = 'test-kid-1'
): string {
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${headerB64}.${payloadB64}`);
  signer.end();
  const sig = signer.sign(privateKey).toString('base64url');
  return `${headerB64}.${payloadB64}.${sig}`;
}

test('pythonEnv: não propaga nenhum segredo do servidor para subprocessos Python', () => {
  const secrets = [
    'GEMINI_API_KEY',
    'ANTHROPIC_API_KEY',
    'DEEPSEEK_API_KEY',
    'OPENAI_API_KEY',
    'SESSION_SECRET',
    'DB_ENCRYPTION_KEY',
    'ADMIN_API_TOKEN',
  ];
  const saved: Record<string, string | undefined> = {};
  for (const key of secrets) {
    saved[key] = process.env[key];
    process.env[key] = `secret-value-${key}`;
  }
  try {
    const clean = getSanitizedPythonEnv();
    for (const key of secrets) {
      assert.equal(key in clean, false, `${key} não deve existir no env Python`);
    }
    assert.equal(clean.PYTHONDONTWRITEBYTECODE, '1');
    assert.equal(clean.PYTHONNOUSERSITE, '1');
  } finally {
    for (const key of secrets) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});

test('rateLimiter: bloqueia após limite com 429/retryAfterSec e limita tamanho em memória', () => {
  const limiter = createSlidingRateLimiter({
    windowMs: 60_000,
    maxRequests: 2,
    message: 'Limite excedido',
    maxKeys: 3,
  });

  const invoke = (sessionId: string) => {
    let statusCode = 200;
    let body: Record<string, unknown> | null = null;
    const headers: Record<string, string> = {};
    let calledNext = false;

    const req = { sessionId, ip: '127.0.0.1' } as unknown as Request;
    const res = {
      setHeader(k: string, v: string) {
        headers[k] = v;
      },
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(data: Record<string, unknown>) {
        body = data;
        return this;
      },
    } as unknown as Response;

    limiter(req, res, () => {
      calledNext = true;
    });

    return { statusCode, body, headers, calledNext };
  };

  assert.equal(invoke('sess_a').calledNext, true);
  assert.equal(invoke('sess_a').calledNext, true);
  const blocked = invoke('sess_a');
  assert.equal(blocked.calledNext, false);
  assert.equal(blocked.statusCode, 429);
  assert.ok(blocked.headers['Retry-After']);
  assert.ok(typeof (blocked.body as { retryAfterSec?: number } | null)?.retryAfterSec === 'number');

  // Encher além de maxKeys não deve lançar erro nem falhar
  for (const id of ['sess_b', 'sess_c', 'sess_d', 'sess_e']) {
    assert.equal(invoke(id).calledNext, true);
  }
});

test('authGuard: valida assinatura RS256, claims, expiração e papel admin', async () => {
  const { publicPem, privateKey } = makeFakeCertificateAndKey();
  const projectId = 'test-project-phase1';
  const now = Math.floor(Date.now() / 1000);
  const certsOverride = { 'test-kid-1': publicPem };

  const adminToken = signTestJwt(
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'uid-admin-1',
      exp: now + 3600,
      iat: now - 10,
      email: 'washingtonjesus.santos@ucsal.edu.br',
      email_verified: true,
    },
    privateKey
  );
  const verifiedAdmin = await verifyFirebaseIdToken(adminToken, { projectId, certsOverride });
  assert.ok(verifiedAdmin);
  assert.equal(verifiedAdmin.isAdmin, true);

  const regularToken = signTestJwt(
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'uid-user-2',
      exp: now + 3600,
      iat: now - 10,
      email: 'outro@exemplo.com',
      email_verified: true,
    },
    privateKey
  );
  const verifiedRegular = await verifyFirebaseIdToken(regularToken, { projectId, certsOverride });
  assert.ok(verifiedRegular);
  assert.equal(verifiedRegular.isAdmin, false);

  // Token expirado
  const expiredToken = signTestJwt(
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'uid-admin-1',
      exp: now - 60,
      iat: now - 3600,
      email: 'washingtonjesus.santos@ucsal.edu.br',
      email_verified: true,
    },
    privateKey
  );
  assert.equal(await verifyFirebaseIdToken(expiredToken, { projectId, certsOverride }), null);

  // Audiência incorreta
  const wrongAud = signTestJwt(
    {
      aud: 'outro-projeto',
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'uid-admin-1',
      exp: now + 3600,
      iat: now - 10,
      email: 'washingtonjesus.santos@ucsal.edu.br',
      email_verified: true,
    },
    privateKey
  );
  assert.equal(await verifyFirebaseIdToken(wrongAud, { projectId, certsOverride }), null);

  // Adulteração de assinatura
  const parts = adminToken.split('.');
  const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}AA`;
  assert.equal(await verifyFirebaseIdToken(tampered, { projectId, certsOverride }), null);
});

test('providerSettingsStore: padrão de sharingPolicy é "ask" (privacidade por padrão)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-ai-privacy-default-'));
  try {
    const store = new ProviderSettingsStore(path.join(tmpDir, 'providers.json'));
    assert.equal(store.get().sharingPolicy, 'ask');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('rotas HTTP: mutações globais e elevação de privilégio DB exigem autenticação admin e headers seguros estão ativos', async () => {
  const health = await fetch(`${BASE_URL}/api/health`);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(health.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.ok(health.headers.get('permissions-policy'));
  assert.equal(health.headers.get('x-frame-options'), null);

  const patchProvider = await fetch(`${BASE_URL}/api/ai/providers/gemini`, {
    method: 'PATCH',
    headers: CSRF_HEADERS,
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(patchProvider.status, 401);

  const fakeBearer = await fetch(`${BASE_URL}/api/ai/config`, {
    method: 'PUT',
    headers: { ...CSRF_HEADERS, Authorization: 'Bearer token.invalido.aqui' },
    body: JSON.stringify({ sharingPolicy: 'allowed' }),
  });
  assert.equal(fakeBearer.status, 401);

  const disableReadOnly = await fetch(`${BASE_URL}/api/db/connections`, {
    method: 'POST',
    headers: CSRF_HEADERS,
    body: JSON.stringify({
      name: 'Tentativa Escrita',
      uri: 'postgresql://user:pass@localhost:5432/db',
      permissions: { allowOnlySelect: false },
    }),
  });
  assert.equal(disableReadOnly.status, 401);

  const elevateRole = await fetch(`${BASE_URL}/api/db/connections`, {
    method: 'POST',
    headers: CSRF_HEADERS,
    body: JSON.stringify({
      name: 'Tentativa Admin',
      uri: 'postgresql://user:pass@localhost:5432/db',
      permissions: { role: 'admin' },
    }),
  });
  assert.equal(elevateRole.status, 401);
});
