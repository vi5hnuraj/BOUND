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






export interface Job {
  amount: i128;
  arbiter: string;
  arbitration_fee_bps: u32;
  buyer: string;
  /**
 * The buyer's offer: the most it concedes the seller has earned.
 */
buyer_offer_bps: u32;
  deliverable_hash: Buffer;
  delivered_at: u64;
  delivery_deadline: u64;
  dispute_hash: Buffer;
  disputed_at: u64;
  platform_fee_bps: u32;
  protocol_cut_bps: u32;
  responded_at: u64;
  response_hash: Buffer;
  review_window: u64;
  seller: string;
  /**
 * The seller's ask: the least it will accept; 10000 until it responds.
 */
seller_ask_bps: u32;
  state: JobState;
  terms_hash: Buffer;
  verdict_hash: Buffer;
}


export interface Config {
  arbiter: string;
  arbitration_fee_bps: u32;
  arbitration_fee_floor: i128;
  max_job_amount: i128;
  max_open_value: i128;
  new_jobs_paused: boolean;
  open_value: i128;
  owner: string;
  platform_fee_bps: u32;
  protocol_cut_bps: u32;
  referral_share_bps: u32;
  token: string;
  treasury: string;
}


export interface Verdict {
  evidence_hash: Buffer;
  issued_at: u64;
  job_id: u64;
  rationale_hash: Buffer;
  seller_award_bps: u32;
  valid_until: u64;
}

export enum JobState {
  Created = 0,
  Funded = 1,
  Delivered = 2,
  Disputed = 3,
  Settled = 4,
  Refunded = 5,
  Cancelled = 6,
}



export interface JobExtras {
  arbitration_fee_floor: i128;
  referral_share_bps: u32;
  referrer: Option<string>;
}


export interface Milestone {
  amount: i128;
  delivery_deadline: u64;
  terms_hash: Buffer;
}





export interface AwardBounds {
  high_bps: u32;
  low_bps: u32;
}














export interface ArbiterListing {
  active: boolean;
  fee_bps: u32;
  metadata_uri: string;
}









export interface DisputeSettlement {
  bond_to_seller: i128;
  buyer_amount: i128;
  seller_amount: i128;
}









/**
 * Contract error codes. Missing account auth is a host error; every
 * validation and state failure below returns one of these codes.
 */
export const Errors = {
  1: {message:"NotInitialized"},
  2: {message:"FeeTooHigh"},
  3: {message:"InvalidSeller"},
  4: {message:"InvalidAmount"},
  5: {message:"AmountAboveCap"},
  6: {message:"DeadlineInPast"},
  7: {message:"InvalidReviewWindow"},
  8: {message:"ReviewWindowTooLong"},
  9: {message:"NewJobsPaused"},
  10: {message:"EscrowCapReached"},
  11: {message:"JobNotFound"},
  12: {message:"InvalidState"},
  13: {message:"OnlyBuyer"},
  14: {message:"OnlySeller"},
  15: {message:"OnlyArbiter"},
  16: {message:"DeadlinePassed"},
  17: {message:"DeliveryDeadlinePassed"},
  18: {message:"UriTooLong"},
  19: {message:"ReviewWindowClosed"},
  20: {message:"OfferTooHigh"},
  21: {message:"AskTooHigh"},
  22: {message:"AlreadyResponded"},
  23: {message:"ResponseWindowClosed"},
  24: {message:"ZeroResponseHash"},
  25: {message:"ArbiterNotListed"},
  26: {message:"PartyCannotJudge"},
  27: {message:"NotListed"},
  28: {message:"PartyCannotRefer"},
  29: {message:"BadMilestoneCount"},
  30: {message:"DeadlinesNotIncreasing"},
  31: {message:"ZeroPlanHash"},
  32: {message:"JobIdMismatch"},
  33: {message:"EvidenceNotPinned"},
  34: {message:"AwardTooHigh"},
  35: {message:"AwardOutsideOffers"},
  36: {message:"VerdictNotYetValid"},
  37: {message:"VerdictExpired"},
  38: {message:"SellerResponseWindowOpen"},
  39: {message:"VerdictPredatesSellerEvidence"},
  40: {message:"ArbitrationWindowLapsed"},
  41: {message:"ArbitrationWindowOpen"},
  42: {message:"NothingToWithdraw"},
  43: {message:"CapZero"},
  44: {message:"ProtocolCutTooHigh"},
  45: {message:"ReferralShareTooHigh"},
  46: {message:"FloorNegative"},
  47: {message:"MetadataTooLong"},
  48: {message:"MathOverflow"},
  49: {message:"ReviewWindowOpen"}
}

export interface Client {
  /**
   * Construct and simulate a fund transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Move the job amount from the buyer into contract custody.
   */
  fund: ({job_id, buyer}: {job_id: u64, buyer: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a accept transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Buyer accepts the delivery; the seller is credited minus the platform fee.
   */
  accept: ({job_id, buyer}: {job_id: u64, buyer: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a cancel transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Cancel an unfunded job.
   */
  cancel: ({job_id, buyer}: {job_id: u64, buyer: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a deliver transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Seller commits to the delivered work by hash and, optionally, says where
   * it lives. An empty `uri` records nothing; the hash alone still binds.
   */
  deliver: ({job_id, seller, deliverable_hash, uri}: {job_id: u64, seller: string, deliverable_hash: Buffer, uri: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a dispute transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Buyer disputes a delivery inside the review window and posts the dispute
   * bond. The claim bundle hash is pinned on-chain so the ruling references
   * fixed evidence.
   */
  dispute: ({job_id, buyer, dispute_hash, buyer_offer_bps}: {job_id: u64, buyer: string, dispute_hash: Buffer, buyer_offer_bps: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a get_job transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_job: ({job_id}: {job_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Job>>>

  /**
   * Construct and simulate a resolve transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Executes an arbiter verdict. Only the arbiter recorded for the job can
   * authorize it. The award must fall inside the parties' final offers, the
   * verdict must bind the pinned dispute hash, and the seller must have been
   * heard before the ruling was issued.
   */
  resolve: ({job_id, arbiter, verdict}: {job_id: u64, arbiter: string, verdict: Verdict}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a respond transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Seller pins the hash of its evidence bundle (proof the work was done
   * properly) inside the response window. One response per dispute.
   */
  respond: ({job_id, seller, response_hash, seller_ask_bps}: {job_id: u64, seller: string, response_hash: Buffer, seller_ask_bps: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a upgrade transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Owner-only contract upgrade. The owner key is the escrow's main trust
   * assumption today.
   */
  upgrade: ({new_wasm_hash}: {new_wasm_hash: Buffer}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a version transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Contract version, so an upgrade is visible on chain.
   */
  version: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a set_fees transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_fees: ({platform_fee_bps, arbitration_fee_bps}: {platform_fee_bps: u32, arbitration_fee_bps: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a withdraw transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Pull payment: pays the caller everything credited to it.
   */
  withdraw: ({account}: {account: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a create_job transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Create a job judged by the house arbiter at the house fee.
   */
  create_job: ({buyer, seller, amount, terms_hash, delivery_deadline, review_window}: {buyer: string, seller: string, amount: i128, terms_hash: Buffer, delivery_deadline: u64, review_window: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a get_config transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_config: (options?: MethodOptions) => Promise<AssembledTransaction<Result<Config>>>

  /**
   * Construct and simulate a job_extras transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  job_extras: ({job_id}: {job_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<JobExtras>>>

  /**
   * Construct and simulate a set_limits transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_limits: ({max_job_amount, max_open_value}: {max_job_amount: i128, max_open_value: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a auto_accept transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * After the review window closes without a dispute, the delivery settles
   * to the seller. Permissionless, so a keeper can close idle jobs.
   */
  auto_accept: ({job_id}: {job_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a get_credits transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_credits: ({account}: {account: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a next_job_id transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Id the next `create_job` will mint.
   */
  next_job_id: (options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a set_arbiter transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_arbiter: ({new_arbiter}: {new_arbiter: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a award_bounds transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The range an award must fall in: between the buyer's offer and the
   * seller's ask, whichever way round they are.
   */
  award_bounds: ({job_id}: {job_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<AwardBounds>>>

  /**
   * Construct and simulate a dispute_bond transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The bond a buyer posts to dispute this job.
   */
  dispute_bond: ({job_id}: {job_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a list_arbiter transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Lists the caller as an arbiter, or updates its fee and metadata. A fee
   * change reaches only jobs created afterwards.
   */
  list_arbiter: ({arbiter, fee_bps, metadata_uri}: {arbiter: string, fee_bps: u32, metadata_uri: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a set_treasury transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_treasury: ({new_treasury}: {new_treasury: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a settle_lapsed transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Closes a dispute the arbiter never ruled on. Permissionless: after the
   * arbitration window past the close of evidence, the job settles at the
   * midpoint of the parties' offers with no fee, and the bond goes back.
   */
  settle_lapsed: ({job_id}: {job_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a delist_arbiter transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Stops new jobs naming the caller. Jobs it already judges are unaffected.
   */
  delist_arbiter: ({arbiter}: {arbiter: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a refund_expired transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Refunds the buyer when the seller misses the delivery deadline.
   * Permissionless, so a keeper can release stuck funds.
   */
  refund_expired: ({job_id}: {job_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a verdict_digest transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The digest the contract records for a verdict. Bound to this contract
   * address and every field of the ruling.
   */
  verdict_digest: ({verdict}: {verdict: Verdict}, options?: MethodOptions) => Promise<AssembledTransaction<Buffer>>

  /**
   * Construct and simulate a arbitration_fee transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The fee a ruling on this job charges: its locked rate, raised to its
   * locked floor when the rate is not zero, never more than the job amount.
   * An arbiter listed at a zero fee stays free.
   */
  arbitration_fee: ({job_id}: {job_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a deliverable_uri transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  deliverable_uri: ({job_id}: {job_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Option<string>>>

  /**
   * Construct and simulate a set_protocol_cut transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_protocol_cut: ({protocol_cut_bps}: {protocol_cut_bps: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a create_milestones transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Open one job per milestone, in order, for the same seller and arbiter.
   * Deadlines must strictly increase. Fund each job afterwards.
   */
  create_milestones: ({buyer, seller, plan_hash, milestones, review_window, chosen_arbiter}: {buyer: string, seller: string, plan_hash: Buffer, milestones: Array<Milestone>, review_window: u64, chosen_arbiter: Option<string>}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a milestone_plan_of transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  milestone_plan_of: ({job_id}: {job_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Buffer>>>

  /**
   * Construct and simulate a dispute_settlement transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * How a ruling splits the disputed amount and the buyer's bond.
   * 
   * Loser pays: each side bears the arbitration fee in proportion to the
   * share it lost. The buyer's share is paid out of its bond first, and the
   * rest of the bond follows the award. A side can only pay out of what it
   * receives; any shortfall falls on the other side.
   */
  dispute_settlement: ({amount, bond, fee, seller_award_bps}: {amount: i128, bond: i128, fee: i128, seller_award_bps: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<DisputeSettlement>>>

  /**
   * Construct and simulate a evidence_closed_at transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * When the evidence record for a dispute closed: the seller's response
   * time, or the end of the response window if the seller stayed silent.
   * Zero while the window is still open and the seller has not responded.
   */
  evidence_closed_at: ({job_id}: {job_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a set_referral_share transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_referral_share: ({referral_share_bps}: {referral_share_bps: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a get_arbiter_listing transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_arbiter_listing: ({arbiter}: {arbiter: string}, options?: MethodOptions) => Promise<AssembledTransaction<Option<ArbiterListing>>>

  /**
   * Construct and simulate a set_new_jobs_paused transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_new_jobs_paused: ({paused}: {paused: boolean}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a create_job_with_arbiter transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Create a job judged by a listed arbiter of the buyer's choosing, at that
   * arbiter's listed fee. Neither party may be its own judge.
   */
  create_job_with_arbiter: ({buyer, seller, amount, terms_hash, delivery_deadline, review_window, chosen_arbiter}: {buyer: string, seller: string, amount: i128, terms_hash: Buffer, delivery_deadline: u64, review_window: u64, chosen_arbiter: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a create_job_with_referrer transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Create a job brought by a referrer. The referrer is paid
   * `referral_share_bps` of whatever the protocol earns on this job.
   * Pass `None` as `chosen_arbiter` for the house arbiter.
   */
  create_job_with_referrer: ({buyer, seller, amount, terms_hash, delivery_deadline, review_window, chosen_arbiter, referrer}: {buyer: string, seller: string, amount: i128, terms_hash: Buffer, delivery_deadline: u64, review_window: u64, chosen_arbiter: Option<string>, referrer: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a set_arbitration_fee_floor transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_arbitration_fee_floor: ({floor}: {floor: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {token, owner, arbiter, treasury, platform_fee_bps, arbitration_fee_bps}: {token: string, owner: string, arbiter: string, treasury: string, platform_fee_bps: u32, arbitration_fee_bps: u32},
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
    return ContractClient.deploy({token, owner, arbiter, treasury, platform_fee_bps, arbitration_fee_bps}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAQAAAAAAAAAAAAAAA0pvYgAAAAAUAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAB2FyYml0ZXIAAAAAEwAAAAAAAAATYXJiaXRyYXRpb25fZmVlX2JwcwAAAAAEAAAAAAAAAAVidXllcgAAAAAAABMAAAA+VGhlIGJ1eWVyJ3Mgb2ZmZXI6IHRoZSBtb3N0IGl0IGNvbmNlZGVzIHRoZSBzZWxsZXIgaGFzIGVhcm5lZC4AAAAAAA9idXllcl9vZmZlcl9icHMAAAAABAAAAAAAAAAQZGVsaXZlcmFibGVfaGFzaAAAA+4AAAAgAAAAAAAAAAxkZWxpdmVyZWRfYXQAAAAGAAAAAAAAABFkZWxpdmVyeV9kZWFkbGluZQAAAAAAAAYAAAAAAAAADGRpc3B1dGVfaGFzaAAAA+4AAAAgAAAAAAAAAAtkaXNwdXRlZF9hdAAAAAAGAAAAAAAAABBwbGF0Zm9ybV9mZWVfYnBzAAAABAAAAAAAAAAQcHJvdG9jb2xfY3V0X2JwcwAAAAQAAAAAAAAADHJlc3BvbmRlZF9hdAAAAAYAAAAAAAAADXJlc3BvbnNlX2hhc2gAAAAAAAPuAAAAIAAAAAAAAAANcmV2aWV3X3dpbmRvdwAAAAAAAAYAAAAAAAAABnNlbGxlcgAAAAAAEwAAAERUaGUgc2VsbGVyJ3MgYXNrOiB0aGUgbGVhc3QgaXQgd2lsbCBhY2NlcHQ7IDEwMDAwIHVudGlsIGl0IHJlc3BvbmRzLgAAAA5zZWxsZXJfYXNrX2JwcwAAAAAABAAAAAAAAAAFc3RhdGUAAAAAAAfQAAAACEpvYlN0YXRlAAAAAAAAAAp0ZXJtc19oYXNoAAAAAAPuAAAAIAAAAAAAAAAMdmVyZGljdF9oYXNoAAAD7gAAACA=",
        "AAAAAQAAAAAAAAAAAAAABkNvbmZpZwAAAAAADQAAAAAAAAAHYXJiaXRlcgAAAAATAAAAAAAAABNhcmJpdHJhdGlvbl9mZWVfYnBzAAAAAAQAAAAAAAAAFWFyYml0cmF0aW9uX2ZlZV9mbG9vcgAAAAAAAAsAAAAAAAAADm1heF9qb2JfYW1vdW50AAAAAAALAAAAAAAAAA5tYXhfb3Blbl92YWx1ZQAAAAAACwAAAAAAAAAPbmV3X2pvYnNfcGF1c2VkAAAAAAEAAAAAAAAACm9wZW5fdmFsdWUAAAAAAAsAAAAAAAAABW93bmVyAAAAAAAAEwAAAAAAAAAQcGxhdGZvcm1fZmVlX2JwcwAAAAQAAAAAAAAAEHByb3RvY29sX2N1dF9icHMAAAAEAAAAAAAAABJyZWZlcnJhbF9zaGFyZV9icHMAAAAAAAQAAAAAAAAABXRva2VuAAAAAAAAEwAAAAAAAAAIdHJlYXN1cnkAAAAT",
        "AAAAAQAAAAAAAAAAAAAAB1ZlcmRpY3QAAAAABgAAAAAAAAANZXZpZGVuY2VfaGFzaAAAAAAAA+4AAAAgAAAAAAAAAAlpc3N1ZWRfYXQAAAAAAAAGAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAAAAAAADnJhdGlvbmFsZV9oYXNoAAAAAAPuAAAAIAAAAAAAAAAQc2VsbGVyX2F3YXJkX2JwcwAAAAQAAAAAAAAAC3ZhbGlkX3VudGlsAAAAAAY=",
        "AAAAAwAAAAAAAAAAAAAACEpvYlN0YXRlAAAABwAAAAAAAAAHQ3JlYXRlZAAAAAAAAAAAAAAAAAZGdW5kZWQAAAAAAAEAAAAAAAAACURlbGl2ZXJlZAAAAAAAAAIAAAAAAAAACERpc3B1dGVkAAAAAwAAAAAAAAAHU2V0dGxlZAAAAAAEAAAAAAAAAAhSZWZ1bmRlZAAAAAUAAAAAAAAACUNhbmNlbGxlZAAAAAAAAAY=",
        "AAAABQAAAAAAAAAAAAAACFVwZ3JhZGVkAAAAAQAAAAh1cGdyYWRlZAAAAAEAAAAAAAAADW5ld193YXNtX2hhc2gAAAAAAAPuAAAAIAAAAAAAAAAC",
        "AAAAAQAAAAAAAAAAAAAACUpvYkV4dHJhcwAAAAAAAAMAAAAAAAAAFWFyYml0cmF0aW9uX2ZlZV9mbG9vcgAAAAAAAAsAAAAAAAAAEnJlZmVycmFsX3NoYXJlX2JwcwAAAAAABAAAAAAAAAAIcmVmZXJyZXIAAAPoAAAAEw==",
        "AAAAAQAAAAAAAAAAAAAACU1pbGVzdG9uZQAAAAAAAAMAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAARZGVsaXZlcnlfZGVhZGxpbmUAAAAAAAAGAAAAAAAAAAp0ZXJtc19oYXNoAAAAAAPuAAAAIA==",
        "AAAABQAAAAAAAAAAAAAACUpvYkZ1bmRlZAAAAAAAAAEAAAAKam9iX2Z1bmRlZAAAAAAAAgAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAQAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAACkpvYkNyZWF0ZWQAAAAAAAEAAAALam9iX2NyZWF0ZWQAAAAABwAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAQAAAAAAAAAFYnV5ZXIAAAAAAAATAAAAAAAAAAAAAAAGc2VsbGVyAAAAAAATAAAAAAAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAAAAAAKdGVybXNfaGFzaAAAAAAD7gAAACAAAAAAAAAAAAAAABFkZWxpdmVyeV9kZWFkbGluZQAAAAAAAAYAAAAAAAAAAAAAAA1yZXZpZXdfd2luZG93AAAAAAAABgAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAACldpdGhkcmF3YWwAAAAAAAEAAAAKd2l0aGRyYXdhbAAAAAAAAgAAAAAAAAAHYWNjb3VudAAAAAATAAAAAQAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAI=",
        "AAAAAQAAAAAAAAAAAAAAC0F3YXJkQm91bmRzAAAAAAIAAAAAAAAACGhpZ2hfYnBzAAAABAAAAAAAAAAHbG93X2JwcwAAAAAE",
        "AAAABQAAAAAAAAAAAAAAC0ZlZXNVcGRhdGVkAAAAAAEAAAAMZmVlc191cGRhdGVkAAAAAgAAAAAAAAAQcGxhdGZvcm1fZmVlX2JwcwAAAAQAAAAAAAAAAAAAABNhcmJpdHJhdGlvbl9mZWVfYnBzAAAAAAQAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAAC0pvYkFjY2VwdGVkAAAAAAEAAAAMam9iX2FjY2VwdGVkAAAAAwAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAQAAAAAAAAANc2VsbGVyX2Ftb3VudAAAAAAAAAsAAAAAAAAAAAAAAAxwbGF0Zm9ybV9mZWUAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAAC0pvYlJlZmVycmVkAAAAAAEAAAAMam9iX3JlZmVycmVkAAAAAwAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAQAAAAAAAAAIcmVmZXJyZXIAAAATAAAAAAAAAAAAAAAScmVmZXJyYWxfc2hhcmVfYnBzAAAAAAAEAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAAC0pvYlJlZnVuZGVkAAAAAAEAAAAMam9iX3JlZnVuZGVkAAAAAgAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAQAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAADEpvYkNhbmNlbGxlZAAAAAEAAAANam9iX2NhbmNlbGxlZAAAAAAAAAEAAAAAAAAABmpvYl9pZAAAAAAABgAAAAEAAAAC",
        "AAAABQAAAAAAAAAAAAAADEpvYkRlbGl2ZXJlZAAAAAEAAAANam9iX2RlbGl2ZXJlZAAAAAAAAAQAAAAAAAAABmpvYl9pZAAAAAAABgAAAAEAAAAAAAAAEGRlbGl2ZXJhYmxlX2hhc2gAAAPuAAAAIAAAAAAAAAAAAAAADGRlbGl2ZXJlZF9hdAAAAAYAAAAAAAAAAAAAAA9yZXZpZXdfZGVhZGxpbmUAAAAABgAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAADFJlZmVycmFsUGFpZAAAAAEAAAANcmVmZXJyYWxfcGFpZAAAAAAAAAMAAAAAAAAABmpvYl9pZAAAAAAABgAAAAEAAAAAAAAACHJlZmVycmVyAAAAEwAAAAAAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAADUFyYml0ZXJMaXN0ZWQAAAAAAAABAAAADmFyYml0ZXJfbGlzdGVkAAAAAAADAAAAAAAAAAdhcmJpdGVyAAAAABMAAAABAAAAAAAAAAdmZWVfYnBzAAAAAAQAAAAAAAAAAAAAAAxtZXRhZGF0YV91cmkAAAAQAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAADURpc3B1dGVMYXBzZWQAAAAAAAABAAAADmRpc3B1dGVfbGFwc2VkAAAAAAADAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAABAAAAAAAAAA1zZWxsZXJfYW1vdW50AAAAAAAACwAAAAAAAAAAAAAADGJ1eWVyX2Ftb3VudAAAAAsAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAADURpc3B1dGVSYWlzZWQAAAAAAAABAAAADmRpc3B1dGVfcmFpc2VkAAAAAAADAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAABAAAAAAAAAAxkaXNwdXRlX2hhc2gAAAPuAAAAIAAAAAAAAAAAAAAAC2Rpc3B1dGVkX2F0AAAAAAYAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAADUxpbWl0c1VwZGF0ZWQAAAAAAAABAAAADmxpbWl0c191cGRhdGVkAAAAAAACAAAAAAAAAA5tYXhfam9iX2Ftb3VudAAAAAAACwAAAAAAAAAAAAAADm1heF9vcGVuX3ZhbHVlAAAAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAADU5ld0pvYnNQYXVzZWQAAAAAAAABAAAAD25ld19qb2JzX3BhdXNlZAAAAAABAAAAAAAAAAZwYXVzZWQAAAAAAAEAAAAAAAAAAg==",
        "AAAAAQAAAAAAAAAAAAAADkFyYml0ZXJMaXN0aW5nAAAAAAADAAAAAAAAAAZhY3RpdmUAAAAAAAEAAAAAAAAAB2ZlZV9icHMAAAAABAAAAAAAAAAMbWV0YWRhdGFfdXJpAAAAEA==",
        "AAAABQAAAAAAAAAAAAAADkFyYml0ZXJVcGRhdGVkAAAAAAABAAAAD2FyYml0ZXJfdXBkYXRlZAAAAAABAAAAAAAAAAdhcmJpdGVyAAAAABMAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAADkpvYlRlcm1zTG9ja2VkAAAAAAABAAAAEGpvYl90ZXJtc19sb2NrZWQAAAAGAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAABAAAAAAAAAAdhcmJpdGVyAAAAABMAAAAAAAAAAAAAABBwbGF0Zm9ybV9mZWVfYnBzAAAABAAAAAAAAAAAAAAAE2FyYml0cmF0aW9uX2ZlZV9icHMAAAAABAAAAAAAAAAAAAAAEHByb3RvY29sX2N1dF9icHMAAAAEAAAAAAAAAAAAAAAVYXJiaXRyYXRpb25fZmVlX2Zsb29yAAAAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAAD0FyYml0ZXJEZWxpc3RlZAAAAAABAAAAEGFyYml0ZXJfZGVsaXN0ZWQAAAABAAAAAAAAAAdhcmJpdGVyAAAAABMAAAABAAAAAg==",
        "AAAABQAAAAAAAAAAAAAAD1NlbGxlclJlc3BvbmRlZAAAAAABAAAAEHNlbGxlcl9yZXNwb25kZWQAAAAEAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAABAAAAAAAAAA1yZXNwb25zZV9oYXNoAAAAAAAD7gAAACAAAAAAAAAAAAAAAA5zZWxsZXJfYXNrX2JwcwAAAAAABAAAAAAAAAAAAAAADHJlc3BvbmRlZF9hdAAAAAYAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAAD1RyZWFzdXJ5VXBkYXRlZAAAAAABAAAAEHRyZWFzdXJ5X3VwZGF0ZWQAAAABAAAAAAAAAAh0cmVhc3VyeQAAABMAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAAD1ZlcmRpY3RSZXNvbHZlZAAAAAABAAAAEHZlcmRpY3RfcmVzb2x2ZWQAAAAIAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAABAAAAAAAAABBzZWxsZXJfYXdhcmRfYnBzAAAABAAAAAAAAAAAAAAADXNlbGxlcl9hbW91bnQAAAAAAAALAAAAAAAAAAAAAAAMYnV5ZXJfYW1vdW50AAAACwAAAAAAAAAAAAAAD2FyYml0cmF0aW9uX2ZlZQAAAAALAAAAAAAAAAAAAAANZXZpZGVuY2VfaGFzaAAAAAAAA+4AAAAgAAAAAAAAAAAAAAAOcmF0aW9uYWxlX2hhc2gAAAAAA+4AAAAgAAAAAAAAAAAAAAAOdmVyZGljdF9kaWdlc3QAAAAAA+4AAAAgAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAAEEJ1eWVyT2ZmZXJQaW5uZWQAAAABAAAAEmJ1eWVyX29mZmVyX3Bpbm5lZAAAAAAAAgAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAQAAAAAAAAAPYnV5ZXJfb2ZmZXJfYnBzAAAAAAQAAAAAAAAAAg==",
        "AAAAAQAAAAAAAAAAAAAAEURpc3B1dGVTZXR0bGVtZW50AAAAAAAAAwAAAAAAAAAOYm9uZF90b19zZWxsZXIAAAAAAAsAAAAAAAAADGJ1eWVyX2Ftb3VudAAAAAsAAAAAAAAADXNlbGxlcl9hbW91bnQAAAAAAAAL",
        "AAAABQAAAAAAAAAAAAAAEURpc3B1dGVCb25kUG9zdGVkAAAAAAAAAQAAABNkaXNwdXRlX2JvbmRfcG9zdGVkAAAAAAIAAAAAAAAABmpvYl9pZAAAAAAABgAAAAEAAAAAAAAABGJvbmQAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAAEkRlbGl2ZXJhYmxlTG9jYXRlZAAAAAAAAQAAABNkZWxpdmVyYWJsZV9sb2NhdGVkAAAAAAIAAAAAAAAABmpvYl9pZAAAAAAABgAAAAEAAAAAAAAAA3VyaQAAAAAQAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAAEkRpc3B1dGVCb25kU2V0dGxlZAAAAAAAAQAAABRkaXNwdXRlX2JvbmRfc2V0dGxlZAAAAAIAAAAAAAAABmpvYl9pZAAAAAAABgAAAAEAAAAAAAAAE2ZvcmZlaXRlZF90b19zZWxsZXIAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAAElByb3RvY29sQ3V0VXBkYXRlZAAAAAAAAQAAABRwcm90b2NvbF9jdXRfdXBkYXRlZAAAAAEAAAAAAAAAEHByb3RvY29sX2N1dF9icHMAAAAEAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAAFE1pbGVzdG9uZVBsYW5DcmVhdGVkAAAAAQAAABZtaWxlc3RvbmVfcGxhbl9jcmVhdGVkAAAAAAAEAAAAAAAAAAlwbGFuX2hhc2gAAAAAAAPuAAAAIAAAAAEAAAAAAAAADGZpcnN0X2pvYl9pZAAAAAYAAAAAAAAAAAAAAAVjb3VudAAAAAAAAAQAAAAAAAAAAAAAAAV0b3RhbAAAAAAAAAsAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAAFFJlZmVycmFsU2hhcmVVcGRhdGVkAAAAAQAAABZyZWZlcnJhbF9zaGFyZV91cGRhdGVkAAAAAAABAAAAAAAAABJyZWZlcnJhbF9zaGFyZV9icHMAAAAAAAQAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAAF1NlbGxlclJlc3BvbnNlUmVxdWVzdGVkAAAAAAEAAAAZc2VsbGVyX3Jlc3BvbnNlX3JlcXVlc3RlZAAAAAAAAAMAAAAAAAAABmpvYl9pZAAAAAAABgAAAAEAAAAAAAAABnNlbGxlcgAAAAAAEwAAAAAAAAAAAAAAEXJlc3BvbnNlX2RlYWRsaW5lAAAAAAAABgAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAAGkFyYml0cmF0aW9uRmVlRmxvb3JVcGRhdGVkAAAAAAABAAAAHWFyYml0cmF0aW9uX2ZlZV9mbG9vcl91cGRhdGVkAAAAAAAAAQAAAAAAAAAVYXJiaXRyYXRpb25fZmVlX2Zsb29yAAAAAAAACwAAAAAAAAAC",
        "AAAAAAAAADlNb3ZlIHRoZSBqb2IgYW1vdW50IGZyb20gdGhlIGJ1eWVyIGludG8gY29udHJhY3QgY3VzdG9keS4AAAAAAAAEZnVuZAAAAAIAAAAAAAAABmpvYl9pZAAAAAAABgAAAAAAAAAFYnV5ZXIAAAAAAAATAAAAAQAAA+kAAAACAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAAEpCdXllciBhY2NlcHRzIHRoZSBkZWxpdmVyeTsgdGhlIHNlbGxlciBpcyBjcmVkaXRlZCBtaW51cyB0aGUgcGxhdGZvcm0gZmVlLgAAAAAABmFjY2VwdAAAAAAAAgAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAAAAAAVidXllcgAAAAAAABMAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAABdDYW5jZWwgYW4gdW5mdW5kZWQgam9iLgAAAAAGY2FuY2VsAAAAAAACAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAAAAAAABWJ1eWVyAAAAAAAAEwAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAI5TZWxsZXIgY29tbWl0cyB0byB0aGUgZGVsaXZlcmVkIHdvcmsgYnkgaGFzaCBhbmQsIG9wdGlvbmFsbHksIHNheXMgd2hlcmUKaXQgbGl2ZXMuIEFuIGVtcHR5IGB1cmlgIHJlY29yZHMgbm90aGluZzsgdGhlIGhhc2ggYWxvbmUgc3RpbGwgYmluZHMuAAAAAAAHZGVsaXZlcgAAAAAEAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAAAAAAABnNlbGxlcgAAAAAAEwAAAAAAAAAQZGVsaXZlcmFibGVfaGFzaAAAA+4AAAAgAAAAAAAAAAN1cmkAAAAAEAAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAKBCdXllciBkaXNwdXRlcyBhIGRlbGl2ZXJ5IGluc2lkZSB0aGUgcmV2aWV3IHdpbmRvdyBhbmQgcG9zdHMgdGhlIGRpc3B1dGUKYm9uZC4gVGhlIGNsYWltIGJ1bmRsZSBoYXNoIGlzIHBpbm5lZCBvbi1jaGFpbiBzbyB0aGUgcnVsaW5nIHJlZmVyZW5jZXMKZml4ZWQgZXZpZGVuY2UuAAAAB2Rpc3B1dGUAAAAABAAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAAAAAAVidXllcgAAAAAAABMAAAAAAAAADGRpc3B1dGVfaGFzaAAAA+4AAAAgAAAAAAAAAA9idXllcl9vZmZlcl9icHMAAAAABAAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAAAAAAAHZ2V0X2pvYgAAAAABAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAABAAAD6QAAB9AAAAADSm9iAAAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAPtFeGVjdXRlcyBhbiBhcmJpdGVyIHZlcmRpY3QuIE9ubHkgdGhlIGFyYml0ZXIgcmVjb3JkZWQgZm9yIHRoZSBqb2IgY2FuCmF1dGhvcml6ZSBpdC4gVGhlIGF3YXJkIG11c3QgZmFsbCBpbnNpZGUgdGhlIHBhcnRpZXMnIGZpbmFsIG9mZmVycywgdGhlCnZlcmRpY3QgbXVzdCBiaW5kIHRoZSBwaW5uZWQgZGlzcHV0ZSBoYXNoLCBhbmQgdGhlIHNlbGxlciBtdXN0IGhhdmUgYmVlbgpoZWFyZCBiZWZvcmUgdGhlIHJ1bGluZyB3YXMgaXNzdWVkLgAAAAAHcmVzb2x2ZQAAAAADAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAAAAAAAB2FyYml0ZXIAAAAAEwAAAAAAAAAHdmVyZGljdAAAAAfQAAAAB1ZlcmRpY3QAAAAAAQAAA+kAAAACAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAAIRTZWxsZXIgcGlucyB0aGUgaGFzaCBvZiBpdHMgZXZpZGVuY2UgYnVuZGxlIChwcm9vZiB0aGUgd29yayB3YXMgZG9uZQpwcm9wZXJseSkgaW5zaWRlIHRoZSByZXNwb25zZSB3aW5kb3cuIE9uZSByZXNwb25zZSBwZXIgZGlzcHV0ZS4AAAAHcmVzcG9uZAAAAAAEAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAAAAAAABnNlbGxlcgAAAAAAEwAAAAAAAAANcmVzcG9uc2VfaGFzaAAAAAAAA+4AAAAgAAAAAAAAAA5zZWxsZXJfYXNrX2JwcwAAAAAABAAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAFdPd25lci1vbmx5IGNvbnRyYWN0IHVwZ3JhZGUuIFRoZSBvd25lciBrZXkgaXMgdGhlIGVzY3JvdydzIG1haW4gdHJ1c3QKYXNzdW1wdGlvbiB0b2RheS4AAAAAB3VwZ3JhZGUAAAAAAQAAAAAAAAANbmV3X3dhc21faGFzaAAAAAAAA+4AAAAgAAAAAQAAA+kAAAACAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAADRDb250cmFjdCB2ZXJzaW9uLCBzbyBhbiB1cGdyYWRlIGlzIHZpc2libGUgb24gY2hhaW4uAAAAB3ZlcnNpb24AAAAAAAAAAAEAAAAQ",
        "AAAAAAAAAAAAAAAIc2V0X2ZlZXMAAAACAAAAAAAAABBwbGF0Zm9ybV9mZWVfYnBzAAAABAAAAAAAAAATYXJiaXRyYXRpb25fZmVlX2JwcwAAAAAEAAAAAQAAA+kAAAACAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAADhQdWxsIHBheW1lbnQ6IHBheXMgdGhlIGNhbGxlciBldmVyeXRoaW5nIGNyZWRpdGVkIHRvIGl0LgAAAAh3aXRoZHJhdwAAAAEAAAAAAAAAB2FjY291bnQAAAAAEwAAAAEAAAPpAAAACwAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAADpDcmVhdGUgYSBqb2IganVkZ2VkIGJ5IHRoZSBob3VzZSBhcmJpdGVyIGF0IHRoZSBob3VzZSBmZWUuAAAAAAAKY3JlYXRlX2pvYgAAAAAABgAAAAAAAAAFYnV5ZXIAAAAAAAATAAAAAAAAAAZzZWxsZXIAAAAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAKdGVybXNfaGFzaAAAAAAD7gAAACAAAAAAAAAAEWRlbGl2ZXJ5X2RlYWRsaW5lAAAAAAAABgAAAAAAAAANcmV2aWV3X3dpbmRvdwAAAAAAAAYAAAABAAAD6QAAAAYAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAAAAAAAKZ2V0X2NvbmZpZwAAAAAAAAAAAAEAAAPpAAAH0AAAAAZDb25maWcAAAAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAAAAAAAKam9iX2V4dHJhcwAAAAAAAQAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAQAAA+kAAAfQAAAACUpvYkV4dHJhcwAAAAAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAAAAAAAKc2V0X2xpbWl0cwAAAAAAAgAAAAAAAAAObWF4X2pvYl9hbW91bnQAAAAAAAsAAAAAAAAADm1heF9vcGVuX3ZhbHVlAAAAAAALAAAAAQAAA+kAAAACAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAAIZBZnRlciB0aGUgcmV2aWV3IHdpbmRvdyBjbG9zZXMgd2l0aG91dCBhIGRpc3B1dGUsIHRoZSBkZWxpdmVyeSBzZXR0bGVzCnRvIHRoZSBzZWxsZXIuIFBlcm1pc3Npb25sZXNzLCBzbyBhIGtlZXBlciBjYW4gY2xvc2UgaWRsZSBqb2JzLgAAAAAAC2F1dG9fYWNjZXB0AAAAAAEAAAAAAAAABmpvYl9pZAAAAAAABgAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAAAAAAALZ2V0X2NyZWRpdHMAAAAAAQAAAAAAAAAHYWNjb3VudAAAAAATAAAAAQAAAAs=",
        "AAAAAAAAACNJZCB0aGUgbmV4dCBgY3JlYXRlX2pvYmAgd2lsbCBtaW50LgAAAAALbmV4dF9qb2JfaWQAAAAAAAAAAAEAAAPpAAAABgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAAAAAAALc2V0X2FyYml0ZXIAAAAAAQAAAAAAAAALbmV3X2FyYml0ZXIAAAAAEwAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAG5UaGUgcmFuZ2UgYW4gYXdhcmQgbXVzdCBmYWxsIGluOiBiZXR3ZWVuIHRoZSBidXllcidzIG9mZmVyIGFuZCB0aGUKc2VsbGVyJ3MgYXNrLCB3aGljaGV2ZXIgd2F5IHJvdW5kIHRoZXkgYXJlLgAAAAAADGF3YXJkX2JvdW5kcwAAAAEAAAAAAAAABmpvYl9pZAAAAAAABgAAAAEAAAPpAAAH0AAAAAtBd2FyZEJvdW5kcwAAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAACtUaGUgYm9uZCBhIGJ1eWVyIHBvc3RzIHRvIGRpc3B1dGUgdGhpcyBqb2IuAAAAAAxkaXNwdXRlX2JvbmQAAAABAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAABAAAD6QAAAAsAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAHNMaXN0cyB0aGUgY2FsbGVyIGFzIGFuIGFyYml0ZXIsIG9yIHVwZGF0ZXMgaXRzIGZlZSBhbmQgbWV0YWRhdGEuIEEgZmVlCmNoYW5nZSByZWFjaGVzIG9ubHkgam9icyBjcmVhdGVkIGFmdGVyd2FyZHMuAAAAAAxsaXN0X2FyYml0ZXIAAAADAAAAAAAAAAdhcmJpdGVyAAAAABMAAAAAAAAAB2ZlZV9icHMAAAAABAAAAAAAAAAMbWV0YWRhdGFfdXJpAAAAEAAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAAAAAAAMc2V0X3RyZWFzdXJ5AAAAAQAAAAAAAAAMbmV3X3RyZWFzdXJ5AAAAEwAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAElQaW4gdGhlIHBheW1lbnQgdG9rZW4sIG93bmVyLCBob3VzZSBhcmJpdGVyLCB0cmVhc3VyeSBhbmQgZmVlIHJhdGVzIG9uY2UuAAAAAAAADV9fY29uc3RydWN0b3IAAAAAAAAGAAAAAAAAAAV0b2tlbgAAAAAAABMAAAAAAAAABW93bmVyAAAAAAAAEwAAAAAAAAAHYXJiaXRlcgAAAAATAAAAAAAAAAh0cmVhc3VyeQAAABMAAAAAAAAAEHBsYXRmb3JtX2ZlZV9icHMAAAAEAAAAAAAAABNhcmJpdHJhdGlvbl9mZWVfYnBzAAAAAAQAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAANFDbG9zZXMgYSBkaXNwdXRlIHRoZSBhcmJpdGVyIG5ldmVyIHJ1bGVkIG9uLiBQZXJtaXNzaW9ubGVzczogYWZ0ZXIgdGhlCmFyYml0cmF0aW9uIHdpbmRvdyBwYXN0IHRoZSBjbG9zZSBvZiBldmlkZW5jZSwgdGhlIGpvYiBzZXR0bGVzIGF0IHRoZQptaWRwb2ludCBvZiB0aGUgcGFydGllcycgb2ZmZXJzIHdpdGggbm8gZmVlLCBhbmQgdGhlIGJvbmQgZ29lcyBiYWNrLgAAAAAAAA1zZXR0bGVfbGFwc2VkAAAAAAAAAQAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAQAAA+kAAAACAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAAEhTdG9wcyBuZXcgam9icyBuYW1pbmcgdGhlIGNhbGxlci4gSm9icyBpdCBhbHJlYWR5IGp1ZGdlcyBhcmUgdW5hZmZlY3RlZC4AAAAOZGVsaXN0X2FyYml0ZXIAAAAAAAEAAAAAAAAAB2FyYml0ZXIAAAAAEwAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAHRSZWZ1bmRzIHRoZSBidXllciB3aGVuIHRoZSBzZWxsZXIgbWlzc2VzIHRoZSBkZWxpdmVyeSBkZWFkbGluZS4KUGVybWlzc2lvbmxlc3MsIHNvIGEga2VlcGVyIGNhbiByZWxlYXNlIHN0dWNrIGZ1bmRzLgAAAA5yZWZ1bmRfZXhwaXJlZAAAAAAAAQAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAQAAA+kAAAACAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAAGxUaGUgZGlnZXN0IHRoZSBjb250cmFjdCByZWNvcmRzIGZvciBhIHZlcmRpY3QuIEJvdW5kIHRvIHRoaXMgY29udHJhY3QKYWRkcmVzcyBhbmQgZXZlcnkgZmllbGQgb2YgdGhlIHJ1bGluZy4AAAAOdmVyZGljdF9kaWdlc3QAAAAAAAEAAAAAAAAAB3ZlcmRpY3QAAAAH0AAAAAdWZXJkaWN0AAAAAAEAAAPuAAAAIA==",
        "AAAAAAAAALhUaGUgZmVlIGEgcnVsaW5nIG9uIHRoaXMgam9iIGNoYXJnZXM6IGl0cyBsb2NrZWQgcmF0ZSwgcmFpc2VkIHRvIGl0cwpsb2NrZWQgZmxvb3Igd2hlbiB0aGUgcmF0ZSBpcyBub3QgemVybywgbmV2ZXIgbW9yZSB0aGFuIHRoZSBqb2IgYW1vdW50LgpBbiBhcmJpdGVyIGxpc3RlZCBhdCBhIHplcm8gZmVlIHN0YXlzIGZyZWUuAAAAD2FyYml0cmF0aW9uX2ZlZQAAAAABAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAABAAAD6QAAAAsAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAAAAAAAPZGVsaXZlcmFibGVfdXJpAAAAAAEAAAAAAAAABmpvYl9pZAAAAAAABgAAAAEAAAPoAAAAEA==",
        "AAAAAAAAAAAAAAAQc2V0X3Byb3RvY29sX2N1dAAAAAEAAAAAAAAAEHByb3RvY29sX2N1dF9icHMAAAAEAAAAAQAAA+kAAAACAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAAIJPcGVuIG9uZSBqb2IgcGVyIG1pbGVzdG9uZSwgaW4gb3JkZXIsIGZvciB0aGUgc2FtZSBzZWxsZXIgYW5kIGFyYml0ZXIuCkRlYWRsaW5lcyBtdXN0IHN0cmljdGx5IGluY3JlYXNlLiBGdW5kIGVhY2ggam9iIGFmdGVyd2FyZHMuAAAAAAARY3JlYXRlX21pbGVzdG9uZXMAAAAAAAAGAAAAAAAAAAVidXllcgAAAAAAABMAAAAAAAAABnNlbGxlcgAAAAAAEwAAAAAAAAAJcGxhbl9oYXNoAAAAAAAD7gAAACAAAAAAAAAACm1pbGVzdG9uZXMAAAAAA+oAAAfQAAAACU1pbGVzdG9uZQAAAAAAAAAAAAANcmV2aWV3X3dpbmRvdwAAAAAAAAYAAAAAAAAADmNob3Nlbl9hcmJpdGVyAAAAAAPoAAAAEwAAAAEAAAPpAAAABgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAAAAAAARbWlsZXN0b25lX3BsYW5fb2YAAAAAAAABAAAAAAAAAAZqb2JfaWQAAAAAAAYAAAABAAAD6AAAA+4AAAAg",
        "AAAAAAAAAUNIb3cgYSBydWxpbmcgc3BsaXRzIHRoZSBkaXNwdXRlZCBhbW91bnQgYW5kIHRoZSBidXllcidzIGJvbmQuCgpMb3NlciBwYXlzOiBlYWNoIHNpZGUgYmVhcnMgdGhlIGFyYml0cmF0aW9uIGZlZSBpbiBwcm9wb3J0aW9uIHRvIHRoZQpzaGFyZSBpdCBsb3N0LiBUaGUgYnV5ZXIncyBzaGFyZSBpcyBwYWlkIG91dCBvZiBpdHMgYm9uZCBmaXJzdCwgYW5kIHRoZQpyZXN0IG9mIHRoZSBib25kIGZvbGxvd3MgdGhlIGF3YXJkLiBBIHNpZGUgY2FuIG9ubHkgcGF5IG91dCBvZiB3aGF0IGl0CnJlY2VpdmVzOyBhbnkgc2hvcnRmYWxsIGZhbGxzIG9uIHRoZSBvdGhlciBzaWRlLgAAAAASZGlzcHV0ZV9zZXR0bGVtZW50AAAAAAAEAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAABGJvbmQAAAALAAAAAAAAAANmZWUAAAAACwAAAAAAAAAQc2VsbGVyX2F3YXJkX2JwcwAAAAQAAAABAAAD6QAAB9AAAAARRGlzcHV0ZVNldHRsZW1lbnQAAAAAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAM9XaGVuIHRoZSBldmlkZW5jZSByZWNvcmQgZm9yIGEgZGlzcHV0ZSBjbG9zZWQ6IHRoZSBzZWxsZXIncyByZXNwb25zZQp0aW1lLCBvciB0aGUgZW5kIG9mIHRoZSByZXNwb25zZSB3aW5kb3cgaWYgdGhlIHNlbGxlciBzdGF5ZWQgc2lsZW50LgpaZXJvIHdoaWxlIHRoZSB3aW5kb3cgaXMgc3RpbGwgb3BlbiBhbmQgdGhlIHNlbGxlciBoYXMgbm90IHJlc3BvbmRlZC4AAAAAEmV2aWRlbmNlX2Nsb3NlZF9hdAAAAAAAAQAAAAAAAAAGam9iX2lkAAAAAAAGAAAAAQAAA+kAAAAGAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAAAAAAAASc2V0X3JlZmVycmFsX3NoYXJlAAAAAAABAAAAAAAAABJyZWZlcnJhbF9zaGFyZV9icHMAAAAAAAQAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAAAAAAATZ2V0X2FyYml0ZXJfbGlzdGluZwAAAAABAAAAAAAAAAdhcmJpdGVyAAAAABMAAAABAAAD6AAAB9AAAAAOQXJiaXRlckxpc3RpbmcAAA==",
        "AAAAAAAAAAAAAAATc2V0X25ld19qb2JzX3BhdXNlZAAAAAABAAAAAAAAAAZwYXVzZWQAAAAAAAEAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAIJDcmVhdGUgYSBqb2IganVkZ2VkIGJ5IGEgbGlzdGVkIGFyYml0ZXIgb2YgdGhlIGJ1eWVyJ3MgY2hvb3NpbmcsIGF0IHRoYXQKYXJiaXRlcidzIGxpc3RlZCBmZWUuIE5laXRoZXIgcGFydHkgbWF5IGJlIGl0cyBvd24ganVkZ2UuAAAAAAAXY3JlYXRlX2pvYl93aXRoX2FyYml0ZXIAAAAABwAAAAAAAAAFYnV5ZXIAAAAAAAATAAAAAAAAAAZzZWxsZXIAAAAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAKdGVybXNfaGFzaAAAAAAD7gAAACAAAAAAAAAAEWRlbGl2ZXJ5X2RlYWRsaW5lAAAAAAAABgAAAAAAAAANcmV2aWV3X3dpbmRvdwAAAAAAAAYAAAAAAAAADmNob3Nlbl9hcmJpdGVyAAAAAAATAAAAAQAAA+kAAAAGAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAALBDcmVhdGUgYSBqb2IgYnJvdWdodCBieSBhIHJlZmVycmVyLiBUaGUgcmVmZXJyZXIgaXMgcGFpZApgcmVmZXJyYWxfc2hhcmVfYnBzYCBvZiB3aGF0ZXZlciB0aGUgcHJvdG9jb2wgZWFybnMgb24gdGhpcyBqb2IuClBhc3MgYE5vbmVgIGFzIGBjaG9zZW5fYXJiaXRlcmAgZm9yIHRoZSBob3VzZSBhcmJpdGVyLgAAABhjcmVhdGVfam9iX3dpdGhfcmVmZXJyZXIAAAAIAAAAAAAAAAVidXllcgAAAAAAABMAAAAAAAAABnNlbGxlcgAAAAAAEwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAp0ZXJtc19oYXNoAAAAAAPuAAAAIAAAAAAAAAARZGVsaXZlcnlfZGVhZGxpbmUAAAAAAAAGAAAAAAAAAA1yZXZpZXdfd2luZG93AAAAAAAABgAAAAAAAAAOY2hvc2VuX2FyYml0ZXIAAAAAA+gAAAATAAAAAAAAAAhyZWZlcnJlcgAAABMAAAABAAAD6QAAAAYAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAAAAAAAZc2V0X2FyYml0cmF0aW9uX2ZlZV9mbG9vcgAAAAAAAAEAAAAAAAAABWZsb29yAAAAAAAACwAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAABAAAAIBDb250cmFjdCBlcnJvciBjb2Rlcy4gTWlzc2luZyBhY2NvdW50IGF1dGggaXMgYSBob3N0IGVycm9yOyBldmVyeQp2YWxpZGF0aW9uIGFuZCBzdGF0ZSBmYWlsdXJlIGJlbG93IHJldHVybnMgb25lIG9mIHRoZXNlIGNvZGVzLgAAAAAAAAAFRXJyb3IAAAAAAAAxAAAAAAAAAA5Ob3RJbml0aWFsaXplZAAAAAAAAQAAAAAAAAAKRmVlVG9vSGlnaAAAAAAAAgAAAAAAAAANSW52YWxpZFNlbGxlcgAAAAAAAAMAAAAAAAAADUludmFsaWRBbW91bnQAAAAAAAAEAAAAAAAAAA5BbW91bnRBYm92ZUNhcAAAAAAABQAAAAAAAAAORGVhZGxpbmVJblBhc3QAAAAAAAYAAAAAAAAAE0ludmFsaWRSZXZpZXdXaW5kb3cAAAAABwAAAAAAAAATUmV2aWV3V2luZG93VG9vTG9uZwAAAAAIAAAAAAAAAA1OZXdKb2JzUGF1c2VkAAAAAAAACQAAAAAAAAAQRXNjcm93Q2FwUmVhY2hlZAAAAAoAAAAAAAAAC0pvYk5vdEZvdW5kAAAAAAsAAAAAAAAADEludmFsaWRTdGF0ZQAAAAwAAAAAAAAACU9ubHlCdXllcgAAAAAAAA0AAAAAAAAACk9ubHlTZWxsZXIAAAAAAA4AAAAAAAAAC09ubHlBcmJpdGVyAAAAAA8AAAAAAAAADkRlYWRsaW5lUGFzc2VkAAAAAAAQAAAAAAAAABZEZWxpdmVyeURlYWRsaW5lUGFzc2VkAAAAAAARAAAAAAAAAApVcmlUb29Mb25nAAAAAAASAAAAAAAAABJSZXZpZXdXaW5kb3dDbG9zZWQAAAAAABMAAAAAAAAADE9mZmVyVG9vSGlnaAAAABQAAAAAAAAACkFza1Rvb0hpZ2gAAAAAABUAAAAAAAAAEEFscmVhZHlSZXNwb25kZWQAAAAWAAAAAAAAABRSZXNwb25zZVdpbmRvd0Nsb3NlZAAAABcAAAAAAAAAEFplcm9SZXNwb25zZUhhc2gAAAAYAAAAAAAAABBBcmJpdGVyTm90TGlzdGVkAAAAGQAAAAAAAAAQUGFydHlDYW5ub3RKdWRnZQAAABoAAAAAAAAACU5vdExpc3RlZAAAAAAAABsAAAAAAAAAEFBhcnR5Q2Fubm90UmVmZXIAAAAcAAAAAAAAABFCYWRNaWxlc3RvbmVDb3VudAAAAAAAAB0AAAAAAAAAFkRlYWRsaW5lc05vdEluY3JlYXNpbmcAAAAAAB4AAAAAAAAADFplcm9QbGFuSGFzaAAAAB8AAAAAAAAADUpvYklkTWlzbWF0Y2gAAAAAAAAgAAAAAAAAABFFdmlkZW5jZU5vdFBpbm5lZAAAAAAAACEAAAAAAAAADEF3YXJkVG9vSGlnaAAAACIAAAAAAAAAEkF3YXJkT3V0c2lkZU9mZmVycwAAAAAAIwAAAAAAAAASVmVyZGljdE5vdFlldFZhbGlkAAAAAAAkAAAAAAAAAA5WZXJkaWN0RXhwaXJlZAAAAAAAJQAAAAAAAAAYU2VsbGVyUmVzcG9uc2VXaW5kb3dPcGVuAAAAJgAAAAAAAAAdVmVyZGljdFByZWRhdGVzU2VsbGVyRXZpZGVuY2UAAAAAAAAnAAAAAAAAABdBcmJpdHJhdGlvbldpbmRvd0xhcHNlZAAAAAAoAAAAAAAAABVBcmJpdHJhdGlvbldpbmRvd09wZW4AAAAAAAApAAAAAAAAABFOb3RoaW5nVG9XaXRoZHJhdwAAAAAAACoAAAAAAAAAB0NhcFplcm8AAAAAKwAAAAAAAAASUHJvdG9jb2xDdXRUb29IaWdoAAAAAAAsAAAAAAAAABRSZWZlcnJhbFNoYXJlVG9vSGlnaAAAAC0AAAAAAAAADUZsb29yTmVnYXRpdmUAAAAAAAAuAAAAAAAAAA9NZXRhZGF0YVRvb0xvbmcAAAAALwAAAAAAAAAMTWF0aE92ZXJmbG93AAAAMAAAAAAAAAAQUmV2aWV3V2luZG93T3BlbgAAADE=" ]),
      options
    )
  }
  public readonly fromJSON = {
    fund: this.txFromJSON<Result<void>>,
        accept: this.txFromJSON<Result<void>>,
        cancel: this.txFromJSON<Result<void>>,
        deliver: this.txFromJSON<Result<void>>,
        dispute: this.txFromJSON<Result<void>>,
        get_job: this.txFromJSON<Result<Job>>,
        resolve: this.txFromJSON<Result<void>>,
        respond: this.txFromJSON<Result<void>>,
        upgrade: this.txFromJSON<Result<void>>,
        version: this.txFromJSON<string>,
        set_fees: this.txFromJSON<Result<void>>,
        withdraw: this.txFromJSON<Result<i128>>,
        create_job: this.txFromJSON<Result<u64>>,
        get_config: this.txFromJSON<Result<Config>>,
        job_extras: this.txFromJSON<Result<JobExtras>>,
        set_limits: this.txFromJSON<Result<void>>,
        auto_accept: this.txFromJSON<Result<void>>,
        get_credits: this.txFromJSON<i128>,
        next_job_id: this.txFromJSON<Result<u64>>,
        set_arbiter: this.txFromJSON<Result<void>>,
        award_bounds: this.txFromJSON<Result<AwardBounds>>,
        dispute_bond: this.txFromJSON<Result<i128>>,
        list_arbiter: this.txFromJSON<Result<void>>,
        set_treasury: this.txFromJSON<Result<void>>,
        settle_lapsed: this.txFromJSON<Result<void>>,
        delist_arbiter: this.txFromJSON<Result<void>>,
        refund_expired: this.txFromJSON<Result<void>>,
        verdict_digest: this.txFromJSON<Buffer>,
        arbitration_fee: this.txFromJSON<Result<i128>>,
        deliverable_uri: this.txFromJSON<Option<string>>,
        set_protocol_cut: this.txFromJSON<Result<void>>,
        create_milestones: this.txFromJSON<Result<u64>>,
        milestone_plan_of: this.txFromJSON<Option<Buffer>>,
        dispute_settlement: this.txFromJSON<Result<DisputeSettlement>>,
        evidence_closed_at: this.txFromJSON<Result<u64>>,
        set_referral_share: this.txFromJSON<Result<void>>,
        get_arbiter_listing: this.txFromJSON<Option<ArbiterListing>>,
        set_new_jobs_paused: this.txFromJSON<Result<void>>,
        create_job_with_arbiter: this.txFromJSON<Result<u64>>,
        create_job_with_referrer: this.txFromJSON<Result<u64>>,
        set_arbitration_fee_floor: this.txFromJSON<Result<void>>
  }
}