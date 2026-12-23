import { NextFunction, Request, Response, Router } from 'express';
import { AIService } from '../service/aiService.ts';
import { createProviderRouter, sendAiError, wrap } from './providerRoutes.ts';
import {
  AI_TASK_CATEGORIES,
  AIProviderId,
  isAIAgentRole,
  isAIProviderId,
} from '../schemas/providerConfig.ts';
import { AIRequest } from '../schemas/aiRequest.ts';
import { requireAuthenticatedAdmin } from '../../authGuard.ts';
import { createSlidingRateLimiter } from '../../rateLimiter.ts';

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

function badRequest(res: Response, error: string): void {
  res.status(400).json({ ok: false, error });
}

function hasOnlyValidProviders(list: unknown): list is AIProviderId[] {
  return Array.isArray(list) && list.every((item) => isAIProviderId(item));
}

function requirePrompt(
  res: Response,
  prompt: unknown,
  errorMessage = 'Informe um prompt.'
): string | null {
  if (typeof prompt !== 'string' || !prompt.trim()) {
    badRequest(res, errorMessage);
    return null;
  }
  return prompt;
}

export function createAiRouter(service: AIService): Router {
  const router = Router();
  const limiter = createSlidingRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    message: 'Limite de 30 chamadas de IA por minuto atingido. Aguarde e tente novamente.',
  });

  router.use('/providers', createProviderRouter(service));

  router.get(
    '/config',
    wrap((_req, res) => {
      res.json({ ok: true, config: service.getConfig() });
    })
  );

  router.put(
    '/config',
    requireAuthenticatedAdmin,
    wrap((req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const unknown = Object.keys(body).filter((key) => !ALLOWED_CONFIG_KEYS.has(key));
      if (unknown.length > 0) {
        return badRequest(res, `Campos não permitidos: ${unknown.join(', ')}.`);
      }
      if (body.mode && !['manual', 'auto', 'compare'].includes(String(body.mode))) {
        return badRequest(res, 'Modo de IA inválido.');
      }
      if (body.defaultProvider && !isAIProviderId(body.defaultProvider)) {
        return badRequest(res, 'Provedor padrão inválido.');
      }
      if (body.sharingPolicy && !['allowed', 'ask', 'blocked'].includes(String(body.sharingPolicy))) {
        return badRequest(res, 'Política de privacidade inválida.');
      }
      if (body.agentAssignments) {
        if (typeof body.agentAssignments !== 'object') {
          return badRequest(res, 'agentAssignments inválido.');
        }
        for (const [role, value] of Object.entries(body.agentAssignments as object)) {
          if (!isAIAgentRole(role) || !(value === 'auto' || isAIProviderId(value))) {
            return badRequest(res, `Atribuição inválida para o agente ${role}.`);
          }
        }
      }
      if (body.routingRules) {
        if (typeof body.routingRules !== 'object') {
          return badRequest(res, 'routingRules inválido.');
        }
        for (const [category, list] of Object.entries(body.routingRules as object)) {
          if (!(AI_TASK_CATEGORIES as readonly string[]).includes(category)) {
            return badRequest(res, `Categoria desconhecida: ${category}.`);
          }
          if (!hasOnlyValidProviders(list)) {
            return badRequest(res, `Regra inválida para ${category}.`);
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
      if (!requirePrompt(res, body.prompt)) return;
      if (body.provider && !isAIProviderId(body.provider)) {
        return badRequest(res, 'Provedor inválido.');
      }
      if (body.providers && !hasOnlyValidProviders(body.providers)) {
        return badRequest(res, 'Lista de provedores inválida.');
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
      if (!hasOnlyValidProviders(providers)) {
        return badRequest(res, 'Lista de provedores inválida.');
      }
      const prompt = requirePrompt(res, body.prompt, 'Informe uma pergunta para comparar.');
      if (!prompt) return;
      const comparison = await service.compare({
        prompt,
        providers,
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
      if (!requirePrompt(res, body.prompt)) return;
      const routing = service.getRoutingPreview(body);
      res.json({ ok: true, routing });
    })
  );

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    sendAiError(res, err);
  });

  return router;
}
