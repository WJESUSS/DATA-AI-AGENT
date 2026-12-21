import { NextFunction, Request, Response, Router } from 'express';
import { AIService } from '../service/aiService.ts';
import { createProviderRouter, sendAiError } from './providerRoutes.ts';
import {
  AI_TASK_CATEGORIES,
  AIProviderId,
  isAIAgentRole,
  isAIProviderId,
} from '../schemas/providerConfig.ts';
import { AIRequest } from '../schemas/aiRequest.ts';

type SessionRequest = Request & { sessionId?: string };

function wrap(handler: (req: Request, res: Response, next: NextFunction) => Promise<void> | void) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function createRateLimiter(limit: number, windowMs: number) {
  const buckets = new Map<string, number[]>();
  return (req: SessionRequest, res: Response, next: NextFunction): void => {
    const key = req.sessionId || req.ip || 'anon';
    const now = Date.now();
    const recent = (buckets.get(key) ?? []).filter((ts) => ts > now - windowMs);
    if (recent.length >= limit) {
      res.status(429).json({
        ok: false,
        error: `Limite de ${limit} chamadas de IA por minuto atingido. Aguarde e tente novamente.`,
      });
      return;
    }
    recent.push(now);
    buckets.set(key, recent);
    next();
  };
}

const ALLOWED_CONFIG_KEYS = new Set([
  'mode',
  'defaultProvider',
  'agentAssignments',
  'routingRules',
  'allowFallback',
  'sharingPolicy',
  'requestTimeoutMs',
  'comparisonWeights',
]);

export function createAiRouter(service: AIService): Router {
  const router = Router();
  const limiter = createRateLimiter(30, 60_000);

  router.use('/providers', createProviderRouter(service));

  router.get(
    '/config',
    wrap((_req, res) => {
      res.json({ ok: true, config: service.getConfig() });
    })
  );

  router.put(
    '/config',
    wrap((req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const unknown = Object.keys(body).filter((key) => !ALLOWED_CONFIG_KEYS.has(key));
      if (unknown.length > 0) {
        res.status(400).json({ ok: false, error: `Campos não permitidos: ${unknown.join(', ')}.` });
        return;
      }
      if (body.mode && !['manual', 'auto', 'compare'].includes(String(body.mode))) {
        res.status(400).json({ ok: false, error: 'Modo de IA inválido.' });
        return;
      }
      if (body.defaultProvider && !isAIProviderId(body.defaultProvider)) {
        res.status(400).json({ ok: false, error: 'Provedor padrão inválido.' });
        return;
      }
      if (body.sharingPolicy && !['allowed', 'ask', 'blocked'].includes(String(body.sharingPolicy))) {
        res.status(400).json({ ok: false, error: 'Política de privacidade inválida.' });
        return;
      }
      if (body.agentAssignments) {
        if (typeof body.agentAssignments !== 'object') {
          res.status(400).json({ ok: false, error: 'agentAssignments inválido.' });
          return;
        }
        for (const [role, value] of Object.entries(body.agentAssignments as object)) {
          if (!isAIAgentRole(role) || !(value === 'auto' || isAIProviderId(value))) {
            res.status(400).json({ ok: false, error: `Atribuição inválida para o agente ${role}.` });
            return;
          }
        }
      }
      if (body.routingRules) {
        if (typeof body.routingRules !== 'object') {
          res.status(400).json({ ok: false, error: 'routingRules inválido.' });
          return;
        }
        for (const [category, list] of Object.entries(body.routingRules as object)) {
          if (!(AI_TASK_CATEGORIES as readonly string[]).includes(category)) {
            res.status(400).json({ ok: false, error: `Categoria desconhecida: ${category}.` });
            return;
          }
          if (!Array.isArray(list) || list.some((item) => !isAIProviderId(item))) {
            res.status(400).json({ ok: false, error: `Regra inválida para ${category}.` });
            return;
          }
        }
      }
      const config = service.updateConfig(body);
      res.json({ ok: true, config });
    })
  );

  router.get(
    '/capabilities',
    wrap((_req, res) => {
      res.json({ ok: true, capabilities: service.getCapabilities() });
    })
  );

  router.get(
    '/usage',
    wrap((_req, res) => {
      res.json({ ok: true, usage: service.getUsage() });
    })
  );

  router.get(
    '/status',
    wrap((_req, res) => {
      const config = service.getConfig();
      const providers = service.listProviders();
      res.json({
        ok: true,
        mode: config.mode,
        defaultProvider: config.defaultProvider,
        sharingPolicy: config.sharingPolicy,
        allowFallback: config.allowFallback,
        configuredProviders: providers.filter((p) => p.configured).map((p) => p.id),
        agentAssignments: config.agentAssignments,
      });
    })
  );

  router.post(
    '/execute',
    limiter,
    wrap(async (req, res) => {
      const body = (req.body ?? {}) as AIRequest;
      if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
        res.status(400).json({ ok: false, error: 'Informe um prompt.' });
        return;
      }
      if (body.provider && !isAIProviderId(body.provider)) {
        res.status(400).json({ ok: false, error: 'Provedor inválido.' });
        return;
      }
      if (body.providers && (!Array.isArray(body.providers) || body.providers.some((p) => !isAIProviderId(p)))) {
        res.status(400).json({ ok: false, error: 'Lista de provedores inválida.' });
        return;
      }
      const result = await service.execute(body);
      res.json({ ok: true, result });
    })
  );

  router.post(
    '/compare',
    limiter,
    wrap(async (req, res) => {
      const body = req.body ?? {};
      const providers = Array.isArray(body.providers) ? body.providers : [];
      if (providers.some((p: unknown) => !isAIProviderId(p))) {
        res.status(400).json({ ok: false, error: 'Lista de provedores inválida.' });
        return;
      }
      if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
        res.status(400).json({ ok: false, error: 'Informe uma pergunta para comparar.' });
        return;
      }
      const comparison = await service.compare({
        prompt: body.prompt,
        providers: providers as AIProviderId[],
        systemInstruction:
          typeof body.systemInstruction === 'string' ? body.systemInstruction : undefined,
        allowExternalSharing: body.allowExternalSharing === true,
      });
      res.json({ ok: true, comparison });
    })
  );

  router.post(
    '/routing-preview',
    wrap((req, res) => {
      const body = (req.body ?? {}) as AIRequest;
      if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
        res.status(400).json({ ok: false, error: 'Informe um prompt.' });
        return;
      }
      const routing = service.getRoutingPreview(body);
      res.json({ ok: true, routing });
    })
  );

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    sendAiError(res, err);
  });

  return router;
}
