import { NextFunction, Request, Response, Router } from 'express';
import { AIService } from '../service/aiService.ts';
import { AIProviderId, isAIProviderId } from '../schemas/providerConfig.ts';
import { AIProviderError } from '../shared/errors.ts';
import { requireAuthenticatedAdmin } from '../../authGuard.ts';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void> | void;

export function wrap(handler: Handler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export function sendAiError(res: Response, err: unknown): void {
  const status = err instanceof AIProviderError ? err.statusCode : 500;
  if (status >= 500) {
    console.error('[AI API Error]', err);
    res.status(status).json({
      ok: false,
      error:
        err instanceof AIProviderError && status !== 500
          ? err.message
          : 'Erro interno na camada de IA. Tente novamente em instantes.',
    });
    return;
  }
  res.status(status).json({
    ok: false,
    error: err instanceof Error ? err.message : 'Erro na requisição de IA.',
  });
}

const ALLOWED_PROVIDER_KEYS = new Set([
  'enabled',
  'model',
  'priority',
  'maxRequestsPerDay',
  'monthlyBudgetUsd',
  'inputCostPerMillion',
  'outputCostPerMillion',
]);

export function createProviderRouter(service: AIService): Router {
  const router = Router();

  router.get(
    '/',
    wrap((_req, res) => {
      res.json({ ok: true, providers: service.listProviders() });
    })
  );

  router.patch(
    '/:id',
    requireAuthenticatedAdmin,
    wrap((req, res) => {
      const id = req.params.id as AIProviderId;
      if (!isAIProviderId(id)) {
        res.status(400).json({ ok: false, error: 'Provedor de IA inválido.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const forbidden = Object.keys(body).filter(
        (key) => /api.?key|secret|token|password/i.test(key) || !ALLOWED_PROVIDER_KEYS.has(key)
      );
      if (forbidden.length > 0) {
        res.status(400).json({
          ok: false,
          error:
            'Chaves de API e segredos nunca são aceitos pela interface. Configure-os em variáveis de ambiente no servidor.',
        });
        return;
      }
      if ('enabled' in body && typeof body.enabled !== 'boolean') {
        res.status(400).json({ ok: false, error: 'O campo "enabled" deve ser booleano.' });
        return;
      }
      if ('model' in body && (typeof body.model !== 'string' || !body.model.trim())) {
        res.status(400).json({ ok: false, error: 'O campo "model" deve ser um texto não vazio.' });
        return;
      }
      for (const key of [
        'priority',
        'maxRequestsPerDay',
        'monthlyBudgetUsd',
        'inputCostPerMillion',
        'outputCostPerMillion',
      ]) {
        if (key in body && (!Number.isFinite(Number(body[key])) || Number(body[key]) < 0)) {
          res.status(400).json({ ok: false, error: `O campo "${key}" deve ser um número ≥ 0.` });
          return;
        }
      }
      service.updateProvider(id, body);
      const provider = service.listProviders().find((item) => item.id === id);
      res.json({ ok: true, provider });
    })
  );

  router.post(
    '/:id/test',
    wrap(async (req, res) => {
      const id = req.params.id as AIProviderId;
      if (!isAIProviderId(id)) {
        res.status(400).json({ ok: false, error: 'Provedor de IA inválido.' });
        return;
      }
      const connection = await service.testProvider(id);
      res.json({ ok: connection.status === 'connected', connection });
    })
  );

  return router;
}
