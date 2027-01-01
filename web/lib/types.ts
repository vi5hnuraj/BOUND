export type Step = {
  step: string;
  actor: 'buyer' | 'seller' | 'arbiter' | 'keeper' | 'owner' | 'agent' | 'principal';
  label: string;
  tx: string;
  explorer: string;
  ledger: number | null;
  at: string;
};

export type Criterion = { id: string; text: string; weight: number };

export type Terms = {
  title: string;
  deliverableSpec: string;
  acceptanceCriteria: unknown[];
  amount: string;
  currency?: string;
  buyer: string;
  seller: string;
};

export type EvidenceBundle = {
  version: 1;
  jobId: number;
  termsHash: string;
  deliverableHash: string;
  claim: string;
  deliverable: { content?: string; uri?: string; contentHash: string };
  artifacts: { kind: string; label: string; content?: string; uri?: string; contentHash?: string }[];
  submittedAt: string;
};

export type SellerResponse = {
  version: 1;
  jobId: number;
  disputeHash: string;
  statement: string;
  deliverable: { content?: string; uri?: string; contentHash: string };
  artifacts: { kind: string; label: string; content?: string; uri?: string; contentHash?: string }[];
  submittedAt: string;
};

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

export type Band = { lowBps: number; highBps: number; center?: number };

export type Ruling = {
  jobId: number;
  sellerAwardBps: number;
  evidenceHash: string;
  rationaleHash: string;
  rationale: string;
  issuedAt: number;
  validUntil: number;
  model: string;
  band: Band;
  boundedBand: Band;
  offers: Band;
  clamped: boolean;
  flags: string[];
};

export type Arbitration = {
  engine: string;
  model: string;
  verdict: { jobId: number; sellerAwardBps: number; evidenceHash: string; rationaleHash: string; issuedAt: number; validUntil: number };
  ruling: Ruling;
  digest: string;
  onChainDigest: string;
  certified: boolean;
  offers: Band;
  band: Band;
  boundedBand: Band;
  clamped: boolean;
  flags: string[];
  notes: string[];
  signals: {
    criteria: CriterionResult[];
    totalWeight: number;
    checkedWeight: number;
    earnedWeight: number;
    openWeight: number;
    artifactsDeclared: number;
    artifactsVerifiable: number;
    evidenceStrength: number;
    integrity: { termsHashMatches: boolean; deliverableHashMatches: boolean };
    scoredCopy: string;
    sellerResponded: boolean;
  };
  money: {
    amount: string;
    bond: string;
    bondToSeller: string;
    arbitrationFee: string;
    arbitrationFeeBps: number;
    sellerAmount: string;
    buyerAmount: string;
  };
  tx: { hash: string; ledger: number | null } | null;
  explorer: string | null;
};

export type Receipt = {
  jobId: number;
  /// Which path the job took. `open` is a job that is funded and has not been
  /// delivered, accepted, disputed or refunded yet.
  flow: 'dispute' | 'accept' | 'refund' | 'open';
  title: string;
  amount: string;
  amountUnits: string;
  buyer: string;
  seller: string;
  arbiter: string;
  state: string;
  createdAt: string;
  deliveryDeadline?: number;
  terms: Terms;
  termsHash: string;
  deliverable: { text: string; hash: string } | null;
  claim?: string;
  statement?: string;
  bundle?: EvidenceBundle;
  response?: SellerResponse;
  disputeHash: string | null;
  responseHash: string | null;
  steps: Step[];
  arbitration?: Arbitration;
  withdrawals: Record<string, string>;
};

export type ActivityEntry = {
  at: string;
  jobId: number;
  actor: 'buyer' | 'seller' | 'arbiter' | 'keeper' | 'owner' | 'agent' | 'principal';
  action: string;
  tx: string | null;
  detail?: string;
};

export type Role = { address: string; name: string; role: string };

/// A call the mandate contract refused during simulation: nothing was signed
/// and no fee was paid.
export type MandateRefusal = {
  call: string;
  attempt: string;
  expected: string;
  code: number | null;
  error: string;
  sent: false;
};

/// One payment the agent key made through the mandate for an HTTP 402
/// (x402-style) paid endpoint: price in base units, transaction and statuses.
export type MandatePayment = {
  resource: string;
  description?: string;
  price: string;
  to?: string;
  tx: string;
  status: number;
  replayStatus?: number;
};

/// The x402-style payment recorded for job 6's live run.
export type MandateX402 = {
  resource: string;
  price: string;
  payTx: string;
  payLedger: number | null;
  challenge: number;
  paid: number;
  replay: number;
  paidTo: string;
};

/// The on-chain mandate one delegated agent key acts under: a budget, a
/// per-job cap, a daily cap, an allowed seller and an expiry, enforced by the
/// mandate contract rather than by the agent software.
export type MandateInfo = {
  contractId: string;
  version: string;
  principal: string;
  agent: string;
  allowedSeller: string | null;
  perJobCap: string;
  perDayCap: string;
  totalBudget: string;
  spent: string;
  daySpent: string;
  dayStartedAt: number;
  unspentReturned: string;
  remaining: string;
  remainingToday: string;
  createdAt: number;
  expiresAt: number;
  revoked: boolean;
  active: boolean;
  closedAtExpiry?: boolean;
  token: string;
  escrow: string;
  jobId: number;
  refusals: MandateRefusal[];
  payments?: MandatePayment[];
  x402?: MandateX402;
  txs: {
    set: string;
    revoke: string | null;
    closeExpired?: string | null;
    create: string;
    accept: string;
    pay?: string | null;
    sweep: string | null;
  };
  recordedAt: string;
};

export type Snapshot = {
  generatedAt: string;
  network: string;
  networkPassphrase: string;
  rpcUrl: string;
  contractId: string;
  usdcSacId: string;
  usdcDecimals: number;
  version: string;
  config: {
    owner: string;
    arbiter: string;
    treasury: string;
    token: string;
    platformFeeBps: number;
    arbitrationFeeBps: number;
    arbitrationFeeFloor: string;
    protocolCutBps: number;
    referralShareBps: number;
    maxJobAmount: string;
    maxOpenValue: string;
    newJobsPaused: boolean;
    openValue: string;
  };
  engineModel: string;
  roles: Record<string, Role>;
  balances: Record<string, string>;
  jobs: Receipt[];
  activity: ActivityEntry[];
  mandate?: MandateInfo;
};

export type EvidenceCase = {
  terms: Terms;
  bundle: EvidenceBundle;
  response?: SellerResponse;
};
