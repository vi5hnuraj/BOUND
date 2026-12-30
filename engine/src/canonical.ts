import { createHash } from 'node:crypto';

/// Deterministic JSON: object keys sorted recursively, arrays preserved in order.
/// Both the buyer (who pins `disputeHash`) and the referee (who pins
/// `evidenceHash`) hash the same byte string for the same logical content.
export function canonicalize(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) sorted[key] = sortValue(source[key]);
    return sorted;
  }
  return value;
}

/// A 32-byte digest as lowercase hex, no prefix.
export type Hex = string;

export function sha256Hex(data: Uint8Array | string): Hex {
  const hash = createHash('sha256');
  hash.update(typeof data === 'string' ? Buffer.from(data, 'utf8') : data);
  return hash.digest('hex');
}

/// sha256 over the canonical UTF-8 encoding of `value`.
export function hashCanonical(value: unknown): Hex {
  return sha256Hex(canonicalize(value));
}

/// sha256 over a raw string. Used for free-text rationale.
export function hashText(text: string): Hex {
  return sha256Hex(text);
}

export function hexToBuffer(hex: Hex): Buffer {
  const clean = hex.replace(/^0x/, '');
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) throw new Error(`expected 32-byte hex, got ${hex}`);
  return Buffer.from(clean, 'hex');
}

export function bufferToHex(value: Buffer | Uint8Array | Array<number> | string): Hex {
  if (typeof value === 'string') return value.replace(/^0x/, '').toLowerCase();
  return Buffer.from(value as Uint8Array).toString('hex');
}

/// How one acceptance criterion is verified, agreed in the terms before any work
/// starts. Every check is a pure function of the delivered bytes, so anyone can
/// re-run it and get the same answer. `at` is an RFC 6901 JSON pointer into the
/// deliverable; omitted, the check reads the whole deliverable as text.
export type CriterionCheck =
  | { type: 'json'; at?: string; schema?: Record<string, unknown> }
  | { type: 'jsonKeys'; at?: string; keys: string[]; nonEmpty?: boolean }
  | { type: 'count'; at?: string; unit: 'words' | 'lines' | 'items'; min?: number; max?: number }
  | { type: 'language'; at?: string; is: string; minLength?: number }
  | { type: 'regex'; at?: string; keys?: string; pattern: string; flags?: string }
  | { type: 'contains'; at?: string; all: string[]; caseSensitive?: boolean };

/// An acceptance criterion. A plain string, or an object without a `check`, is an
/// unchecked criterion: no code can decide it, so its weight splits at the
/// midpoint, bounded by the parties' offers. An object with a `check` is decided
/// exactly.
export type Criterion =
  | string
  | { id?: string; text: string; weight?: number; check?: CriterionCheck };

export type NormalizedCriterion = {
  id: string;
  text: string;
  weight: number;
  check?: CriterionCheck;
};

/// Fills in each criterion's id (`c1`, `c2`, …) and weight (1). Throws on a
/// weight that is not a positive finite number or on a duplicate id.
export function normalizeCriteria(criteria: readonly Criterion[]): NormalizedCriterion[] {
  const seen = new Set<string>();
  return criteria.map((criterion, index) => {
    const normalized: NormalizedCriterion =
      typeof criterion === 'string'
        ? { id: `c${index + 1}`, text: criterion, weight: 1 }
        : {
            id: criterion.id ?? `c${index + 1}`,
            text: criterion.text,
            weight: criterion.weight ?? 1,
            ...(criterion.check !== undefined ? { check: criterion.check } : {}),
          };
    if (!Number.isFinite(normalized.weight) || normalized.weight <= 0) {
      throw new Error(`criterion ${normalized.id} has weight ${normalized.weight}; weights must be positive`);
    }
    if (seen.has(normalized.id)) throw new Error(`criterion id ${normalized.id} is used twice`);
    seen.add(normalized.id);
    return normalized;
  });
}

export type JobTerms = {
  title: string;
  deliverableSpec: string;
  acceptanceCriteria: Criterion[];
  amount: string;
  currency?: string;
  buyer: string;
  seller: string;
  plan?: { hash: Hex; index: number; count: number };
};

export type EvidenceArtifact = {
  kind: 'text' | 'file' | 'uri' | 'metric' | 'log';
  label: string;
  content?: string;
  uri?: string;
  contentHash?: Hex;
};

/// What the buyer hands the referee when opening a dispute.
export type EvidenceBundle = {
  version: 1;
  jobId: number;
  termsHash: Hex;
  deliverableHash: Hex;
  claim: string;
  deliverable: {
    content?: string;
    uri?: string;
    contentHash: Hex;
  };
  artifacts: EvidenceArtifact[];
  submittedAt: string;
};

/// What the seller hands the referee after a dispute: its own copy of the
/// delivered work and its account of why it meets the terms.
export type SellerResponse = {
  version: 1;
  jobId: number;
  disputeHash: Hex;
  statement: string;
  deliverable: {
    content?: string;
    uri?: string;
    contentHash: Hex;
  };
  artifacts: EvidenceArtifact[];
  submittedAt: string;
};

/// What the referee produces. `rationaleHash` commits the referee to its
/// reasoning: the full text lives in the receipt, the hash is in the verdict.
export type Ruling = {
  jobId: number;
  sellerAwardBps: number;
  evidenceHash: Hex;
  rationaleHash: Hex;
  rationale: string;
  issuedAt: number;
  validUntil: number;
  model: string;
  band: { lowBps: number; highBps: number; center: number };
  boundedBand: { lowBps: number; highBps: number; center: number };
  offers: { lowBps: number; highBps: number };
  clamped: boolean;
  flags: string[];
};

/// One dispute's paper trail: the terms both parties agreed to, and the bundle
/// the buyer submitted when opening the dispute.
export type EvidenceCase = {
  terms: JobTerms;
  bundle: EvidenceBundle;
  response?: SellerResponse;
};

const ADDRESS = /^[GC][A-Z2-7]{55}$/;

/// The bundle's own integrity: the terms document must be the one the bundle
/// pinned, and the bundle must be for the job it claims.
export function caseIntegrity(evidenceCase: EvidenceCase): string[] {
  const problems: string[] = [];
  const { terms, bundle } = evidenceCase;
  const termsHash = hashCanonical(terms);
  if (termsHash !== bundle.termsHash) {
    problems.push(`terms document hashes to ${termsHash} but the bundle pins ${bundle.termsHash}`);
  }
  if (bundle.version !== 1) {
    problems.push(`unsupported bundle version ${String(bundle.version)}`);
  }
  for (const [role, address] of [
    ['buyer', terms.buyer],
    ['seller', terms.seller],
  ] as const) {
    if (!ADDRESS.test(address)) {
      problems.push(`terms ${role} is not a Stellar address: ${String(address)}`);
    }
  }
  if (terms.acceptanceCriteria.length === 0) {
    problems.push('terms carry no acceptance criteria to rule on');
  }
  const { response } = evidenceCase;
  if (response !== undefined) {
    if (response.version !== 1) {
      problems.push(`unsupported response version ${String(response.version)}`);
    }
    if (response.jobId !== bundle.jobId) {
      problems.push(`response is for job ${response.jobId}, not job ${bundle.jobId}`);
    }
    if (response.disputeHash !== hashCanonical(bundle)) {
      problems.push('response answers a different dispute than the bundle on file');
    }
  }
  return problems;
}

export function responseHashOf(response: SellerResponse): Hex {
  return hashCanonical(response);
}
