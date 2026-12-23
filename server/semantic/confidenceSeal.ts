import type { ConfidenceFacts, ConfidenceLevel, ConfidenceSeal } from '../../src/types/platform.ts';

export type { ConfidenceFacts, ConfidenceLevel, ConfidenceSeal };

const LEVEL_LABEL: Record<ConfidenceLevel, string> = {
  verified: 'Verificada',
  verified_with_caveats: 'Verificada com ressalvas',
  unverified: 'Não verificada',
};

const LEVEL_ORDER: Record<ConfidenceLevel, number> = {
  verified: 0,
  verified_with_caveats: 1,
  unverified: 2,
};

/**
 * Calcula o selo apenas a partir de fatos observáveis do fluxo multiagente.
 * Nenhuma nota é inventada pela IA: as regras são determinísticas e auditáveis.
 */
export function computeConfidenceSeal(facts: ConfidenceFacts): ConfidenceSeal {
  const reasons: string[] = [];
  let level: ConfidenceLevel = 'verified';
  const raise = (next: ConfidenceLevel) => {
    if (LEVEL_ORDER[next] > LEVEL_ORDER[level]) level = next;
  };

  const errorCount = facts.errorCount ?? 0;
  if (errorCount > 0) {
    raise('unverified');
    reasons.push(`${errorCount} etapa(s) do fluxo falharam.`);
  }

  if (facts.analystApproved === false) {
    raise('unverified');
    reasons.push('O Agente Analista não aprovou o resultado.');
  } else if (facts.analystApproved === true) {
    reasons.push('O Agente Analista aprovou o resultado.');
  } else {
    raise('unverified');
    reasons.push('Não houve auditoria do Agente Analista para esta resposta.');
  }

  if (facts.analystNeedsRetry) {
    raise('unverified');
    reasons.push('O Agente Analista solicitou reexecução.');
  }

  if (typeof facts.rowsUsed === 'number') {
    if (facts.rowsUsed > 0) {
      reasons.push(`${facts.rowsUsed} linha(s) de dados reais usadas na resposta.`);
    } else {
      raise('unverified');
      reasons.push('Nenhuma linha de dados real foi usada.');
    }
  } else {
    raise('verified_with_caveats');
    reasons.push('Quantidade de linhas usadas não informada.');
  }

  const issues = facts.analystIssuesCount ?? 0;
  if (issues > 0) {
    raise('verified_with_caveats');
    reasons.push(`O Auditor apontou ${issues} ressalva(s).`);
  }

  if ((facts.retryCount ?? 0) > 0) {
    raise('verified_with_caveats');
    reasons.push(`Houve ${facts.retryCount} reexecução(ões) durante a análise.`);
  }

  for (const metric of facts.officialMetricsUsed ?? []) {
    reasons.push(`Métrica oficial do glossário usada: ${metric.name} (v${metric.version}).`);
  }

  if ((facts.correctionExamplesUsed ?? 0) > 0) {
    reasons.push(`${facts.correctionExamplesUsed} exemplo(s) de correções aprovadas recuperados.`);
  }

  for (const caveat of facts.caveats ?? []) {
    raise('verified_with_caveats');
    reasons.push(caveat);
  }

  return {
    level,
    label: LEVEL_LABEL[level],
    reasons,
    facts,
    computedBy: 'deterministic_rules',
  };
}
