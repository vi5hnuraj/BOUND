import {
  hashCanonical,
  hashText,
  responseHashOf,
  type EvidenceCase,
  type Hex,
  type Ruling,
  type SellerResponse,
} from './canonical.js';
import { clampToBand, withinOffers } from './guardrail.js';
import { analyze, composeRuleRationale, type RuleBand, type RuleSignals } from './rules.js';
import { localVerdictDigest, type VerdictFields } from './verdict.js';
import type { Escrow } from './chain.js';
import { formatUnits } from './config.js';
import { readCase, writeCase, writeReceipt } from './store.js';

/// Room between the host clock and the chain clock.
const ISSUED_AT_SKEW_SECONDS = 30;
const DEFAULT_TTL_SECONDS = 86_400;
const MAX_FETCH_BYTES = 256 * 1024;

/// The settlement rule's name, recorded in every ruling so a reader knows which
/// arithmetic produced it.
export const RULE_ENGINE_MODEL = 'rules-bounded/1';

/// Raised when the referee will not sign. A refusal is the system working.
export class RefusalError extends Error {
  override readonly name = 'RefusalError';
  readonly reasons: string[];
  constructor(reasons: string[]) {
    super(`referee refused to rule: ${reasons.join('; ')}`);
    this.reasons = reasons;
  }
}

export type VerdictMoney = {
  amount: bigint;
  bond: bigint;
  bondToSeller: bigint;
  arbitrationFee: bigint;
  arbitrationFeeBps: number;
  sellerAmount: bigint;
  buyerAmount: bigint;
};

export type AdjudicationResult = {
  jobId: number;
  engine: 'rules';
  model: string;
  amount: bigint;
  evidenceHash: Hex;
  ruling: Ruling;
  verdict: VerdictFields;
  digest: Hex;
  onChainDigest: Hex;
  certified: boolean;
  registeredArbiter: string;
  offers: { lowBps: number; highBps: number };
  band: RuleBand;
  boundedBand: RuleBand;
  signals: RuleSignals;
  clamped: boolean;
  flags: string[];
  notes: string[];
  money: VerdictMoney;
  tx?: { hash: string; ledger: number | null };
  creditsAfter?: { seller: string; buyer: string; arbiter: string };
};

export type AdjudicateParams = {
  escrow: Escrow;
  jobId: number;
  evidenceCase?: EvidenceCase;
  ttlSeconds?: number;
  now?: number;
  relay?: boolean;
  log?: (line: string) => void;
};

async function fetchDeliverable(uri: string): Promise<{ text: string; hash: Hex }> {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error('the delivery URI is not a valid URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`the delivery URI scheme ${parsed.protocol} is not readable by the referee`);
  }
  const response = await fetch(uri, { signal: AbortSignal.timeout(10_000), redirect: 'follow' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_FETCH_BYTES) throw new Error('the delivery is larger than the referee reads');
  return { text, hash: hashText(text) };
}

/// Evidence bundle in, signed verdict out.
///
/// The order matters: pin the evidence, run the agreed checks, narrow the result
/// to the range both parties offered, then certify against the live contract
/// before anything is broadcast. Every step is arithmetic on public inputs, so
/// anyone can re-derive the ruling.
export async function adjudicate(params: AdjudicateParams): Promise<AdjudicationResult> {
  const { escrow, jobId } = params;
  const log = params.log ?? (() => {});
  const notes: string[] = [];

  const job = await escrow.getJob(jobId);
  if (job.state !== 'Disputed') throw new RefusalError([`job ${jobId} is ${job.state}, not Disputed`]);
  const registeredArbiter = job.arbiter;
  if (registeredArbiter !== escrow.cfg.arbiter.publicKey()) {
    throw new RefusalError([`job ${jobId} is assigned to arbiter ${registeredArbiter}, not this key ${escrow.cfg.arbiter.publicKey()}`]);
  }

  // ---- the evidence must be the evidence the buyer pinned on chain ----
  let evidenceCase = params.evidenceCase ?? readCase(jobId) ?? undefined;
  if (evidenceCase === undefined) throw new RefusalError([`no evidence case is on file for job ${jobId}`]);
  const evidenceHash = hashCanonical(evidenceCase.bundle);
  if (evidenceHash !== job.disputeHash) {
    throw new RefusalError([`bundle hashes to ${evidenceHash} but job ${jobId} pinned ${job.disputeHash} at dispute time`]);
  }

  // ---- the seller is heard before anyone rules ----
  const evidenceClosedAt = await escrow.evidenceClosedAt(jobId);
  if (evidenceClosedAt === 0) {
    throw new RefusalError([`job ${jobId}: the seller's response window is still open and it has not responded`]);
  }
  let response: SellerResponse | undefined = evidenceCase.response;
  const responded = job.responseHash !== '0'.repeat(64);
  if (responded) {
    if (response === undefined) {
      throw new RefusalError([`job ${jobId}: the seller pinned response ${job.responseHash} but its response file is not on hand`]);
    }
    if (responseHashOf(response) !== job.responseHash) {
      throw new RefusalError([`seller response does not hash to the response pinned on chain for job ${jobId}`]);
    }
  } else if (response !== undefined) {
    notes.push('a seller response file is on hand but was never pinned on chain; it was not considered');
    response = undefined;
  }

  // ---- the work itself, from where the seller said it lives ----
  let fetched: { uri: string; text: string } | undefined;
  const uri = await escrow.deliverableUri(jobId).catch(() => null);
  if (uri) {
    try {
      const got = await fetchDeliverable(uri);
      if (got.hash === job.deliverableHash) {
        fetched = { uri, text: got.text };
        log(`read the delivered work from ${uri} (hash matches)`);
      } else {
        notes.push(`the content at the delivery URI hashes to ${got.hash}, not the delivered ${job.deliverableHash}; it was not used`);
      }
    } catch (error) {
      notes.push(`could not read the delivery URI: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // ---- objective signals and the band they imply ----
  const analysis = analyze({
    jobId,
    job: { termsHash: job.termsHash, deliverableHash: job.deliverableHash, disputedAt: job.disputedAt },
    terms: evidenceCase.terms,
    bundle: evidenceCase.bundle,
    ...(response !== undefined ? { response } : {}),
    ...(fetched !== undefined ? { fetched } : {}),
  });
  if (analysis.blocking.length > 0) throw new RefusalError(analysis.blocking);
  const { signals, band: ruleBand, flags } = analysis;

  // ---- the parties' final offers bound the band, as the escrow does ----
  const bounds = await escrow.awardBounds(jobId);
  const offers = { lowBps: bounds.low_bps, highBps: bounds.high_bps };
  const band = withinOffers(ruleBand, offers);
  if (band.lowBps !== ruleBand.lowBps || band.highBps !== ruleBand.highBps) {
    notes.push(
      `the parties' offers [${offers.lowBps}, ${offers.highBps}] narrowed the rule band [${ruleBand.lowBps}, ${ruleBand.highBps}] to [${band.lowBps}, ${band.highBps}]`,
    );
  }
  log(
    `band ${band.lowBps}-${band.highBps} bps (centre ${band.center}): checks earned ${signals.earnedWeight.toFixed(2)} of ${signals.checkedWeight} checked weight, ${signals.openWeight} of ${signals.totalWeight} without a check`,
  );

  if (signals.openWeight === 0) notes.push('every criterion was decided by its check');
  else notes.push(`${signals.openWeight} of ${signals.totalWeight} weight had no check; it splits at the midpoint of the band`);

  const { bps: chosenBps, clamped } = clampToBand(band.center, band);
  const rationale = composeRuleRationale({ jobId, terms: evidenceCase.terms, signals, band, chosenBps });

  // ---- commit the ruling to a struct the escrow will accept ----
  const now = params.now ?? Math.floor(Date.now() / 1000);
  const verdict: VerdictFields = {
    jobId,
    sellerAwardBps: chosenBps,
    evidenceHash,
    rationaleHash: hashText(rationale),
    issuedAt: Math.max(now - ISSUED_AT_SKEW_SECONDS, evidenceClosedAt),
    validUntil: now + (params.ttlSeconds ?? DEFAULT_TTL_SECONDS),
  };
  const ruling: Ruling = {
    ...verdict,
    rationale,
    model: RULE_ENGINE_MODEL,
    band: ruleBand,
    boundedBand: band,
    offers,
    clamped,
    flags,
  };

  // ---- certify: does the deployed escrow agree with the off-chain digest? ----
  const digest = localVerdictDigest(escrow.cfg.contractId, verdict);
  const onChainDigest = await escrow.verdictDigest(verdict);
  const certified = digest === onChainDigest;
  if (!certified) notes.push('the deployed escrow disagrees with the off-chain digest for this verdict');
  log(`digest ${digest} ${certified ? '==' : '!='} on-chain ${onChainDigest}`);

  // ---- the ruling in money, using the fee this job locked at creation ----
  const arbitrationFee = await escrow.arbitrationFee(jobId);
  const bond = await escrow.disputeBond(jobId);
  const split = await escrow.settlementPreview(job.amount, bond, arbitrationFee, chosenBps);
  const money: VerdictMoney = {
    amount: job.amount,
    bond,
    bondToSeller: split.bond_to_seller,
    arbitrationFee,
    arbitrationFeeBps: job.arbitrationFeeBps,
    sellerAmount: split.seller_amount,
    buyerAmount: split.buyer_amount,
  };

  const result: AdjudicationResult = {
    jobId,
    engine: 'rules',
    model: RULE_ENGINE_MODEL,
    amount: job.amount,
    evidenceHash,
    ruling,
    verdict,
    digest,
    onChainDigest,
    certified,
    registeredArbiter,
    offers,
    band: ruleBand,
    boundedBand: band,
    signals,
    clamped,
    flags,
    notes,
    money,
  };

  if (params.relay) {
    if (!certified) throw new RefusalError(['refusing to relay: the deployed escrow would not accept this verdict']);
    const creditsBefore = {
      seller: await escrow.getCredits(job.seller),
      buyer: await escrow.getCredits(job.buyer),
    };
    const sent = await escrow.resolve(escrow.cfg.arbiter, jobId, verdict);
    result.tx = { hash: sent.hash, ledger: sent.ledger };
    log(`resolve tx ${sent.hash}`);

    const after = await escrow.getJob(jobId);
    if (after.state !== 'Settled') throw new Error(`resolve tx ${sent.hash} left job ${jobId} in state ${after.state}`);
    if (after.verdictHash !== digest) throw new Error(`escrow stored verdict hash ${after.verdictHash}, expected ${digest}`);

    const creditsAfter = {
      seller: await escrow.getCredits(job.seller),
      buyer: await escrow.getCredits(job.buyer),
      arbiter: await escrow.getCredits(registeredArbiter),
    };
    result.creditsAfter = {
      seller: creditsAfter.seller.toString(),
      buyer: creditsAfter.buyer.toString(),
      arbiter: creditsAfter.arbiter.toString(),
    };
    if (creditsBefore.seller === 0n && creditsBefore.buyer === 0n) {
      if (creditsAfter.seller !== money.sellerAmount || creditsAfter.buyer !== money.buyerAmount) {
        throw new Error(
          `escrow credited seller ${creditsAfter.seller} / buyer ${creditsAfter.buyer}, but the ruling predicted ${money.sellerAmount} / ${money.buyerAmount}`,
        );
      }
      notes.push(
        `money moved as predicted: seller ${formatUnits(money.sellerAmount, escrow.cfg.usdcDecimals)} USDC, buyer ${formatUnits(money.buyerAmount, escrow.cfg.usdcDecimals)} USDC, fee ${formatUnits(money.arbitrationFee, escrow.cfg.usdcDecimals)} USDC`,
      );
    }

    // Keep the record on disk complete: the case files and the signed ruling.
    writeCase(evidenceCase);
    writeReceipt(jobId, {
      jobId,
      adjudication: result,
      recordedAt: new Date().toISOString(),
    });
  }

  return result;
}
