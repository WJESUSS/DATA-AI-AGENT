import { NormalizedAIRequest } from '../schemas/aiRequest.ts';
import { AIProviderId, AICapability, AI_TASK_CATEGORIES } from '../schemas/providerConfig.ts';
import { AIProviderError } from '../shared/errors.ts';
import { AIProviderFactory } from '../factory/aiProviderFactory.ts';
import { ProviderSettingsStore } from '../config/providerSettingsStore.ts';
import { UsageTracker } from '../usage/usageTracker.ts';

export interface RoutingCandidate {
  provider: AIProviderId;
  score: number;
  reasons: string[];
}

export interface RoutingDecision {
  provider: AIProviderId;
  score: number;
  reasons: string[];
  candidates: RoutingCandidate[];
}

const CATEGORY_REQUIREMENTS: Record<string, AICapability[]> = {
  general_question: ['text'],
  data_analysis: ['analysis', 'text'],
  sql_generation: ['sql', 'text'],
  python_generation: ['python', 'text'],
  statistical_interpretation: ['interpretation', 'text'],
  executive_report: ['report', 'text'],
  complex_reasoning: ['reasoning', 'text'],
};

/**
 * Roteador determinístico e auditável. Não existe provedor "sempre melhor":
 * o score considera capacidades, prioridade, regras, disponibilidade,
 * latência e custo configurados.
 */
export class IntelligentRouter {
  constructor(
    private readonly factory: AIProviderFactory,
    private readonly settingsStore: ProviderSettingsStore,
    private readonly usageTracker: UsageTracker
  ) {}

  private ranking(request: NormalizedAIRequest): RoutingCandidate[] {
    const settings = this.settingsStore.get();
    const required = CATEGORY_REQUIREMENTS[request.category] ?? ['text'];
    const rule = settings.routingRules[request.category] ?? [];
    const assignment = request.agentRole
      ? settings.agentAssignments[request.agentRole]
      : 'auto';

    const ids = this.factory.availableIds();
    if (ids.length === 0) {
      throw new AIProviderError({
        kind: 'unavailable',
        statusCode: 503,
        message:
          'Nenhum provedor de IA habilitado e configurado. Defina ao menos uma chave de API no ambiente do servidor (GEMINI_API_KEY, ANTHROPIC_API_KEY, DEEPSEEK_API_KEY ou OPENAI_API_KEY).',
      });
    }

    const candidates: RoutingCandidate[] = [];
    for (const id of ids) {
      const config = settings.providers[id];
      const limit = this.usageTracker.checkLimits(config);
      if (!limit.allowed) continue;

      const capabilities = this.factory.describe(id).capabilities;
      const stats = this.usageTracker.getStats(id);
      const reasons: string[] = [];
      let score = 0;

      for (const capability of required) {
        if (capabilities.includes(capability)) {
          score += 25;
          reasons.push(`Capacidade ${capability} atendida`);
        } else {
          score -= 30;
          reasons.push(`Capacidade ${capability} ausente`);
        }
      }

      if (assignment !== 'auto' && assignment === id) {
        score += 200;
        reasons.push('Atribuição configurada para este agente');
      }

      const ruleIndex = rule.indexOf(id);
      if (ruleIndex >= 0) {
        score += 50 - ruleIndex * 10;
        reasons.push(`Regra de roteamento para ${request.category} (posição ${ruleIndex + 1})`);
      }

      score += config.priority * 2;
      reasons.push(`Prioridade configurada ${config.priority}`);

      if (stats.calls > 0) {
        const failureRate = stats.failures / stats.calls;
        if (failureRate > 0) {
          const penalty = Math.round(failureRate * 40);
          score -= penalty;
          reasons.push(`Taxa de falhas ${(failureRate * 100).toFixed(0)}% (−${penalty})`);
        }
      }
      if (stats.lastError && stats.failures > stats.successes) {
        score -= 15;
        reasons.push('Último estado conhecido indica indisponibilidade');
      }

      if (stats.avgLatencyMs > 0) {
        const latencyScore = Math.max(0, 15 - stats.avgLatencyMs / 1000);
        score += latencyScore;
        reasons.push(`Latência média ${stats.avgLatencyMs} ms (+${latencyScore.toFixed(1)})`);
      } else {
        score += 7.5;
        reasons.push('Sem histórico de latência (neutro)');
      }

      const estimatedCost =
        (1500 / 1_000_000) * config.inputCostPerMillion +
        (700 / 1_000_000) * config.outputCostPerMillion;
      score -= estimatedCost;
      reasons.push(`Custo estimado por chamada US$ ${estimatedCost.toFixed(5)}`);

      candidates.push({ provider: id, score: Math.round(score * 100) / 100, reasons });
    }

    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const pa = settings.providers[a.provider].priority;
      const pb = settings.providers[b.provider].priority;
      if (pb !== pa) return pb - pa;
      return a.provider.localeCompare(b.provider);
    });

    if (candidates.length === 0) {
      throw new AIProviderError({
        kind: 'rate_limit',
        statusCode: 429,
        message:
          'Todos os provedores configurados atingiram limites de uso ou orçamento. Ajuste os limites em Configuração de IA.',
      });
    }
    return candidates;
  }

  select(request: NormalizedAIRequest): RoutingDecision {
    const candidates = this.ranking(request);
    const [best] = candidates;
    return {
      provider: best.provider,
      score: best.score,
      reasons: best.reasons,
      candidates,
    };
  }

  rank(request: NormalizedAIRequest): RoutingCandidate[] {
    return this.ranking(request);
  }
}

export const KNOWN_TASK_CATEGORIES = AI_TASK_CATEGORIES;
