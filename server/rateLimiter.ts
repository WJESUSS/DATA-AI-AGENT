import { NextFunction, Request, Response } from 'express';

type SessionAwareRequest = Request & { sessionId?: string };

export interface SlidingRateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  message: string;
  maxKeys?: number;
}

/**
 * Rate limiter de janela deslizante com limite de memória (evicção FIFO + limpeza periódica).
 * Compartilhado entre server.ts e as rotas modulares de IA para evitar duplicação.
 */
export function createSlidingRateLimiter(opts: SlidingRateLimiterOptions) {
  const buckets = new Map<string, number[]>();
  const maxKeys = opts.maxKeys ?? 5000;
  let lastSweepAt = Date.now();

  const sweep = (now: number) => {
    for (const [key, timestamps] of buckets) {
      const alive = timestamps.filter((ts) => ts > now - opts.windowMs);
      if (alive.length === 0) {
        buckets.delete(key);
      } else if (alive.length !== timestamps.length) {
        buckets.set(key, alive);
      }
    }
    lastSweepAt = now;
  };

  return (req: SessionAwareRequest, res: Response, next: NextFunction): void => {
    const key = `${req.sessionId || 'anon'}:${req.ip || 'unknown'}`;
    const now = Date.now();
    if (now - lastSweepAt >= opts.windowMs) {
      sweep(now);
    }

    const recent = (buckets.get(key) ?? []).filter((ts) => ts > now - opts.windowMs);
    if (recent.length >= opts.maxRequests) {
      const oldest = recent[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + opts.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ ok: false, error: opts.message, retryAfterSec });
      return;
    }

    recent.push(now);
    // Reinsere para manter ordem de uso recente
    buckets.delete(key);
    buckets.set(key, recent);

    while (buckets.size > maxKeys) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
    next();
  };
}
