import { Buffer } from "buffer";
import { Address } from "@stellar/stellar-sdk";
import {
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  Result,
  Spec as ContractSpec,
} from "@stellar/stellar-sdk/contract";
import type {
  u32,
  i32,
  u64,
  i64,
  u128,
  i128,
  u256,
  i256,
  Option,
  Timepoint,
  Duration,
} from "@stellar/stellar-sdk/contract";
export * from "@stellar/stellar-sdk";
export * as contract from "@stellar/stellar-sdk/contract";
export * as rpc from "@stellar/stellar-sdk/rpc";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CBGGJLS5H2O2BIVTV6DPTZGR7B2WRQK56KZGPLK65LO7NOBPCSSPRR27",
  }
} as const


/**
 * Fixed addresses of the deployment: the payment token and the escrow this
 * mandate may open jobs in.
 */
export interface Config {
  escrow: string;
  token: string;
}


/**
 * The authority a principal gives one agent key.
 * 
 * The principal deposits `total_budget` into this contract. The agent may
 * spend it only through the escrow, only up to `per_job_cap` per job, only on
 * `allowed_seller` when one is set, only while `now <= expires_at`, and only
 * until the principal revokes the mandate. Unspent budget goes back to the
 * principal on revoke, on expiry, or when a new mandate replaces the old one.
 */
export interface Mandate {
  agent: string;
  allowed_seller: Option<string>;
  created_at: u64;
  expires_at: u64;
  per_job_cap: i128;
  principal: string;
  revoked: boolean;
  /**
 * Budget consumed: job amounts funded plus dispute bonds posted.
 */
spent: i128;
  total_budget: i128;
}





/**
 * Contract error codes. Missing account auth is a host error; every
 * validation, policy and state failure below returns one of these codes.
 */
export const Errors = {
  1: {message:"MandateExists"},
  2: {message:"MandateMissing"},
  3: {message:"NotPrincipal"},
  4: {message:"AgentIsPrincipal"},
  5: {message:"InvalidCap"},
  6: {message:"InvalidBudget"},
  7: {message:"CapAboveBudget"},
  8: {message:"ExpiryInPast"},
  9: {message:"MandateRevoked"},
  10: {message:"MandateExpired"},
  11: {message:"AmountInvalid"},
  12: {message:"AbovePerJobCap"},
  13: {message:"BudgetExceeded"},
  14: {message:"SellerNotAllowed"},
  15: {message:"ExpiryNotReached"},
  16: {message:"MathOverflow"},
  17: {message:"EscrowCallFailed"},
  18: {message:"EscrowRejected"}
}

export interface Client {
  /**
   * Construct and simulate a sweep transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Pull whatever the escrow has credited to the mandate (a refund, or the
   * buyer's share of a ruled dispute) and pay it to the principal. Works
   * after revoke, so no credit is stranded. Returns the amount swept.
   */
  sweep: ({principal, agent}: {principal: string, agent: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a revoke transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The principal ends the mandate now. Unspent budget goes back to the
   * principal and the agent key can no longer act. Credits the mandate has
   * in the escrow are not touched here; use `sweep` for them.
   */
  revoke: ({principal, agent}: {principal: string, agent: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a version transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Contract version, so an upgrade is visible on chain.
   */
  version: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a is_active transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * True while the mandate exists, is not revoked and has not expired.
   */
  is_active: ({agent}: {agent: string}, options?: MethodOptions) => Promise<AssembledTransaction<boolean>>

  /**
   * Construct and simulate a remaining transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Budget the agent can still spend: total budget minus spent. Zero when
   * no mandate exists.
   */
  remaining: ({agent}: {agent: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a create_job transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Create and fund a job as the mandate contract, inside the policy. The
   * agent pays nothing itself: the tokens come from the deposited budget.
   */
  create_job: ({agent, seller, amount, terms_hash, delivery_deadline, review_window}: {agent: string, seller: string, amount: i128, terms_hash: Buffer, delivery_deadline: u64, review_window: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a get_config transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_config: (options?: MethodOptions) => Promise<AssembledTransaction<Result<Config>>>

  /**
   * Construct and simulate a get_mandate transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The mandate for an agent key, revoked or not. `None` when none exists.
   */
  get_mandate: ({agent}: {agent: string}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Mandate>>>

  /**
   * Construct and simulate a set_mandate transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Give an agent key a bounded budget. The principal's tokens move into
   * this contract and stay under the rules below until spent or returned.
   */
  set_mandate: ({principal, agent, per_job_cap, total_budget, expires_at, allowed_seller}: {principal: string, agent: string, per_job_cap: i128, total_budget: i128, expires_at: u64, allowed_seller: Option<string>}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a close_expired transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * After the expiry anyone may close the mandate. Unspent budget goes back
   * to the principal.
   */
  close_expired: ({agent}: {agent: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a accept_delivery transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Accept a delivery as the mandate contract.
   */
  accept_delivery: ({agent, job_id}: {agent: string, job_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a dispute_delivery transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Dispute a delivery as the mandate contract. The 5% bond comes out of
   * the budget and counts against `spent`.
   */
  dispute_delivery: ({agent, job_id, dispute_hash, offer_bps}: {agent: string, job_id: u64, dispute_hash: Buffer, offer_bps: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {token, escrow}: {token: string, escrow: string},
    /** Options for initializing a Client as well as for calling a method, with extras specific to deploying. */
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        /** The hash of the Wasm blob, which must already be installed on-chain. */
        wasmHash: Buffer | string;
        /** Salt used to generate the contract's ID. Passed through to {@link Operation.createCustomContract}. Default: random. */
        salt?: Buffer | Uint8Array;
        /** The format used to decode `wasmHash`, if it's provided as a string. */
        format?: "hex" | "base64";
      }
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy({token, escrow}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAQAAAGJGaXhlZCBhZGRyZXNzZXMgb2YgdGhlIGRlcGxveW1lbnQ6IHRoZSBwYXltZW50IHRva2VuIGFuZCB0aGUgZXNjcm93IHRoaXMKbWFuZGF0ZSBtYXkgb3BlbiBqb2JzIGluLgAAAAAAAAAAAAZDb25maWcAAAAAAAIAAAAAAAAABmVzY3JvdwAAAAAAEwAAAAAAAAAFdG9rZW4AAAAAAAAT",
        "AAAAAQAAAaNUaGUgYXV0aG9yaXR5IGEgcHJpbmNpcGFsIGdpdmVzIG9uZSBhZ2VudCBrZXkuCgpUaGUgcHJpbmNpcGFsIGRlcG9zaXRzIGB0b3RhbF9idWRnZXRgIGludG8gdGhpcyBjb250cmFjdC4gVGhlIGFnZW50IG1heQpzcGVuZCBpdCBvbmx5IHRocm91Z2ggdGhlIGVzY3Jvdywgb25seSB1cCB0byBgcGVyX2pvYl9jYXBgIHBlciBqb2IsIG9ubHkgb24KYGFsbG93ZWRfc2VsbGVyYCB3aGVuIG9uZSBpcyBzZXQsIG9ubHkgd2hpbGUgYG5vdyA8PSBleHBpcmVzX2F0YCwgYW5kIG9ubHkKdW50aWwgdGhlIHByaW5jaXBhbCByZXZva2VzIHRoZSBtYW5kYXRlLiBVbnNwZW50IGJ1ZGdldCBnb2VzIGJhY2sgdG8gdGhlCnByaW5jaXBhbCBvbiByZXZva2UsIG9uIGV4cGlyeSwgb3Igd2hlbiBhIG5ldyBtYW5kYXRlIHJlcGxhY2VzIHRoZSBvbGQgb25lLgAAAAAAAAAAB01hbmRhdGUAAAAACQAAAAAAAAAFYWdlbnQAAAAAAAATAAAAAAAAAA5hbGxvd2VkX3NlbGxlcgAAAAAD6AAAABMAAAAAAAAACmNyZWF0ZWRfYXQAAAAAAAYAAAAAAAAACmV4cGlyZXNfYXQAAAAAAAYAAAAAAAAAC3Blcl9qb2JfY2FwAAAAAAsAAAAAAAAACXByaW5jaXBhbAAAAAAAABMAAAAAAAAAB3Jldm9rZWQAAAAAAQAAAD5CdWRnZXQgY29uc3VtZWQ6IGpvYiBhbW91bnRzIGZ1bmRlZCBwbHVzIGRpc3B1dGUgYm9uZHMgcG9zdGVkLgAAAAAABXNwZW50AAAAAAAACwAAAAAAAAAMdG90YWxfYnVkZ2V0AAAACw==",
        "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",
        "AAAAAAAAAAAAAAAKZ2V0X2NvbmZpZwAAAAAAAAAAAAEAAAPpAAAH0AAAAAZDb25maWcAAAAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAEZUaGUgbWFuZGF0ZSBmb3IgYW4gYWdlbnQga2V5LCByZXZva2VkIG9yIG5vdC4gYE5vbmVgIHdoZW4gbm9uZSBleGlzdHMuAAAAAAALZ2V0X21hbmRhdGUAAAAAAQAAAAAAAAAFYWdlbnQAAAAAAAATAAAAAQAAA+gAAAfQAAAAB01hbmRhdGUA",
        "AAAAAAAAAIpHaXZlIGFuIGFnZW50IGtleSBhIGJvdW5kZWQgYnVkZ2V0LiBUaGUgcHJpbmNpcGFsJ3MgdG9rZW5zIG1vdmUgaW50bwp0aGlzIGNvbnRyYWN0IGFuZCBzdGF5IHVuZGVyIHRoZSBydWxlcyBiZWxvdyB1bnRpbCBzcGVudCBvciByZXR1cm5lZC4AAAAAAAtzZXRfbWFuZGF0ZQAAAAAGAAAAAAAAAAlwcmluY2lwYWwAAAAAAAATAAAAAAAAAAVhZ2VudAAAAAAAABMAAAAAAAAAC3Blcl9qb2JfY2FwAAAAAAsAAAAAAAAADHRvdGFsX2J1ZGdldAAAAAsAAAAAAAAACmV4cGlyZXNfYXQAAAAAAAYAAAAAAAAADmFsbG93ZWRfc2VsbGVyAAAAAAPoAAAAEwAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAACJQaW4gdGhlIHRva2VuIGFuZCB0aGUgZXNjcm93IG9uY2UuAAAAAAANX19jb25zdHJ1Y3RvcgAAAAAAAAIAAAAAAAAABXRva2VuAAAAAAAAEwAAAAAAAAAGZXNjcm93AAAAAAATAAAAAQAAA+kAAAACAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAAFlBZnRlciB0aGUgZXhwaXJ5IGFueW9uZSBtYXkgY2xvc2UgdGhlIG1hbmRhdGUuIFVuc3BlbnQgYnVkZ2V0IGdvZXMgYmFjawp0byB0aGUgcHJpbmNpcGFsLgAAAAAAAA1jbG9zZV9leHBpcmVkAAAAAAAAAQAAAAAAAAAFYWdlbnQAAAAAAAATAAAAAQAAA+kAAAALAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAACpBY2NlcHQgYSBkZWxpdmVyeSBhcyB0aGUgbWFuZGF0ZSBjb250cmFjdC4AAAAAAA9hY2NlcHRfZGVsaXZlcnkAAAAAAgAAAAAAAAAFYWdlbnQAAAAAAAATAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAGtEaXNwdXRlIGEgZGVsaXZlcnkgYXMgdGhlIG1hbmRhdGUgY29udHJhY3QuIFRoZSA1JSBib25kIGNvbWVzIG91dCBvZgp0aGUgYnVkZ2V0IGFuZCBjb3VudHMgYWdhaW5zdCBgc3BlbnRgLgAAAAAQZGlzcHV0ZV9kZWxpdmVyeQAAAAQAAAAAAAAABWFnZW50AAAAAAAAEwAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAAAAAAxkaXNwdXRlX2hhc2gAAAPuAAAAIAAAAAAAAAAJb2ZmZXJfYnBzAAAAAAAABAAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAABAAAAIhDb250cmFjdCBlcnJvciBjb2Rlcy4gTWlzc2luZyBhY2NvdW50IGF1dGggaXMgYSBob3N0IGVycm9yOyBldmVyeQp2YWxpZGF0aW9uLCBwb2xpY3kgYW5kIHN0YXRlIGZhaWx1cmUgYmVsb3cgcmV0dXJucyBvbmUgb2YgdGhlc2UgY29kZXMuAAAAAAAAAAVFcnJvcgAAAAAAABIAAAAAAAAADU1hbmRhdGVFeGlzdHMAAAAAAAABAAAAAAAAAA5NYW5kYXRlTWlzc2luZwAAAAAAAgAAAAAAAAAMTm90UHJpbmNpcGFsAAAAAwAAAAAAAAAQQWdlbnRJc1ByaW5jaXBhbAAAAAQAAAAAAAAACkludmFsaWRDYXAAAAAAAAUAAAAAAAAADUludmFsaWRCdWRnZXQAAAAAAAAGAAAAAAAAAA5DYXBBYm92ZUJ1ZGdldAAAAAAABwAAAAAAAAAMRXhwaXJ5SW5QYXN0AAAACAAAAAAAAAAOTWFuZGF0ZVJldm9rZWQAAAAAAAkAAAAAAAAADk1hbmRhdGVFeHBpcmVkAAAAAAAKAAAAAAAAAA1BbW91bnRJbnZhbGlkAAAAAAAACwAAAAAAAAAOQWJvdmVQZXJKb2JDYXAAAAAAAAwAAAAAAAAADkJ1ZGdldEV4Y2VlZGVkAAAAAAANAAAAAAAAABBTZWxsZXJOb3RBbGxvd2VkAAAADgAAAAAAAAAQRXhwaXJ5Tm90UmVhY2hlZAAAAA8AAAAAAAAADE1hdGhPdmVyZmxvdwAAABAAAAAAAAAAEEVzY3Jvd0NhbGxGYWlsZWQAAAARAAAAAAAAAA5Fc2Nyb3dSZWplY3RlZAAAAAAAEg==" ]),
      options
    )
  }
  public readonly fromJSON = {
    sweep: this.txFromJSON<Result<i128>>,
        revoke: this.txFromJSON<Result<i128>>,
        version: this.txFromJSON<string>,
        is_active: this.txFromJSON<boolean>,
        remaining: this.txFromJSON<i128>,
        create_job: this.txFromJSON<Result<u64>>,
        get_config: this.txFromJSON<Result<Config>>,
        get_mandate: this.txFromJSON<Option<Mandate>>,
        set_mandate: this.txFromJSON<Result<void>>,
        close_expired: this.txFromJSON<Result<i128>>,
        accept_delivery: this.txFromJSON<Result<void>>,
        dispute_delivery: this.txFromJSON<Result<void>>
  }
}