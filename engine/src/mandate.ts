import { Keypair, rpc } from '@stellar/stellar-sdk';
import {
  basicNodeSigner,
  type AssembledTransaction,
  type Result as ContractResult,
} from '@stellar/stellar-sdk/contract';

import {
  Client as MandateClient,
  Errors as MandateErrors,
  type Config as MandateConfig,
  type Mandate as MandateRaw,
} from './mandate-bindings.js';
import { hexToBuffer, type Hex } from './canonical.js';
import type { Config } from './config.js';

/// A refusal or failure from the agent mandate contract, carrying the contract
/// error code when one can be read from the message.
export class MandateError extends Error {
  override readonly name = 'MandateError';
  readonly code: number | null;
  constructor(message: string) {
    const m = /#(\d+)/.exec(message) ?? /Error\(Contract,\s*(\d+)\)/.exec(message);
    const code = m ? Number(m[1]) : null;
    const known = code !== null ? (MandateErrors as Record<number, { message: string }>)[code]?.message : undefined;
    super(known ? `${known} (#${code}): ${message}` : message);
    this.code = code;
  }
}

export type MandateView = {
  principal: string;
  agent: string;
  allowedSeller: string | null;
  perJobCap: bigint;
  perDayCap: bigint;
  totalBudget: bigint;
  spent: bigint;
  daySpent: bigint;
  dayStartedAt: number;
  createdAt: number;
  expiresAt: number;
  revoked: boolean;
};

export function normalizeMandate(m: MandateRaw): MandateView {
  return {
    principal: m.principal,
    agent: m.agent,
    allowedSeller: m.allowed_seller ?? null,
    perJobCap: BigInt(m.per_job_cap),
    perDayCap: BigInt(m.per_day_cap),
    totalBudget: BigInt(m.total_budget),
    spent: BigInt(m.spent),
    daySpent: BigInt(m.day_spent),
    dayStartedAt: Number(m.day_started_at),
    createdAt: Number(m.created_at),
    expiresAt: Number(m.expires_at),
    revoked: Boolean(m.revoked),
  };
}

/// The mandate deployment and the delegated agent key. The agent key is its
/// own Stellar account and holds no USDC: it can only spend through the
/// mandate contract, inside the on-chain policy.
export type MandateRuntime = { contractId: string; agent: Keypair };

export function loadMandateConfig(): MandateRuntime {
  const contractId = process.env.MANDATE_CONTRACT_ID?.trim();
  if (!contractId || !/^C[A-Z2-7]{55}$/.test(contractId)) {
    throw new Error('MANDATE_CONTRACT_ID must be a C... contract StrKey (set it in engine/.env)');
  }
  const secret = process.env.AGENT_SECRET?.trim();
  if (!secret) {
    throw new Error('missing required env var AGENT_SECRET (copy engine/.env.example to engine/.env and fill it in)');
  }
  let agent: Keypair;
  try {
    agent = Keypair.fromSecret(secret);
  } catch {
    // Never echo the value: it is a secret key.
    throw new Error('AGENT_SECRET is not a valid Stellar secret key');
  }
  return { contractId, agent };
}

export type SentInfo = { hash: string; ledger: number | null };

/// The simulation keeps the host error text (`HostError: Error(Contract, #12)`)
/// even when the client's own error message comes back empty.
function simulationError(tx: AssembledTransaction<unknown>): string | null {
  const sim = (tx as { simulation?: { error?: unknown } }).simulation;
  return sim && typeof sim.error === 'string' && sim.error ? sim.error : null;
}

function resultErrorMessage(result: ContractResult<unknown>, tx: AssembledTransaction<unknown>): string {
  const fromSim = simulationError(tx);
  if (fromSim) return fromSim;
  const err = result.isErr() ? result.unwrapErr() : null;
  return String((err as { message?: string } | null)?.message ?? err ?? '');
}

export type SimulateResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: number | null; message: string };

/// Thin typed wrapper around the generated client for the mandate contract.
export class Mandate {
  readonly server: rpc.Server;
  readonly readClient: MandateClient;

  constructor(
    readonly cfg: Config,
    readonly rt: MandateRuntime,
  ) {
    this.server = new rpc.Server(cfg.rpcUrl);
    this.readClient = new MandateClient({
      contractId: rt.contractId,
      networkPassphrase: cfg.networkPassphrase,
      rpcUrl: cfg.rpcUrl,
      publicKey: cfg.buyer.publicKey(),
    });
  }

  clientFor(keypair: Keypair): MandateClient {
    const signer = basicNodeSigner(keypair, this.cfg.networkPassphrase);
    return new MandateClient({
      contractId: this.rt.contractId,
      networkPassphrase: this.cfg.networkPassphrase,
      rpcUrl: this.cfg.rpcUrl,
      publicKey: keypair.publicKey(),
      signTransaction: signer.signTransaction,
      signAuthEntry: signer.signAuthEntry,
    });
  }

  private async read<T>(build: (c: MandateClient) => Promise<AssembledTransaction<T>>): Promise<T> {
    const tx = await build(this.readClient);
    return tx.result;
  }

  private async readResult<T>(build: (c: MandateClient) => Promise<AssembledTransaction<ContractResult<T>>>): Promise<T> {
    const tx = await build(this.readClient);
    const result = tx.result;
    if (result.isErr()) throw new MandateError(resultErrorMessage(result, tx));
    return result.unwrap();
  }

  private async send<T>(
    keypair: Keypair,
    method: string,
    build: (c: MandateClient) => Promise<AssembledTransaction<ContractResult<T>>>,
  ): Promise<{ value: T } & SentInfo> {
    const client = this.clientFor(keypair);
    let tx: AssembledTransaction<ContractResult<T>>;
    try {
      tx = await build(client);
    } catch (e) {
      throw new MandateError(`${method}: ${e instanceof Error ? e.message : String(e)}`);
    }
    const sent = await tx.signAndSend();
    const hash = sent.sendTransactionResponse?.hash ?? (sent.assembled.built ? Buffer.from(sent.assembled.built.hash()).toString('hex') : '');
    const got = sent.getTransactionResponse;
    if (got && got.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new MandateError(`${method}: transaction ${hash} failed on chain (status ${got.status})`);
    }
    const ledger = got && got.status === rpc.Api.GetTransactionStatus.SUCCESS ? got.ledger : null;
    const result = sent.result;
    if (result.isErr()) {
      throw new MandateError(`${method}: ${resultErrorMessage(result, tx)}`);
    }
    return { value: result.unwrap(), hash, ledger };
  }

  /// Simulate a call as `keypair` without sending it. Used to show that the
  /// contract refuses a call that breaks the policy: nothing is signed, no fee
  /// is paid, and the mandate is unchanged.
  async simulate<T>(
    keypair: Keypair,
    method: string,
    build: (c: MandateClient) => Promise<AssembledTransaction<ContractResult<T>>>,
  ): Promise<SimulateResult<T>> {
    try {
      const tx = await build(this.clientFor(keypair));
      const result = tx.result;
      if (result.isErr()) {
        const err = new MandateError(`${method}: ${resultErrorMessage(result, tx)}`);
        return { ok: false, code: err.code, message: err.message };
      }
      return { ok: true, value: result.unwrap() };
    } catch (e) {
      const err = e instanceof MandateError ? e : new MandateError(`${method}: ${e instanceof Error ? e.message : String(e)}`);
      return { ok: false, code: err.code, message: err.message };
    }
  }

  // ------------------------------------------------------------------ reads

  async getConfig(): Promise<MandateConfig> {
    return this.readResult((c) => c.get_config());
  }

  async version(): Promise<string> {
    return this.read((c) => c.version());
  }

  async getMandate(agent: string): Promise<MandateView | null> {
    const raw = await this.read((c) => c.get_mandate({ agent }));
    return raw ? normalizeMandate(raw) : null;
  }

  async remaining(agent: string): Promise<bigint> {
    return BigInt(await this.read((c) => c.remaining({ agent })));
  }

  async remainingToday(agent: string): Promise<bigint> {
    return BigInt(await this.read((c) => c.remaining_today({ agent })));
  }

  async isActive(agent: string): Promise<boolean> {
    return Boolean(await this.read((c) => c.is_active({ agent })));
  }

  // ------------------------------------------------------------------ writes

  async setMandate(
    principal: Keypair,
    args: {
      agent: string;
      perJobCap: bigint;
      perDayCap: bigint;
      totalBudget: bigint;
      expiresAt: number;
      allowedSeller: string | null;
    },
  ): Promise<SentInfo> {
    return this.send(principal, 'set_mandate', (c) =>
      c.set_mandate({
        principal: principal.publicKey(),
        agent: args.agent,
        per_job_cap: args.perJobCap,
        per_day_cap: args.perDayCap,
        total_budget: args.totalBudget,
        expires_at: BigInt(args.expiresAt),
        allowed_seller: args.allowedSeller ?? undefined,
      }),
    );
  }

  async revoke(principal: Keypair, agent: string): Promise<{ value: bigint } & SentInfo> {
    const r = await this.send(principal, 'revoke', (c) => c.revoke({ principal: principal.publicKey(), agent }));
    return { ...r, value: BigInt(r.value) };
  }

  async sweep(principal: Keypair, agent: string): Promise<{ value: bigint } & SentInfo> {
    const r = await this.send(principal, 'sweep', (c) => c.sweep({ principal: principal.publicKey(), agent }));
    return { ...r, value: BigInt(r.value) };
  }

  async closeExpired(anyone: Keypair, agent: string): Promise<{ value: bigint } & SentInfo> {
    const r = await this.send(anyone, 'close_expired', (c) => c.close_expired({ agent }));
    return { ...r, value: BigInt(r.value) };
  }

  async createJob(
    agent: Keypair,
    args: { seller: string; amount: bigint; termsHash: Hex; deliveryDeadline: number; reviewWindow: number },
  ): Promise<{ value: number } & SentInfo> {
    const r = await this.send(agent, 'create_job', (c) =>
      c.create_job({
        agent: agent.publicKey(),
        seller: args.seller,
        amount: args.amount,
        terms_hash: hexToBuffer(args.termsHash),
        delivery_deadline: BigInt(args.deliveryDeadline),
        review_window: BigInt(args.reviewWindow),
      }),
    );
    return { ...r, value: Number(r.value) };
  }

  async acceptDelivery(agent: Keypair, jobId: number): Promise<SentInfo> {
    return this.send(agent, 'accept_delivery', (c) => c.accept_delivery({ agent: agent.publicKey(), job_id: BigInt(jobId) }));
  }

  async disputeDelivery(agent: Keypair, jobId: number, disputeHash: Hex, offerBps: number): Promise<SentInfo> {
    return this.send(agent, 'dispute_delivery', (c) =>
      c.dispute_delivery({
        agent: agent.publicKey(),
        job_id: BigInt(jobId),
        dispute_hash: hexToBuffer(disputeHash),
        offer_bps: offerBps,
      }),
    );
  }

  /// Pay the approved seller directly from the budget, for per-call payments
  /// such as an HTTP 402 (x402-style) paid endpoint. Same limits as a job.
  async paySeller(agent: Keypair, seller: string, amount: bigint, memo: Hex): Promise<SentInfo> {
    return this.send(agent, 'pay_seller', (c) =>
      c.pay_seller({
        agent: agent.publicKey(),
        seller,
        amount,
        memo: hexToBuffer(memo),
      }),
    );
  }
}
