import { Address, Contract, Keypair, TransactionBuilder, nativeToScVal, rpc, scValToNative } from '@stellar/stellar-sdk';
import {
  basicNodeSigner,
  type AssembledTransaction,
  type Result as ContractResult,
} from '@stellar/stellar-sdk/contract';

import {
  Client as EscrowClient,
  Errors as ContractErrors,
  JobState,
  type ArbiterListing,
  type AwardBounds,
  type Config as EscrowConfig,
  type DisputeSettlement,
  type Job,
  type JobExtras,
  type Verdict,
} from './bindings/index.js';
import { bufferToHex, hexToBuffer, type Hex } from './canonical.js';
import type { Config } from './config.js';

/// A contract-side rejection (validation or state error), carrying the contract
/// error code when one can be read from the message.
export class ContractError extends Error {
  override readonly name = 'ContractError';
  readonly code: number | null;
  constructor(message: string) {
    const m = /#(\d+)/.exec(message) ?? /Error\(Contract,\s*(\d+)\)/.exec(message);
    const code = m ? Number(m[1]) : null;
    const name = code !== null ? (ContractErrors as Record<number, { message: string }>)[code]?.message : undefined;
    super(name ? `${name} (#${code}): ${message}` : message);
    this.code = code;
  }
}

export const JOB_STATE_NAMES: Record<number, string> = {
  0: 'Created',
  1: 'Funded',
  2: 'Delivered',
  3: 'Disputed',
  4: 'Settled',
  5: 'Refunded',
  6: 'Cancelled',
};

export function stateName(state: number): string {
  return JOB_STATE_NAMES[Number(state)] ?? String(state);
}

export type JobView = {
  id: number;
  state: string;
  stateCode: number;
  buyer: string;
  seller: string;
  arbiter: string;
  amount: bigint;
  termsHash: Hex;
  deliverableHash: Hex;
  disputeHash: Hex;
  responseHash: Hex;
  verdictHash: Hex;
  deliveryDeadline: number;
  reviewWindow: number;
  deliveredAt: number;
  disputedAt: number;
  respondedAt: number;
  buyerOfferBps: number;
  sellerAskBps: number;
  platformFeeBps: number;
  arbitrationFeeBps: number;
  protocolCutBps: number;
};

export function normalizeJob(id: number, job: Job): JobView {
  return {
    id,
    state: stateName(Number(job.state)),
    stateCode: Number(job.state),
    buyer: job.buyer,
    seller: job.seller,
    arbiter: job.arbiter,
    amount: BigInt(job.amount),
    termsHash: bufferToHex(job.terms_hash),
    deliverableHash: bufferToHex(job.deliverable_hash),
    disputeHash: bufferToHex(job.dispute_hash),
    responseHash: bufferToHex(job.response_hash),
    verdictHash: bufferToHex(job.verdict_hash),
    deliveryDeadline: Number(job.delivery_deadline),
    reviewWindow: Number(job.review_window),
    deliveredAt: Number(job.delivered_at),
    disputedAt: Number(job.disputed_at),
    respondedAt: Number(job.responded_at),
    buyerOfferBps: Number(job.buyer_offer_bps),
    sellerAskBps: Number(job.seller_ask_bps),
    platformFeeBps: Number(job.platform_fee_bps),
    arbitrationFeeBps: Number(job.arbitration_fee_bps),
    protocolCutBps: Number(job.protocol_cut_bps),
  };
}

export type SentInfo = { hash: string; ledger: number | null };

export type VerdictInput = {
  jobId: number;
  sellerAwardBps: number;
  evidenceHash: Hex;
  rationaleHash: Hex;
  issuedAt: number;
  validUntil: number;
};

export function verdictStruct(v: VerdictInput): Verdict {
  return {
    job_id: BigInt(v.jobId),
    seller_award_bps: v.sellerAwardBps,
    evidence_hash: hexToBuffer(v.evidenceHash),
    rationale_hash: hexToBuffer(v.rationaleHash),
    issued_at: BigInt(v.issuedAt),
    valid_until: BigInt(v.validUntil),
  };
}

/// Thin typed wrapper around the generated contract client.
export class Escrow {
  readonly server: rpc.Server;
  readonly readClient: EscrowClient;

  constructor(readonly cfg: Config) {
    this.server = new rpc.Server(cfg.rpcUrl);
    this.readClient = new EscrowClient({
      contractId: cfg.contractId,
      networkPassphrase: cfg.networkPassphrase,
      rpcUrl: cfg.rpcUrl,
      publicKey: cfg.buyer.publicKey(),
    });
  }

  clientFor(keypair: Keypair): EscrowClient {
    const signer = basicNodeSigner(keypair, this.cfg.networkPassphrase);
    return new EscrowClient({
      contractId: this.cfg.contractId,
      networkPassphrase: this.cfg.networkPassphrase,
      rpcUrl: this.cfg.rpcUrl,
      publicKey: keypair.publicKey(),
      signTransaction: signer.signTransaction,
      signAuthEntry: signer.signAuthEntry,
    });
  }

  private async read<T>(build: (c: EscrowClient) => Promise<AssembledTransaction<T>>): Promise<T> {
    const tx = await build(this.readClient);
    return tx.result;
  }

  private async readResult<T>(build: (c: EscrowClient) => Promise<AssembledTransaction<ContractResult<T>>>): Promise<T> {
    const result = await this.read(build);
    if (result.isErr()) throw new ContractError(String((result.unwrapErr() as { message?: string }).message ?? result.unwrapErr()));
    return result.unwrap();
  }

  private async send<T>(
    keypair: Keypair,
    method: string,
    build: (c: EscrowClient) => Promise<AssembledTransaction<ContractResult<T>>>,
  ): Promise<{ value: T } & SentInfo> {
    const client = this.clientFor(keypair);
    let tx: AssembledTransaction<ContractResult<T>>;
    try {
      tx = await build(client);
    } catch (e) {
      throw new ContractError(`${method}: ${e instanceof Error ? e.message : String(e)}`);
    }
    const sent = await tx.signAndSend();
    const hash = sent.sendTransactionResponse?.hash ?? (sent.assembled.built ? Buffer.from(sent.assembled.built.hash()).toString('hex') : '');
    const got = sent.getTransactionResponse;
    if (got && got.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new ContractError(`${method}: transaction ${hash} failed on chain (status ${got.status})`);
    }
    const ledger = got && got.status === rpc.Api.GetTransactionStatus.SUCCESS ? got.ledger : null;
    const result = sent.result;
    if (result.isErr()) {
      throw new ContractError(`${method}: ${String((result.unwrapErr() as { message?: string }).message ?? result.unwrapErr())}`);
    }
    return { value: result.unwrap(), hash, ledger };
  }

  // ------------------------------------------------------------------ reads

  async getConfig(): Promise<EscrowConfig> {
    return this.readResult((c) => c.get_config());
  }

  async version(): Promise<string> {
    return this.read((c) => c.version());
  }

  async nextJobId(): Promise<number> {
    return Number(await this.readResult((c) => c.next_job_id()));
  }

  async getJob(jobId: number): Promise<JobView> {
    const raw = await this.readResult((c) => c.get_job({ job_id: BigInt(jobId) }));
    return normalizeJob(jobId, raw);
  }

  async jobExtras(jobId: number): Promise<JobExtras> {
    return this.readResult((c) => c.job_extras({ job_id: BigInt(jobId) }));
  }

  async getCredits(account: string): Promise<bigint> {
    return BigInt(await this.read((c) => c.get_credits({ account })));
  }

  async arbitrationFee(jobId: number): Promise<bigint> {
    return BigInt(await this.readResult((c) => c.arbitration_fee({ job_id: BigInt(jobId) })));
  }

  async disputeBond(jobId: number): Promise<bigint> {
    return BigInt(await this.readResult((c) => c.dispute_bond({ job_id: BigInt(jobId) })));
  }

  async awardBounds(jobId: number): Promise<AwardBounds> {
    const b = await this.readResult((c) => c.award_bounds({ job_id: BigInt(jobId) }));
    return { low_bps: Number(b.low_bps), high_bps: Number(b.high_bps) };
  }

  async evidenceClosedAt(jobId: number): Promise<number> {
    return Number(await this.readResult((c) => c.evidence_closed_at({ job_id: BigInt(jobId) })));
  }

  async deliverableUri(jobId: number): Promise<string | null> {
    const uri = await this.read((c) => c.deliverable_uri({ job_id: BigInt(jobId) }));
    return uri ?? null;
  }

  async verdictDigest(v: VerdictInput): Promise<Hex> {
    const digest = await this.read((c) => c.verdict_digest({ verdict: verdictStruct(v) }));
    return bufferToHex(digest);
  }

  async settlementPreview(amount: bigint, bond: bigint, fee: bigint, sellerAwardBps: number): Promise<DisputeSettlement> {
    const s = await this.readResult((c) =>
      c.dispute_settlement({ amount, bond, fee, seller_award_bps: sellerAwardBps }),
    );
    return {
      bond_to_seller: BigInt(s.bond_to_seller),
      buyer_amount: BigInt(s.buyer_amount),
      seller_amount: BigInt(s.seller_amount),
    };
  }

  async getArbiterListing(arbiter: string): Promise<ArbiterListing | null> {
    const listing = await this.read((c) => c.get_arbiter_listing({ arbiter }));
    return listing ?? null;
  }

  /// USDC SAC balance through a read-only simulation.
  async balanceOf(account: string): Promise<bigint> {
    const server = this.server;
    const source = this.cfg.buyer.publicKey();
    const accountInfo = await server.getAccount(source);
    const tx = new TransactionBuilder(accountInfo, { fee: '100', networkPassphrase: this.cfg.networkPassphrase })
      .addOperation(new Contract(this.cfg.usdcSacId).call('balance', new Address(account).toScVal()))
      .setTimeout(30)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
      const text = JSON.stringify((sim as { error?: unknown }).error ?? sim);
      // A Stellar account with no trustline for the asset holds a zero balance;
      // the token contract reports that as "balance entry missing" (error #13).
      if (/#13\b/.test(text) || /trustline/i.test(text)) return 0n;
      throw new Error(`balance read failed for ${account}: ${text}`);
    }
    return BigInt(scValToNative(sim.result.retval));
  }

  /// Transfer USDC from `kp` to another account. Used by the Testnet faucet to
  /// give a new browser owner account a small USDC balance.
  async transferUsdc(kp: Keypair, to: string, amount: bigint): Promise<SentInfo> {
    const server = this.server;
    const source = await server.getAccount(kp.publicKey());
    const tx = new TransactionBuilder(source, { fee: '1000000', networkPassphrase: this.cfg.networkPassphrase })
      .addOperation(
        new Contract(this.cfg.usdcSacId).call(
          'transfer',
          new Address(kp.publicKey()).toScVal(),
          new Address(to).toScVal(),
          nativeToScVal(amount, { type: 'i128' }),
        ),
      )
      .setTimeout(60)
      .build();
    const prepared = await server.prepareTransaction(tx);
    prepared.sign(kp);
    const sent = await server.sendTransaction(prepared);
    if (sent.status !== 'PENDING' && sent.status !== 'DUPLICATE') {
      throw new Error(`USDC transfer was not accepted (status ${sent.status}): ${JSON.stringify(sent.errorResult ?? '').slice(0, 300)}`);
    }
    for (let i = 0; i < 30; i += 1) {
      const got = await server.getTransaction(sent.hash);
      if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) return { hash: sent.hash, ledger: got.ledger ?? null };
      if (got.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error(`USDC transfer ${sent.hash} failed on chain`);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error(`USDC transfer ${sent.hash} was not confirmed in time`);
  }

  // ------------------------------------------------------------------ writes

  async createJob(
    kp: Keypair,
    args: { seller: string; amount: bigint; termsHash: Hex; deliveryDeadline: number; reviewWindow: number },
  ): Promise<{ value: number } & SentInfo> {
    const r = await this.send(kp, 'create_job', (c) =>
      c.create_job({
        buyer: kp.publicKey(),
        seller: args.seller,
        amount: args.amount,
        terms_hash: hexToBuffer(args.termsHash),
        delivery_deadline: BigInt(args.deliveryDeadline),
        review_window: BigInt(args.reviewWindow),
      }),
    );
    return { ...r, value: Number(r.value) };
  }

  async createJobWithArbiter(
    kp: Keypair,
    args: {
      seller: string;
      amount: bigint;
      termsHash: Hex;
      deliveryDeadline: number;
      reviewWindow: number;
      chosenArbiter: string;
    },
  ): Promise<{ value: number } & SentInfo> {
    const r = await this.send(kp, 'create_job_with_arbiter', (c) =>
      c.create_job_with_arbiter({
        buyer: kp.publicKey(),
        seller: args.seller,
        amount: args.amount,
        terms_hash: hexToBuffer(args.termsHash),
        delivery_deadline: BigInt(args.deliveryDeadline),
        review_window: BigInt(args.reviewWindow),
        chosen_arbiter: args.chosenArbiter,
      }),
    );
    return { ...r, value: Number(r.value) };
  }

  async createJobWithReferrer(
    kp: Keypair,
    args: {
      seller: string;
      amount: bigint;
      termsHash: Hex;
      deliveryDeadline: number;
      reviewWindow: number;
      chosenArbiter: string | null;
      referrer: string;
    },
  ): Promise<{ value: number } & SentInfo> {
    const r = await this.send(kp, 'create_job_with_referrer', (c) =>
      c.create_job_with_referrer({
        buyer: kp.publicKey(),
        seller: args.seller,
        amount: args.amount,
        terms_hash: hexToBuffer(args.termsHash),
        delivery_deadline: BigInt(args.deliveryDeadline),
        review_window: BigInt(args.reviewWindow),
        chosen_arbiter: args.chosenArbiter ?? undefined,
        referrer: args.referrer,
      }),
    );
    return { ...r, value: Number(r.value) };
  }

  async fund(kp: Keypair, jobId: number): Promise<SentInfo> {
    return this.send(kp, 'fund', (c) => c.fund({ job_id: BigInt(jobId), buyer: kp.publicKey() }));
  }

  async deliver(kp: Keypair, jobId: number, deliverableHash: Hex, uri: string): Promise<SentInfo> {
    return this.send(kp, 'deliver', (c) =>
      c.deliver({
        job_id: BigInt(jobId),
        seller: kp.publicKey(),
        deliverable_hash: hexToBuffer(deliverableHash),
        uri,
      }),
    );
  }

  async accept(kp: Keypair, jobId: number): Promise<SentInfo> {
    return this.send(kp, 'accept', (c) => c.accept({ job_id: BigInt(jobId), buyer: kp.publicKey() }));
  }

  async dispute(kp: Keypair, jobId: number, disputeHash: Hex, buyerOfferBps: number): Promise<SentInfo> {
    return this.send(kp, 'dispute', (c) =>
      c.dispute({
        job_id: BigInt(jobId),
        buyer: kp.publicKey(),
        dispute_hash: hexToBuffer(disputeHash),
        buyer_offer_bps: buyerOfferBps,
      }),
    );
  }

  async respond(kp: Keypair, jobId: number, responseHash: Hex, sellerAskBps: number): Promise<SentInfo> {
    return this.send(kp, 'respond', (c) =>
      c.respond({
        job_id: BigInt(jobId),
        seller: kp.publicKey(),
        response_hash: hexToBuffer(responseHash),
        seller_ask_bps: sellerAskBps,
      }),
    );
  }

  async resolve(kp: Keypair, jobId: number, verdict: VerdictInput): Promise<SentInfo> {
    return this.send(kp, 'resolve', (c) =>
      c.resolve({ job_id: BigInt(jobId), arbiter: kp.publicKey(), verdict: verdictStruct(verdict) }),
    );
  }

  async withdraw(kp: Keypair, account = kp.publicKey()): Promise<{ value: bigint } & SentInfo> {
    const r = await this.send(kp, 'withdraw', (c) => c.withdraw({ account }));
    return { ...r, value: BigInt(r.value) };
  }

  async refundExpired(kp: Keypair, jobId: number): Promise<SentInfo> {
    return this.send(kp, 'refund_expired', (c) => c.refund_expired({ job_id: BigInt(jobId) }));
  }

  async autoAccept(kp: Keypair, jobId: number): Promise<SentInfo> {
    return this.send(kp, 'auto_accept', (c) => c.auto_accept({ job_id: BigInt(jobId) }));
  }

  async settleLapsed(kp: Keypair, jobId: number): Promise<SentInfo> {
    return this.send(kp, 'settle_lapsed', (c) => c.settle_lapsed({ job_id: BigInt(jobId) }));
  }

  async listArbiter(kp: Keypair, feeBps: number, metadataUri: string): Promise<SentInfo> {
    return this.send(kp, 'list_arbiter', (c) =>
      c.list_arbiter({ arbiter: kp.publicKey(), fee_bps: feeBps, metadata_uri: metadataUri }),
    );
  }

  async delistArbiter(kp: Keypair): Promise<SentInfo> {
    return this.send(kp, 'delist_arbiter', (c) => c.delist_arbiter({ arbiter: kp.publicKey() }));
  }

  async setLimits(kp: Keypair, maxJobAmount: bigint, maxOpenValue: bigint): Promise<SentInfo> {
    return this.send(kp, 'set_limits', (c) => c.set_limits({ max_job_amount: maxJobAmount, max_open_value: maxOpenValue }));
  }

  async setFees(kp: Keypair, platformFeeBps: number, arbitrationFeeBps: number): Promise<SentInfo> {
    return this.send(kp, 'set_fees', (c) => c.set_fees({ platform_fee_bps: platformFeeBps, arbitration_fee_bps: arbitrationFeeBps }));
  }

  async setArbitrationFeeFloor(kp: Keypair, floor: bigint): Promise<SentInfo> {
    return this.send(kp, 'set_arbitration_fee_floor', (c) => c.set_arbitration_fee_floor({ floor }));
  }

  async setProtocolCut(kp: Keypair, bps: number): Promise<SentInfo> {
    return this.send(kp, 'set_protocol_cut', (c) => c.set_protocol_cut({ protocol_cut_bps: bps }));
  }

  async setReferralShare(kp: Keypair, bps: number): Promise<SentInfo> {
    return this.send(kp, 'set_referral_share', (c) => c.set_referral_share({ referral_share_bps: bps }));
  }

  async setNewJobsPaused(kp: Keypair, paused: boolean): Promise<SentInfo> {
    return this.send(kp, 'set_new_jobs_paused', (c) => c.set_new_jobs_paused({ paused }));
  }

  async setArbiter(kp: Keypair, newArbiter: string): Promise<SentInfo> {
    return this.send(kp, 'set_arbiter', (c) => c.set_arbiter({ new_arbiter: newArbiter }));
  }

  async setTreasury(kp: Keypair, newTreasury: string): Promise<SentInfo> {
    return this.send(kp, 'set_treasury', (c) => c.set_treasury({ new_treasury: newTreasury }));
  }
}

export { JobState };
