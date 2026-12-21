import fs from 'node:fs';
import path from 'node:path';
import { AIProviderResponse } from '../schemas/aiResponse.ts';
import {
  AI_PROVIDER_IDS,
  AIProviderConfig,
  AIProviderId,
  AIProviderUsageStats,
} from '../schemas/providerConfig.ts';

interface ProviderUsageState {
  calls: number;
  successes: number;
  failures: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedCostUsd: number;
  totalLatencyMs: number;
  lastLatencyMs: number | null;
  lastError: string | null;
  lastUsedAt: string | null;
  requestsToday: number;
  costTodayUsd: number;
  monthlyCostUsd: number;
}

interface PersistedUsage {
  dateKey: string;
  monthKey: string;
  providers: Record<string, ProviderUsageState>;
}

function emptyProviderState(): ProviderUsageState {
  return {
    calls: 0,
    successes: 0,
    failures: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    estimatedCostUsd: 0,
    totalLatencyMs: 0,
    lastLatencyMs: null,
    lastError: null,
    lastUsedAt: null,
    requestsToday: 0,
    costTodayUsd: 0,
    monthlyCostUsd: 0,
  };
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function monthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

export function defaultUsageFilePath(): string {
  return path.resolve(process.cwd(), 'data', 'ai', 'usage.json');
}

export class UsageTracker {
  private state: PersistedUsage;

  constructor(private readonly filePath: string = defaultUsageFilePath()) {
    this.state = this.load();
    this.rolloverWindows();
  }

  private load(): PersistedUsage {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as PersistedUsage;
        if (parsed && parsed.providers) return parsed;
      }
    } catch {
      // Estado corrompido é descartado; métricas não bloqueiam a operação.
    }
    return { dateKey: todayKey(), monthKey: monthKey(), providers: {} };
  }

  private rolloverWindows(): void {
    let changed = false;
    if (this.state.dateKey !== todayKey()) {
      this.state.dateKey = todayKey();
      for (const id of AI_PROVIDER_IDS) {
        const st = this.state.providers[id];
        if (st) {
          st.requestsToday = 0;
          st.costTodayUsd = 0;
        }
      }
      changed = true;
    }
    if (this.state.monthKey !== monthKey()) {
      this.state.monthKey = monthKey();
      for (const id of AI_PROVIDER_IDS) {
        const st = this.state.providers[id];
        if (st) st.monthlyCostUsd = 0;
      }
      changed = true;
    }
    if (changed) this.persist();
  }

  private providerState(id: AIProviderId): ProviderUsageState {
    this.rolloverWindows();
    if (!this.state.providers[id]) this.state.providers[id] = emptyProviderState();
    return this.state.providers[id];
  }

  getStats(id: AIProviderId): AIProviderUsageStats {
    const st = this.providerState(id);
    return {
      provider: id,
      calls: st.calls,
      successes: st.successes,
      failures: st.failures,
      totalInputTokens: st.totalInputTokens,
      totalOutputTokens: st.totalOutputTokens,
      estimatedCostUsd: Math.round(st.estimatedCostUsd * 1_000_000) / 1_000_000,
      avgLatencyMs: st.calls > 0 ? Math.round(st.totalLatencyMs / st.calls) : 0,
      lastLatencyMs: st.lastLatencyMs,
      lastError: st.lastError,
      lastUsedAt: st.lastUsedAt,
      requestsToday: st.requestsToday,
      costTodayUsd: Math.round(st.costTodayUsd * 1_000_000) / 1_000_000,
    };
  }

  checkLimits(config: AIProviderConfig): { allowed: boolean; reason?: string } {
    const st = this.providerState(config.id);
    if (config.maxRequestsPerDay > 0 && st.requestsToday >= config.maxRequestsPerDay) {
      return {
        allowed: false,
        reason: `Limite diário de ${config.maxRequestsPerDay} chamadas atingido para ${config.label}.`,
      };
    }
    if (config.monthlyBudgetUsd > 0 && st.monthlyCostUsd >= config.monthlyBudgetUsd) {
      return {
        allowed: false,
        reason: `Orçamento mensal estimado de US$ ${config.monthlyBudgetUsd.toFixed(2)} atingido para ${config.label}.`,
      };
    }
    return { allowed: true };
  }

  record(id: AIProviderId, response: AIProviderResponse): void {
    const st = this.providerState(id);
    st.calls += 1;
    st.requestsToday += 1;
    st.lastLatencyMs = response.execution_time;
    st.totalLatencyMs += response.execution_time;
    st.lastUsedAt = response.timestamp;
    if (response.status === 'success') {
      st.successes += 1;
    } else {
      st.failures += 1;
      st.lastError = response.error_message;
    }
    if (response.token_usage) {
      st.totalInputTokens += response.token_usage.input_tokens;
      st.totalOutputTokens += response.token_usage.output_tokens;
    }
    if (response.estimated_cost) {
      st.estimatedCostUsd += response.estimated_cost;
      st.costTodayUsd += response.estimated_cost;
      st.monthlyCostUsd += response.estimated_cost;
    }
    this.persist();
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf-8');
    } catch {
      // Métricas são best-effort.
    }
  }
}
