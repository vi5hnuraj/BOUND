import {
  hashCanonical,
  hashText,
  normalizeCriteria,
  type EvidenceBundle,
  type JobTerms,
  type NormalizedCriterion,
  type SellerResponse,
} from './canonical.js';
import { checkProblem, runCheck } from './checks.js';

/// Bounded settlement: the rule decides only what code can verify, and nothing
/// else. There is no model and no discretion anywhere in a ruling.
///
/// Each acceptance criterion in the terms is either a check (a pure function of
/// the delivered bytes: keys present, schema satisfied, language detected, values
/// matching a pattern, strings contained) or unchecked (anything no code can
/// decide, such as "reads naturally"). Checks are decided exactly and earn their
/// weight in proportion to what they verified. Unchecked weight splits at the
/// midpoint, and the result is bounded on chain by the parties' final offers.
///
///   lowBps  = verified credit / total weight
///   highBps = lowBps + unchecked weight / total weight
///   ruling  = the band's centre, held inside the parties' offers

export type CriterionResult = {
  id: string;
  text: string;
  weight: number;
  kind: 'check' | 'unchecked' | 'open';
  check?: string;
  credit?: number;
  passed?: boolean;
  evidence: string;
};

export type RuleSignals = {
  criteria: CriterionResult[];
  totalWeight: number;
  checkedWeight: number;
  earnedWeight: number;
  openWeight: number;
  artifactsDeclared: number;
  artifactsVerifiable: number;
  evidenceStrength: number;
  integrity: {
    termsHashMatches: boolean;
    deliverableHashMatches: boolean;
  };
  scoredCopy: 'uri' | 'buyer' | 'seller' | 'unverified';
  deliverableText?: string;
  sellerResponded: boolean;
};

export type RuleBand = {
  center: number;
  lowBps: number;
  highBps: number;
};

export type RuleAnalysis = {
  signals: RuleSignals;
  band: RuleBand;
  blocking: string[];
  flags: string[];
};

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

export const formatBps = (bps: number): string => `${(bps / 100).toFixed(1)}%`;

export function analyze(input: {
  jobId: number;
  job: {
    termsHash: string;
    deliverableHash: string;
    disputedAt: number;
  };
  terms: JobTerms;
  bundle: EvidenceBundle;
  response?: SellerResponse;
  fetched?: { uri: string; text: string };
}): RuleAnalysis {
  const { jobId, job, terms, bundle, response, fetched } = input;
  const blocking: string[] = [];
  const flags: string[] = [];

  // ---- integrity: the ruling must be bound to this job's own commitments ----
  const termsHashMatches = hashCanonical(terms) === job.termsHash;
  if (!termsHashMatches) {
    blocking.push(`terms document does not hash to the on-chain termsHash of job ${jobId}`);
  }
  if (bundle.termsHash !== job.termsHash) {
    blocking.push('bundle pins a different termsHash than the on-chain job');
  }
  if (bundle.jobId !== jobId) {
    blocking.push(`bundle is for job ${bundle.jobId}, not job ${jobId}`);
  }
  if (bundle.version !== 1) {
    blocking.push(`unsupported bundle version ${String(bundle.version)}`);
  }
  if (bundle.claim.trim().length < 16) {
    blocking.push('claim is empty or too short to adjudicate');
  }
  let criteria: NormalizedCriterion[] = [];
  try {
    criteria = normalizeCriteria(terms.acceptanceCriteria);
  } catch (error) {
    blocking.push(`the terms' criteria are malformed: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (terms.acceptanceCriteria.length === 0) {
    blocking.push('terms carry no acceptance criteria to rule on');
  }

  // ---- which copy of the deliverable to check ----
  const verifies = (content: string | undefined): content is string =>
    content !== undefined && hashText(content) === job.deliverableHash;
  const buyerCopy = bundle.deliverable.content;
  const sellerCopy = response?.deliverable.content;
  let scoredCopy: RuleSignals['scoredCopy'] = 'unverified';
  let deliverableText: string | undefined;
  if (verifies(fetched?.text)) {
    scoredCopy = 'uri';
    deliverableText = fetched!.text;
    if (buyerCopy !== undefined && !verifies(buyerCopy)) {
      flags.push("the buyer's copy of the deliverable does not match the work at the delivery URI; checked the work itself");
    }
  } else if (verifies(buyerCopy)) {
    scoredCopy = 'buyer';
    deliverableText = buyerCopy;
  } else if (verifies(sellerCopy)) {
    scoredCopy = 'seller';
    deliverableText = sellerCopy;
    flags.push(
      buyerCopy === undefined
        ? "the buyer's bundle carries no deliverable text; checked the seller's copy, which hashes to the on-chain delivery"
        : "the buyer's copy of the deliverable does not hash to the on-chain delivery; checked the seller's copy, which does",
    );
  } else {
    flags.push(
      `no copy of the deliverable hashes to the on-chain delivery ${job.deliverableHash}; no check can be applied, so every criterion is left open`,
    );
  }
  const deliverableHashMatches = scoredCopy !== 'unverified';
  if (response === undefined && job.disputedAt > 0) {
    flags.push('the seller did not respond to the dispute within its response window');
  }

  // ---- each criterion: decided by its check, or left open ----
  const results: CriterionResult[] = criteria.map((criterion): CriterionResult => {
    const base = { id: criterion.id, text: criterion.text, weight: criterion.weight };
    if (criterion.check === undefined) {
      return { ...base, kind: 'unchecked', evidence: 'no check was agreed for it, so it splits at the midpoint' };
    }
    const type = String((criterion.check as { type?: unknown }).type);
    const problem = checkProblem(criterion.check);
    if (problem !== null) {
      flags.push(`criterion ${criterion.id}'s check cannot be applied (${problem}); it splits at the midpoint`);
      return { ...base, kind: 'open', check: type, evidence: `the agreed check is defective: ${problem}` };
    }
    if (deliverableText === undefined) {
      return { ...base, kind: 'open', check: type, evidence: 'no verified copy of the deliverable to check' };
    }
    const outcome = runCheck(criterion.check, deliverableText);
    return {
      ...base,
      kind: 'check',
      check: type,
      credit: outcome.credit,
      passed: outcome.passed,
      evidence: outcome.evidence,
    };
  });

  // ---- evidence strength: does the bundle verify against itself? ----
  const artifactsDeclared = bundle.artifacts.length;
  let artifactsVerifiable = 0;
  bundle.artifacts.forEach((artifact, index) => {
    if (artifact.content === undefined || artifact.content.length === 0) {
      if (artifact.uri === undefined) {
        flags.push(`artifact ${index + 1} (${artifact.label}) has neither content nor uri`);
      }
      return;
    }
    if (artifact.contentHash !== undefined && artifact.contentHash !== hashText(artifact.content)) {
      flags.push(`artifact ${index + 1} (${artifact.label}) declares a hash its own content does not produce`);
      return;
    }
    artifactsVerifiable += 1;
  });
  const evidenceStrength = artifactsDeclared === 0 ? 1 : artifactsVerifiable / artifactsDeclared;

  // ---- the band: verified credit is fixed, open weight is undecided ----
  const totalWeight = results.reduce((sum, r) => sum + r.weight, 0);
  const checked = results.filter((r) => r.kind === 'check');
  const checkedWeight = checked.reduce((sum, r) => sum + r.weight, 0);
  const earnedWeight = checked.reduce((sum, r) => sum + r.weight * (r.credit ?? 0), 0);
  const openWeight = totalWeight - checkedWeight;

  const toBps = (weight: number): number =>
    totalWeight > 0 ? clamp(Math.round((10_000 * weight) / totalWeight), 0, 10_000) : 0;
  const lowBps = totalWeight > 0 ? toBps(earnedWeight) : 0;
  const highBps = totalWeight > 0 ? clamp(toBps(earnedWeight + openWeight), lowBps, 10_000) : 10_000;
  const band: RuleBand = { lowBps, highBps, center: Math.round((lowBps + highBps) / 2) };

  const signals: RuleSignals = {
    criteria: results,
    totalWeight,
    checkedWeight,
    earnedWeight,
    openWeight,
    artifactsDeclared,
    artifactsVerifiable,
    evidenceStrength,
    integrity: { termsHashMatches, deliverableHashMatches },
    scoredCopy,
    ...(deliverableText !== undefined ? { deliverableText } : {}),
    sellerResponded: response !== undefined,
  };

  return { signals, band, blocking, flags };
}

/// Deterministic prose for a ruling. Built from the same results the band came
/// from, so the written rationale cannot claim more than was measured.
export function composeRuleRationale(input: {
  jobId: number;
  terms: JobTerms;
  signals: RuleSignals;
  band: RuleBand;
  chosenBps: number;
  clampedFrom?: number;
}): string {
  const { jobId, terms, signals, band, chosenBps, clampedFrom } = input;
  const lines: string[] = [];

  lines.push(
    signals.openWeight === 0
      ? 'Settled by rule: every criterion was decided by its agreed check, and the result was held inside the range both parties offered.'
      : 'Settled by rule: checked criteria were decided by their agreed checks, unchecked weight split at the midpoint, and the result was held inside the range both parties offered.',
  );

  for (const result of signals.criteria) {
    const weight = `weight ${result.weight}`;
    if (result.kind === 'check') {
      lines.push(
        `${result.id} ${JSON.stringify(result.text)} (${result.check}, ${weight}): ${result.passed ? 'met' : `earned ${result.credit!.toFixed(2)}`}; ${result.evidence}.`,
      );
    } else {
      lines.push(`${result.id} ${JSON.stringify(result.text)} (${weight}): open; ${result.evidence}.`);
    }
  }

  lines.push(
    signals.integrity.deliverableHashMatches
      ? `Integrity: the ${signals.scoredCopy === 'uri' ? 'work fetched from the delivery URI' : `${signals.scoredCopy}'s copy`} hashes to the delivery committed on chain, and the terms hash matches the job.`
      : 'Integrity: no copy of the deliverable hashes to the delivery committed on chain, so nothing could be checked.',
  );

  const clampText =
    clampedFrom !== undefined ? ` The requested ${clampedFrom} bps fell outside the band and was clamped.` : '';
  lines.push(
    `Verified credit ${signals.earnedWeight.toFixed(2)} of ${signals.totalWeight} weight, ${signals.openWeight} open; band ${band.lowBps}-${band.highBps} bps; ruling ${chosenBps} bps of the disputed amount, i.e. ${formatBps(chosenBps)} to the seller of ${JSON.stringify(terms.title)} (job ${jobId}).${clampText}`,
  );

  return lines.join(' ');
}
