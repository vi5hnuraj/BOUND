#![no_std]

mod error;
pub use error::Error;

use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, token::TokenClient, Address, Bytes,
    BytesN, Env, String, Vec,
};

// --- Protocol constants ------------------------------------------------------

pub const BPS_DENOMINATOR: u32 = 10_000;
pub const MAX_PLATFORM_FEE_BPS: u32 = 500;
pub const MAX_ARBITRATION_FEE_BPS: u32 = 1_000;
/// How long a seller has, from the moment a dispute is raised, to pin its
/// evidence before the arbiter may rule.
pub const SELLER_RESPONSE_WINDOW: u64 = 7 * 24 * 60 * 60;
/// How long the arbiter has to rule once the evidence record closes. After
/// that anyone can settle the dispute at the midpoint of the offers.
pub const ARBITRATION_WINDOW: u64 = 7 * 24 * 60 * 60;
/// Longest review window a buyer may set.
pub const MAX_REVIEW_WINDOW: u64 = 30 * 24 * 60 * 60;
/// Bond a buyer posts to open a dispute, as a share of the job amount.
pub const DISPUTE_BOND_BPS: u32 = 500;
/// Most the protocol may take of a listed arbiter's fee.
pub const MAX_PROTOCOL_CUT_BPS: u32 = 5_000;
/// Most of the protocol's fees on a job its referrer may receive.
pub const MAX_REFERRAL_SHARE_BPS: u32 = 5_000;
/// Longest deliverable location a seller may record.
pub const MAX_DELIVERABLE_URI_BYTES: u32 = 2_048;
/// Most tranches one milestone plan may open.
pub const MAX_MILESTONES: u32 = 20;
/// Longest arbiter metadata URI.
pub const MAX_METADATA_URI_BYTES: u32 = 1_024;

const VERDICT_DOMAIN: &[u8] = b"bounded_escrow.verdict.v1";

// TTL policy: ledgers close about every 5 seconds, the network maximum TTL is
// 3,110,400 ledgers (~180 days).
const INSTANCE_TTL_THRESHOLD: u32 = 518_400; // ~30 days
const INSTANCE_TTL_EXTEND_TO: u32 = 1_036_800; // ~60 days
const PERSISTENT_TTL_THRESHOLD: u32 = 518_400; // ~30 days
const PERSISTENT_TTL_EXTEND_TO: u32 = 2_592_000; // ~150 days

// --- Types -------------------------------------------------------------------

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum JobState {
    Created = 0,
    Funded = 1,
    Delivered = 2,
    Disputed = 3,
    Settled = 4,
    Refunded = 5,
    Cancelled = 6,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Job {
    pub buyer: Address,
    pub seller: Address,
    pub amount: i128,
    pub delivery_deadline: u64,
    pub review_window: u64,
    pub delivered_at: u64,
    pub state: JobState,
    pub terms_hash: BytesN<32>,
    pub deliverable_hash: BytesN<32>,
    pub dispute_hash: BytesN<32>,
    pub verdict_hash: BytesN<32>,
    pub disputed_at: u64,
    pub responded_at: u64,
    pub response_hash: BytesN<32>,
    pub arbiter: Address,
    pub platform_fee_bps: u32,
    pub arbitration_fee_bps: u32,
    pub protocol_cut_bps: u32,
    /// The buyer's offer: the most it concedes the seller has earned.
    pub buyer_offer_bps: u32,
    /// The seller's ask: the least it will accept; 10000 until it responds.
    pub seller_ask_bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobExtras {
    pub referrer: Option<Address>,
    pub referral_share_bps: u32,
    pub arbitration_fee_floor: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ArbiterListing {
    pub active: bool,
    pub fee_bps: u32,
    pub metadata_uri: String,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Verdict {
    pub job_id: u64,
    pub seller_award_bps: u32,
    pub evidence_hash: BytesN<32>,
    pub rationale_hash: BytesN<32>,
    pub issued_at: u64,
    pub valid_until: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Milestone {
    pub terms_hash: BytesN<32>,
    pub amount: i128,
    pub delivery_deadline: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AwardBounds {
    pub low_bps: u32,
    pub high_bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisputeSettlement {
    pub seller_amount: i128,
    pub buyer_amount: i128,
    pub bond_to_seller: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub token: Address,
    pub owner: Address,
    pub arbiter: Address,
    pub treasury: Address,
    pub platform_fee_bps: u32,
    pub arbitration_fee_bps: u32,
    pub protocol_cut_bps: u32,
    pub new_jobs_paused: bool,
    pub max_job_amount: i128,
    pub max_open_value: i128,
    pub open_value: i128,
    pub arbitration_fee_floor: i128,
    pub referral_share_bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    JobCount,
    Job(u64),
    JobExtras(u64),
    DeliverableUri(u64),
    MilestonePlan(u64),
    Credits(Address),
    ArbiterListing(Address),
}

// --- Events ------------------------------------------------------------------

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobCreated {
    #[topic]
    pub job_id: u64,
    pub buyer: Address,
    pub seller: Address,
    pub amount: i128,
    pub terms_hash: BytesN<32>,
    pub delivery_deadline: u64,
    pub review_window: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobTermsLocked {
    #[topic]
    pub job_id: u64,
    pub arbiter: Address,
    pub platform_fee_bps: u32,
    pub arbitration_fee_bps: u32,
    pub protocol_cut_bps: u32,
    pub arbitration_fee_floor: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobReferred {
    #[topic]
    pub job_id: u64,
    pub referrer: Address,
    pub referral_share_bps: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReferralPaid {
    #[topic]
    pub job_id: u64,
    pub referrer: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ArbiterListed {
    #[topic]
    pub arbiter: Address,
    pub fee_bps: u32,
    pub metadata_uri: String,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ArbiterDelisted {
    #[topic]
    pub arbiter: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobFunded {
    #[topic]
    pub job_id: u64,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobCancelled {
    #[topic]
    pub job_id: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobDelivered {
    #[topic]
    pub job_id: u64,
    pub deliverable_hash: BytesN<32>,
    pub delivered_at: u64,
    pub review_deadline: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DeliverableLocated {
    #[topic]
    pub job_id: u64,
    pub uri: String,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestonePlanCreated {
    #[topic]
    pub plan_hash: BytesN<32>,
    pub first_job_id: u64,
    pub count: u32,
    pub total: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobAccepted {
    #[topic]
    pub job_id: u64,
    pub seller_amount: i128,
    pub platform_fee: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisputeRaised {
    #[topic]
    pub job_id: u64,
    pub dispute_hash: BytesN<32>,
    pub disputed_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisputeBondPosted {
    #[topic]
    pub job_id: u64,
    pub bond: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BuyerOfferPinned {
    #[topic]
    pub job_id: u64,
    pub buyer_offer_bps: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SellerResponseRequested {
    #[topic]
    pub job_id: u64,
    pub seller: Address,
    pub response_deadline: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SellerResponded {
    #[topic]
    pub job_id: u64,
    pub response_hash: BytesN<32>,
    pub seller_ask_bps: u32,
    pub responded_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisputeBondSettled {
    #[topic]
    pub job_id: u64,
    pub forfeited_to_seller: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VerdictResolved {
    #[topic]
    pub job_id: u64,
    pub seller_award_bps: u32,
    pub seller_amount: i128,
    pub buyer_amount: i128,
    pub arbitration_fee: i128,
    pub evidence_hash: BytesN<32>,
    pub rationale_hash: BytesN<32>,
    pub verdict_digest: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisputeLapsed {
    #[topic]
    pub job_id: u64,
    pub seller_amount: i128,
    pub buyer_amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobRefunded {
    #[topic]
    pub job_id: u64,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Withdrawal {
    #[topic]
    pub account: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeesUpdated {
    pub platform_fee_bps: u32,
    pub arbitration_fee_bps: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ArbiterUpdated {
    pub arbiter: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TreasuryUpdated {
    pub treasury: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProtocolCutUpdated {
    pub protocol_cut_bps: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NewJobsPaused {
    pub paused: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LimitsUpdated {
    pub max_job_amount: i128,
    pub max_open_value: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ArbitrationFeeFloorUpdated {
    pub arbitration_fee_floor: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReferralShareUpdated {
    pub referral_share_bps: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Upgraded {
    pub new_wasm_hash: BytesN<32>,
}

// --- Contract ----------------------------------------------------------------

#[contract]
pub struct BoundedEscrow;

#[contractimpl]
impl BoundedEscrow {
    /// Pin the payment token, owner, house arbiter, treasury and fee rates once.
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        token: Address,
        owner: Address,
        arbiter: Address,
        treasury: Address,
        platform_fee_bps: u32,
        arbitration_fee_bps: u32,
    ) -> Result<(), Error> {
        if platform_fee_bps > MAX_PLATFORM_FEE_BPS || arbitration_fee_bps > MAX_ARBITRATION_FEE_BPS {
            return Err(Error::FeeTooHigh);
        }
        let config = Config {
            token,
            owner,
            arbiter,
            treasury,
            platform_fee_bps,
            arbitration_fee_bps,
            protocol_cut_bps: 2_000,
            new_jobs_paused: false,
            max_job_amount: i128::MAX,
            max_open_value: i128::MAX,
            open_value: 0,
            arbitration_fee_floor: 0,
            referral_share_bps: 0,
        };
        env.storage().instance().set(&DataKey::Config, &config);
        env.storage().instance().set(&DataKey::JobCount, &0u64);
        bump_instance(&env);
        Ok(())
    }

    /// Contract version, so an upgrade is visible on chain.
    pub fn version(_env: Env) -> String {
        String::from_str(&_env, "1.0.0")
    }

    // ---------------------------------------------------------------- jobs

    /// Create a job judged by the house arbiter at the house fee.
    #[allow(clippy::too_many_arguments)]
    pub fn create_job(
        env: Env,
        buyer: Address,
        seller: Address,
        amount: i128,
        terms_hash: BytesN<32>,
        delivery_deadline: u64,
        review_window: u64,
    ) -> Result<u64, Error> {
        buyer.require_auth();
        let cfg = load_config(&env)?;
        let job_id = create_job_inner(
            &env,
            &cfg,
            &buyer,
            &seller,
            amount,
            &terms_hash,
            delivery_deadline,
            review_window,
        )?;
        lock_terms(
            &env,
            &cfg,
            job_id,
            cfg.arbiter.clone(),
            cfg.arbitration_fee_bps,
            BPS_DENOMINATOR,
            None,
        )?;
        Ok(job_id)
    }

    /// Create a job judged by a listed arbiter of the buyer's choosing, at that
    /// arbiter's listed fee. Neither party may be its own judge.
    #[allow(clippy::too_many_arguments)]
    pub fn create_job_with_arbiter(
        env: Env,
        buyer: Address,
        seller: Address,
        amount: i128,
        terms_hash: BytesN<32>,
        delivery_deadline: u64,
        review_window: u64,
        chosen_arbiter: Address,
    ) -> Result<u64, Error> {
        buyer.require_auth();
        let cfg = load_config(&env)?;
        let (judge, fee, cut) =
            resolve_judge(&env, &cfg, &buyer, &seller, Some(chosen_arbiter))?;
        let job_id = create_job_inner(
            &env,
            &cfg,
            &buyer,
            &seller,
            amount,
            &terms_hash,
            delivery_deadline,
            review_window,
        )?;
        lock_terms(&env, &cfg, job_id, judge, fee, cut, None)?;
        Ok(job_id)
    }

    /// Create a job brought by a referrer. The referrer is paid
    /// `referral_share_bps` of whatever the protocol earns on this job.
    /// Pass `None` as `chosen_arbiter` for the house arbiter.
    #[allow(clippy::too_many_arguments)]
    pub fn create_job_with_referrer(
        env: Env,
        buyer: Address,
        seller: Address,
        amount: i128,
        terms_hash: BytesN<32>,
        delivery_deadline: u64,
        review_window: u64,
        chosen_arbiter: Option<Address>,
        referrer: Address,
    ) -> Result<u64, Error> {
        buyer.require_auth();
        let cfg = load_config(&env)?;
        if referrer == buyer || referrer == seller {
            return Err(Error::PartyCannotRefer);
        }
        let (judge, fee, cut) = resolve_judge(&env, &cfg, &buyer, &seller, chosen_arbiter)?;
        let job_id = create_job_inner(
            &env,
            &cfg,
            &buyer,
            &seller,
            amount,
            &terms_hash,
            delivery_deadline,
            review_window,
        )?;
        lock_terms(&env, &cfg, job_id, judge, fee, cut, Some(referrer.clone()))?;
        JobReferred {
            job_id,
            referrer,
            referral_share_bps: cfg.referral_share_bps,
        }
        .publish(&env);
        Ok(job_id)
    }

    /// Open one job per milestone, in order, for the same seller and arbiter.
    /// Deadlines must strictly increase. Fund each job afterwards.
    pub fn create_milestones(
        env: Env,
        buyer: Address,
        seller: Address,
        plan_hash: BytesN<32>,
        milestones: Vec<Milestone>,
        review_window: u64,
        chosen_arbiter: Option<Address>,
    ) -> Result<u64, Error> {
        buyer.require_auth();
        let cfg = load_config(&env)?;
        if plan_hash == zero_hash(&env) {
            return Err(Error::ZeroPlanHash);
        }
        let count = milestones.len();
        if count < 2 || count > MAX_MILESTONES {
            return Err(Error::BadMilestoneCount);
        }
        let (judge, fee, cut) = resolve_judge(&env, &cfg, &buyer, &seller, chosen_arbiter)?;

        let current: u64 = env
            .storage()
            .instance()
            .get(&DataKey::JobCount)
            .unwrap_or(0);
        let first_job_id = current.checked_add(1).ok_or(Error::MathOverflow)?;
        let mut prev_deadline: u64 = 0;
        let mut total: i128 = 0;
        for index in 0..count {
            let milestone = milestones.get(index).ok_or(Error::BadMilestoneCount)?;
            if index > 0 && milestone.delivery_deadline <= prev_deadline {
                return Err(Error::DeadlinesNotIncreasing);
            }
            prev_deadline = milestone.delivery_deadline;
            let job_id = create_job_inner(
                &env,
                &cfg,
                &buyer,
                &seller,
                milestone.amount,
                &milestone.terms_hash,
                milestone.delivery_deadline,
                review_window,
            )?;
            lock_terms(&env, &cfg, job_id, judge.clone(), fee, cut, None)?;
            let plan_key = DataKey::MilestonePlan(job_id);
            env.storage().persistent().set(&plan_key, &plan_hash);
            bump_persistent(&env, &plan_key);
            total = total.checked_add(milestone.amount).ok_or(Error::MathOverflow)?;
        }
        MilestonePlanCreated {
            plan_hash,
            first_job_id,
            count,
            total,
        }
        .publish(&env);
        Ok(first_job_id)
    }

    /// Move the job amount from the buyer into contract custody.
    pub fn fund(env: Env, job_id: u64, buyer: Address) -> Result<(), Error> {
        let mut cfg = load_config(&env)?;
        let mut job = load_job(&env, job_id)?;
        if job.state != JobState::Created {
            return Err(Error::InvalidState);
        }
        if buyer != job.buyer {
            return Err(Error::OnlyBuyer);
        }
        buyer.require_auth();
        let now = env.ledger().timestamp();
        if now >= job.delivery_deadline {
            return Err(Error::DeadlinePassed);
        }
        if cfg.new_jobs_paused {
            return Err(Error::NewJobsPaused);
        }
        if job.amount > cfg.max_job_amount {
            return Err(Error::AmountAboveCap);
        }
        let new_open_value = cfg
            .open_value
            .checked_add(job.amount)
            .ok_or(Error::MathOverflow)?;
        if new_open_value > cfg.max_open_value {
            return Err(Error::EscrowCapReached);
        }
        job.state = JobState::Funded;
        cfg.open_value = new_open_value;
        save_config(&env, &cfg);
        save_job(&env, job_id, &job);
        let token = TokenClient::new(&env, &cfg.token);
        token.transfer(&buyer, &env.current_contract_address(), &job.amount);
        JobFunded {
            job_id,
            amount: job.amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Cancel an unfunded job.
    pub fn cancel(env: Env, job_id: u64, buyer: Address) -> Result<(), Error> {
        let mut job = load_job(&env, job_id)?;
        if job.state != JobState::Created {
            return Err(Error::InvalidState);
        }
        if buyer != job.buyer {
            return Err(Error::OnlyBuyer);
        }
        buyer.require_auth();
        job.state = JobState::Cancelled;
        save_job(&env, job_id, &job);
        JobCancelled { job_id }.publish(&env);
        Ok(())
    }

    /// Seller commits to the delivered work by hash and, optionally, says where
    /// it lives. An empty `uri` records nothing; the hash alone still binds.
    pub fn deliver(
        env: Env,
        job_id: u64,
        seller: Address,
        deliverable_hash: BytesN<32>,
        uri: String,
    ) -> Result<(), Error> {
        let mut job = load_job(&env, job_id)?;
        if job.state != JobState::Funded {
            return Err(Error::InvalidState);
        }
        if seller != job.seller {
            return Err(Error::OnlySeller);
        }
        seller.require_auth();
        let now = env.ledger().timestamp();
        if now > job.delivery_deadline {
            return Err(Error::DeliveryDeadlinePassed);
        }
        if uri.len() > MAX_DELIVERABLE_URI_BYTES {
            return Err(Error::UriTooLong);
        }
        let review_deadline = now.checked_add(job.review_window).ok_or(Error::MathOverflow)?;
        job.state = JobState::Delivered;
        job.deliverable_hash = deliverable_hash.clone();
        job.delivered_at = now;
        save_job(&env, job_id, &job);
        JobDelivered {
            job_id,
            deliverable_hash,
            delivered_at: now,
            review_deadline,
        }
        .publish(&env);
        if uri.len() > 0 {
            let key = DataKey::DeliverableUri(job_id);
            env.storage().persistent().set(&key, &uri);
            bump_persistent(&env, &key);
            DeliverableLocated { job_id, uri }.publish(&env);
        }
        Ok(())
    }

    /// Buyer accepts the delivery; the seller is credited minus the platform fee.
    pub fn accept(env: Env, job_id: u64, buyer: Address) -> Result<(), Error> {
        let mut job = load_job(&env, job_id)?;
        if job.state != JobState::Delivered {
            return Err(Error::InvalidState);
        }
        if buyer != job.buyer {
            return Err(Error::OnlyBuyer);
        }
        buyer.require_auth();
        settle_accepted(&env, job_id, &mut job)
    }

    /// After the review window closes without a dispute, the delivery settles
    /// to the seller. Permissionless, so a keeper can close idle jobs.
    pub fn auto_accept(env: Env, job_id: u64) -> Result<(), Error> {
        let mut job = load_job(&env, job_id)?;
        if job.state != JobState::Delivered {
            return Err(Error::InvalidState);
        }
        let now = env.ledger().timestamp();
        let review_deadline = job
            .delivered_at
            .checked_add(job.review_window)
            .ok_or(Error::MathOverflow)?;
        if now < review_deadline {
            return Err(Error::ReviewWindowOpen);
        }
        settle_accepted(&env, job_id, &mut job)
    }

    /// Buyer disputes a delivery inside the review window and posts the dispute
    /// bond. The claim bundle hash is pinned on-chain so the ruling references
    /// fixed evidence.
    pub fn dispute(
        env: Env,
        job_id: u64,
        buyer: Address,
        dispute_hash: BytesN<32>,
        buyer_offer_bps: u32,
    ) -> Result<(), Error> {
        let mut job = load_job(&env, job_id)?;
        if job.state != JobState::Delivered {
            return Err(Error::InvalidState);
        }
        if buyer != job.buyer {
            return Err(Error::OnlyBuyer);
        }
        buyer.require_auth();
        let now = env.ledger().timestamp();
        let review_deadline = job
            .delivered_at
            .checked_add(job.review_window)
            .ok_or(Error::MathOverflow)?;
        if now > review_deadline {
            return Err(Error::ReviewWindowClosed);
        }
        if buyer_offer_bps > BPS_DENOMINATOR {
            return Err(Error::OfferTooHigh);
        }
        let bond = mul_bps(job.amount, DISPUTE_BOND_BPS)?;
        let response_deadline = now
            .checked_add(SELLER_RESPONSE_WINDOW)
            .ok_or(Error::MathOverflow)?;
        job.state = JobState::Disputed;
        job.dispute_hash = dispute_hash.clone();
        job.disputed_at = now;
        job.buyer_offer_bps = buyer_offer_bps;
        job.seller_ask_bps = BPS_DENOMINATOR;
        save_job(&env, job_id, &job);
        if bond > 0 {
            let cfg = load_config(&env)?;
            let token = TokenClient::new(&env, &cfg.token);
            token.transfer(&buyer, &env.current_contract_address(), &bond);
        }
        DisputeRaised {
            job_id,
            dispute_hash,
            disputed_at: now,
        }
        .publish(&env);
        DisputeBondPosted { job_id, bond }.publish(&env);
        BuyerOfferPinned {
            job_id,
            buyer_offer_bps,
        }
        .publish(&env);
        SellerResponseRequested {
            job_id,
            seller: job.seller.clone(),
            response_deadline,
        }
        .publish(&env);
        Ok(())
    }

    /// The bond a buyer posts to dispute this job.
    pub fn dispute_bond(env: Env, job_id: u64) -> Result<i128, Error> {
        let job = load_job(&env, job_id)?;
        mul_bps(job.amount, DISPUTE_BOND_BPS)
    }

    /// How a ruling splits the disputed amount and the buyer's bond.
    ///
    /// Loser pays: each side bears the arbitration fee in proportion to the
    /// share it lost. The buyer's share is paid out of its bond first, and the
    /// rest of the bond follows the award. A side can only pay out of what it
    /// receives; any shortfall falls on the other side.
    pub fn dispute_settlement(
        env: Env,
        amount: i128,
        bond: i128,
        fee: i128,
        seller_award_bps: u32,
    ) -> Result<DisputeSettlement, Error> {
        let _ = &env;
        if amount < 0 || bond < 0 || fee < 0 || fee > amount {
            return Err(Error::InvalidAmount);
        }
        if seller_award_bps > BPS_DENOMINATOR {
            return Err(Error::AwardTooHigh);
        }
        settlement_split(amount, bond, fee, seller_award_bps)
    }

    /// Seller pins the hash of its evidence bundle (proof the work was done
    /// properly) inside the response window. One response per dispute.
    pub fn respond(
        env: Env,
        job_id: u64,
        seller: Address,
        response_hash: BytesN<32>,
        seller_ask_bps: u32,
    ) -> Result<(), Error> {
        let mut job = load_job(&env, job_id)?;
        if job.state != JobState::Disputed {
            return Err(Error::InvalidState);
        }
        if seller != job.seller {
            return Err(Error::OnlySeller);
        }
        seller.require_auth();
        if response_hash == zero_hash(&env) {
            return Err(Error::ZeroResponseHash);
        }
        if seller_ask_bps > BPS_DENOMINATOR {
            return Err(Error::AskTooHigh);
        }
        if job.responded_at != 0 {
            return Err(Error::AlreadyResponded);
        }
        let now = env.ledger().timestamp();
        let window_end = job
            .disputed_at
            .checked_add(SELLER_RESPONSE_WINDOW)
            .ok_or(Error::MathOverflow)?;
        if now > window_end {
            return Err(Error::ResponseWindowClosed);
        }
        job.responded_at = now;
        job.response_hash = response_hash.clone();
        job.seller_ask_bps = seller_ask_bps;
        save_job(&env, job_id, &job);
        SellerResponded {
            job_id,
            response_hash,
            seller_ask_bps,
            responded_at: now,
        }
        .publish(&env);
        Ok(())
    }

    /// The range an award must fall in: between the buyer's offer and the
    /// seller's ask, whichever way round they are.
    pub fn award_bounds(env: Env, job_id: u64) -> Result<AwardBounds, Error> {
        let job = load_job(&env, job_id)?;
        let (low_bps, high_bps) = bounds(&job);
        Ok(AwardBounds { low_bps, high_bps })
    }

    /// When the evidence record for a dispute closed: the seller's response
    /// time, or the end of the response window if the seller stayed silent.
    /// Zero while the window is still open and the seller has not responded.
    pub fn evidence_closed_at(env: Env, job_id: u64) -> Result<u64, Error> {
        let job = load_job(&env, job_id)?;
        Ok(evidence_closed_at_of(&job, env.ledger().timestamp()))
    }

    /// Executes an arbiter verdict. Only the arbiter recorded for the job can
    /// authorize it. The award must fall inside the parties' final offers, the
    /// verdict must bind the pinned dispute hash, and the seller must have been
    /// heard before the ruling was issued.
    pub fn resolve(
        env: Env,
        job_id: u64,
        arbiter: Address,
        verdict: Verdict,
    ) -> Result<(), Error> {
        let mut cfg = load_config(&env)?;
        let mut job = load_job(&env, job_id)?;
        if job.state != JobState::Disputed {
            return Err(Error::InvalidState);
        }
        if arbiter != job.arbiter {
            return Err(Error::OnlyArbiter);
        }
        arbiter.require_auth();
        if verdict.job_id != job_id {
            return Err(Error::JobIdMismatch);
        }
        if verdict.evidence_hash != job.dispute_hash {
            return Err(Error::EvidenceNotPinned);
        }
        if verdict.seller_award_bps > BPS_DENOMINATOR {
            return Err(Error::AwardTooHigh);
        }
        let (low, high) = bounds(&job);
        if verdict.seller_award_bps < low || verdict.seller_award_bps > high {
            return Err(Error::AwardOutsideOffers);
        }
        let now = env.ledger().timestamp();
        if verdict.issued_at > now {
            return Err(Error::VerdictNotYetValid);
        }
        if now > verdict.valid_until {
            return Err(Error::VerdictExpired);
        }
        let closed_at = evidence_closed_at_of(&job, now);
        if closed_at == 0 {
            return Err(Error::SellerResponseWindowOpen);
        }
        if verdict.issued_at < closed_at {
            return Err(Error::VerdictPredatesSellerEvidence);
        }
        let lapse_at = closed_at
            .checked_add(ARBITRATION_WINDOW)
            .ok_or(Error::MathOverflow)?;
        if now > lapse_at {
            return Err(Error::ArbitrationWindowLapsed);
        }

        let digest = compute_verdict_digest(&env, &verdict);
        let extras = load_extras(&env, job_id);
        let fee = arbitration_fee_of(&job, &extras)?;
        let bond = mul_bps(job.amount, DISPUTE_BOND_BPS)?;
        let split = settlement_split(job.amount, bond, fee, verdict.seller_award_bps)?;

        job.state = JobState::Settled;
        job.verdict_hash = digest.clone();
        cfg.open_value = cfg
            .open_value
            .checked_sub(job.amount)
            .ok_or(Error::MathOverflow)?;
        save_config(&env, &cfg);
        save_job(&env, job_id, &job);
        add_credit(&env, &job.seller, split.seller_amount)?;
        add_credit(&env, &job.buyer, split.buyer_amount)?;
        pay_arbitration_fee(&env, &cfg, &job, &extras, job_id, fee)?;

        DisputeBondSettled {
            job_id,
            forfeited_to_seller: split.bond_to_seller,
        }
        .publish(&env);
        VerdictResolved {
            job_id,
            seller_award_bps: verdict.seller_award_bps,
            seller_amount: split.seller_amount,
            buyer_amount: split.buyer_amount,
            arbitration_fee: fee,
            evidence_hash: verdict.evidence_hash.clone(),
            rationale_hash: verdict.rationale_hash.clone(),
            verdict_digest: digest,
        }
        .publish(&env);
        Ok(())
    }

    /// Closes a dispute the arbiter never ruled on. Permissionless: after the
    /// arbitration window past the close of evidence, the job settles at the
    /// midpoint of the parties' offers with no fee, and the bond goes back.
    pub fn settle_lapsed(env: Env, job_id: u64) -> Result<(), Error> {
        let mut cfg = load_config(&env)?;
        let mut job = load_job(&env, job_id)?;
        if job.state != JobState::Disputed {
            return Err(Error::InvalidState);
        }
        let now = env.ledger().timestamp();
        let closed_at = evidence_closed_at_of(&job, now);
        if closed_at == 0 {
            return Err(Error::ArbitrationWindowOpen);
        }
        let lapse_at = closed_at
            .checked_add(ARBITRATION_WINDOW)
            .ok_or(Error::MathOverflow)?;
        if now <= lapse_at {
            return Err(Error::ArbitrationWindowOpen);
        }
        let (low, high) = bounds(&job);
        let midpoint = (low + high) / 2;
        let seller_amount = mul_bps(job.amount, midpoint)?;
        let buyer_amount = job
            .amount
            .checked_sub(seller_amount)
            .ok_or(Error::MathOverflow)?;
        let bond = mul_bps(job.amount, DISPUTE_BOND_BPS)?;

        job.state = JobState::Settled;
        cfg.open_value = cfg
            .open_value
            .checked_sub(job.amount)
            .ok_or(Error::MathOverflow)?;
        save_config(&env, &cfg);
        save_job(&env, job_id, &job);
        add_credit(&env, &job.seller, seller_amount)?;
        add_credit(
            &env,
            &job.buyer,
            buyer_amount.checked_add(bond).ok_or(Error::MathOverflow)?,
        )?;
        DisputeBondSettled {
            job_id,
            forfeited_to_seller: 0,
        }
        .publish(&env);
        DisputeLapsed {
            job_id,
            seller_amount,
            buyer_amount,
        }
        .publish(&env);
        Ok(())
    }

    /// The fee a ruling on this job charges: its locked rate, raised to its
    /// locked floor when the rate is not zero, never more than the job amount.
    /// An arbiter listed at a zero fee stays free.
    pub fn arbitration_fee(env: Env, job_id: u64) -> Result<i128, Error> {
        let job = load_job(&env, job_id)?;
        let extras = load_extras(&env, job_id);
        arbitration_fee_of(&job, &extras)
    }

    /// Refunds the buyer when the seller misses the delivery deadline.
    /// Permissionless, so a keeper can release stuck funds.
    pub fn refund_expired(env: Env, job_id: u64) -> Result<(), Error> {
        let mut cfg = load_config(&env)?;
        let mut job = load_job(&env, job_id)?;
        if job.state != JobState::Funded {
            return Err(Error::InvalidState);
        }
        let now = env.ledger().timestamp();
        if now <= job.delivery_deadline {
            return Err(Error::DeadlinePassed);
        }
        job.state = JobState::Refunded;
        cfg.open_value = cfg
            .open_value
            .checked_sub(job.amount)
            .ok_or(Error::MathOverflow)?;
        save_config(&env, &cfg);
        save_job(&env, job_id, &job);
        add_credit(&env, &job.buyer, job.amount)?;
        JobRefunded {
            job_id,
            amount: job.amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Pull payment: pays the caller everything credited to it.
    pub fn withdraw(env: Env, account: Address) -> Result<i128, Error> {
        account.require_auth();
        let key = DataKey::Credits(account.clone());
        let amount: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if amount <= 0 {
            return Err(Error::NothingToWithdraw);
        }
        env.storage().persistent().remove(&key);
        let cfg = load_config(&env)?;
        let token = TokenClient::new(&env, &cfg.token);
        token.transfer(&env.current_contract_address(), &account, &amount);
        Withdrawal { account, amount }.publish(&env);
        Ok(amount)
    }

    // --------------------------------------------------------------- views

    /// Id the next `create_job` will mint.
    pub fn next_job_id(env: Env) -> Result<u64, Error> {
        let current: u64 = env
            .storage()
            .instance()
            .get(&DataKey::JobCount)
            .unwrap_or(0);
        current.checked_add(1).ok_or(Error::MathOverflow)
    }

    pub fn get_job(env: Env, job_id: u64) -> Result<Job, Error> {
        load_job(&env, job_id)
    }

    pub fn job_extras(env: Env, job_id: u64) -> Result<JobExtras, Error> {
        if !env.storage().persistent().has(&DataKey::Job(job_id)) {
            return Err(Error::JobNotFound);
        }
        Ok(load_extras(&env, job_id))
    }

    pub fn get_credits(env: Env, account: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::Credits(account))
            .unwrap_or(0)
    }

    pub fn deliverable_uri(env: Env, job_id: u64) -> Option<String> {
        env.storage()
            .persistent()
            .get(&DataKey::DeliverableUri(job_id))
    }

    pub fn milestone_plan_of(env: Env, job_id: u64) -> Option<BytesN<32>> {
        env.storage()
            .persistent()
            .get(&DataKey::MilestonePlan(job_id))
    }

    pub fn get_arbiter_listing(env: Env, arbiter: Address) -> Option<ArbiterListing> {
        env.storage()
            .persistent()
            .get(&DataKey::ArbiterListing(arbiter))
    }

    pub fn get_config(env: Env) -> Result<Config, Error> {
        load_config(&env)
    }

    /// The digest the contract records for a verdict. Bound to this contract
    /// address and every field of the ruling.
    pub fn verdict_digest(env: Env, verdict: Verdict) -> BytesN<32> {
        compute_verdict_digest(&env, &verdict)
    }

    // ------------------------------------------------------------ arbiters

    /// Lists the caller as an arbiter, or updates its fee and metadata. A fee
    /// change reaches only jobs created afterwards.
    pub fn list_arbiter(
        env: Env,
        arbiter: Address,
        fee_bps: u32,
        metadata_uri: String,
    ) -> Result<(), Error> {
        arbiter.require_auth();
        if fee_bps > MAX_ARBITRATION_FEE_BPS {
            return Err(Error::FeeTooHigh);
        }
        if metadata_uri.len() > MAX_METADATA_URI_BYTES {
            return Err(Error::MetadataTooLong);
        }
        let listing = ArbiterListing {
            active: true,
            fee_bps,
            metadata_uri: metadata_uri.clone(),
        };
        let key = DataKey::ArbiterListing(arbiter.clone());
        env.storage().persistent().set(&key, &listing);
        bump_persistent(&env, &key);
        ArbiterListed {
            arbiter,
            fee_bps,
            metadata_uri,
        }
        .publish(&env);
        Ok(())
    }

    /// Stops new jobs naming the caller. Jobs it already judges are unaffected.
    pub fn delist_arbiter(env: Env, arbiter: Address) -> Result<(), Error> {
        arbiter.require_auth();
        let key = DataKey::ArbiterListing(arbiter.clone());
        let listing: ArbiterListing = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotListed)?;
        if !listing.active {
            return Err(Error::NotListed);
        }
        let updated = ArbiterListing {
            active: false,
            fee_bps: listing.fee_bps,
            metadata_uri: listing.metadata_uri,
        };
        env.storage().persistent().set(&key, &updated);
        bump_persistent(&env, &key);
        ArbiterDelisted { arbiter }.publish(&env);
        Ok(())
    }

    // --------------------------------------------------------------- admin

    pub fn set_arbiter(env: Env, new_arbiter: Address) -> Result<(), Error> {
        let mut cfg = require_owner(&env)?;
        cfg.arbiter = new_arbiter.clone();
        save_config(&env, &cfg);
        ArbiterUpdated {
            arbiter: new_arbiter,
        }
        .publish(&env);
        Ok(())
    }

    pub fn set_treasury(env: Env, new_treasury: Address) -> Result<(), Error> {
        let mut cfg = require_owner(&env)?;
        cfg.treasury = new_treasury.clone();
        save_config(&env, &cfg);
        TreasuryUpdated {
            treasury: new_treasury,
        }
        .publish(&env);
        Ok(())
    }

    pub fn set_fees(
        env: Env,
        platform_fee_bps: u32,
        arbitration_fee_bps: u32,
    ) -> Result<(), Error> {
        let mut cfg = require_owner(&env)?;
        if platform_fee_bps > MAX_PLATFORM_FEE_BPS || arbitration_fee_bps > MAX_ARBITRATION_FEE_BPS
        {
            return Err(Error::FeeTooHigh);
        }
        cfg.platform_fee_bps = platform_fee_bps;
        cfg.arbitration_fee_bps = arbitration_fee_bps;
        save_config(&env, &cfg);
        FeesUpdated {
            platform_fee_bps,
            arbitration_fee_bps,
        }
        .publish(&env);
        Ok(())
    }

    pub fn set_protocol_cut(env: Env, protocol_cut_bps: u32) -> Result<(), Error> {
        let mut cfg = require_owner(&env)?;
        if protocol_cut_bps > MAX_PROTOCOL_CUT_BPS {
            return Err(Error::ProtocolCutTooHigh);
        }
        cfg.protocol_cut_bps = protocol_cut_bps;
        save_config(&env, &cfg);
        ProtocolCutUpdated { protocol_cut_bps }.publish(&env);
        Ok(())
    }

    pub fn set_new_jobs_paused(env: Env, paused: bool) -> Result<(), Error> {
        let mut cfg = require_owner(&env)?;
        cfg.new_jobs_paused = paused;
        save_config(&env, &cfg);
        NewJobsPaused { paused }.publish(&env);
        Ok(())
    }

    pub fn set_limits(env: Env, max_job_amount: i128, max_open_value: i128) -> Result<(), Error> {
        let mut cfg = require_owner(&env)?;
        if max_job_amount <= 0 || max_open_value <= 0 {
            return Err(Error::CapZero);
        }
        cfg.max_job_amount = max_job_amount;
        cfg.max_open_value = max_open_value;
        save_config(&env, &cfg);
        LimitsUpdated {
            max_job_amount,
            max_open_value,
        }
        .publish(&env);
        Ok(())
    }

    pub fn set_arbitration_fee_floor(env: Env, floor: i128) -> Result<(), Error> {
        let mut cfg = require_owner(&env)?;
        if floor < 0 {
            return Err(Error::FloorNegative);
        }
        cfg.arbitration_fee_floor = floor;
        save_config(&env, &cfg);
        ArbitrationFeeFloorUpdated {
            arbitration_fee_floor: floor,
        }
        .publish(&env);
        Ok(())
    }

    pub fn set_referral_share(env: Env, referral_share_bps: u32) -> Result<(), Error> {
        let mut cfg = require_owner(&env)?;
        if referral_share_bps > MAX_REFERRAL_SHARE_BPS {
            return Err(Error::ReferralShareTooHigh);
        }
        cfg.referral_share_bps = referral_share_bps;
        save_config(&env, &cfg);
        ReferralShareUpdated {
            referral_share_bps,
        }
        .publish(&env);
        Ok(())
    }

    /// Owner-only contract upgrade. The owner key is the escrow's main trust
    /// assumption today.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) -> Result<(), Error> {
        let _cfg = require_owner(&env)?;
        env.deployer()
            .update_current_contract_wasm(new_wasm_hash.clone());
        Upgraded { new_wasm_hash }.publish(&env);
        Ok(())
    }
}

// --- Internal helpers --------------------------------------------------------

fn zero_hash(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[0u8; 32])
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND_TO);
}

fn bump_persistent(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND_TO);
}

fn load_config(env: &Env) -> Result<Config, Error> {
    env.storage()
        .instance()
        .get(&DataKey::Config)
        .ok_or(Error::NotInitialized)
}

fn save_config(env: &Env, cfg: &Config) {
    env.storage().instance().set(&DataKey::Config, cfg);
    bump_instance(env);
}

fn require_owner(env: &Env) -> Result<Config, Error> {
    let cfg = load_config(env)?;
    cfg.owner.require_auth();
    Ok(cfg)
}

fn load_job(env: &Env, job_id: u64) -> Result<Job, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Job(job_id))
        .ok_or(Error::JobNotFound)
}

fn save_job(env: &Env, job_id: u64, job: &Job) {
    let key = DataKey::Job(job_id);
    env.storage().persistent().set(&key, job);
    bump_persistent(env, &key);
}

fn load_extras(env: &Env, job_id: u64) -> JobExtras {
    env.storage()
        .persistent()
        .get(&DataKey::JobExtras(job_id))
        .unwrap_or(JobExtras {
            referrer: None,
            referral_share_bps: 0,
            arbitration_fee_floor: 0,
        })
}

fn load_listing(env: &Env, arbiter: &Address) -> Option<ArbiterListing> {
    env.storage()
        .persistent()
        .get(&DataKey::ArbiterListing(arbiter.clone()))
}

/// Floor multiplication by basis points (bps / 10000).
fn mul_bps(amount: i128, bps: u32) -> Result<i128, Error> {
    amount
        .checked_mul(bps as i128)
        .ok_or(Error::MathOverflow)
        .map(|value| value / BPS_DENOMINATOR as i128)
}

fn add_credit(env: &Env, account: &Address, amount: i128) -> Result<(), Error> {
    if amount <= 0 {
        return Ok(());
    }
    let key = DataKey::Credits(account.clone());
    let current: i128 = env.storage().persistent().get(&key).unwrap_or(0);
    let next = current.checked_add(amount).ok_or(Error::MathOverflow)?;
    env.storage().persistent().set(&key, &next);
    bump_persistent(env, &key);
    Ok(())
}

/// Everything the protocol earns on a job goes through here, so the job's
/// referrer, if it has one, is paid its locked share of all of it.
fn credit_protocol(
    env: &Env,
    cfg: &Config,
    extras: &JobExtras,
    job_id: u64,
    amount: i128,
) -> Result<(), Error> {
    if amount <= 0 {
        return Ok(());
    }
    let mut referral: i128 = 0;
    if let Some(referrer) = extras.referrer.clone() {
        referral = mul_bps(amount, extras.referral_share_bps)?;
        if referral > 0 {
            add_credit(env, &referrer, referral)?;
            ReferralPaid {
                job_id,
                referrer,
                amount: referral,
            }
            .publish(env);
        }
    }
    add_credit(
        env,
        &cfg.treasury,
        amount.checked_sub(referral).ok_or(Error::MathOverflow)?,
    )
}

fn pay_arbitration_fee(
    env: &Env,
    cfg: &Config,
    job: &Job,
    extras: &JobExtras,
    job_id: u64,
    fee: i128,
) -> Result<(), Error> {
    if fee <= 0 {
        return Ok(());
    }
    let protocol_share = mul_bps(fee, job.protocol_cut_bps)?;
    credit_protocol(env, cfg, extras, job_id, protocol_share)?;
    add_credit(
        env,
        &job.arbiter,
        fee.checked_sub(protocol_share).ok_or(Error::MathOverflow)?,
    )
}

fn arbitration_fee_of(job: &Job, extras: &JobExtras) -> Result<i128, Error> {
    if job.arbitration_fee_bps == 0 {
        return Ok(0);
    }
    let mut fee = mul_bps(job.amount, job.arbitration_fee_bps)?;
    if fee < extras.arbitration_fee_floor {
        fee = extras.arbitration_fee_floor;
    }
    if fee > job.amount {
        fee = job.amount;
    }
    Ok(fee)
}

fn bounds(job: &Job) -> (u32, u32) {
    if job.buyer_offer_bps <= job.seller_ask_bps {
        (job.buyer_offer_bps, job.seller_ask_bps)
    } else {
        (job.seller_ask_bps, job.buyer_offer_bps)
    }
}

fn evidence_closed_at_of(job: &Job, now: u64) -> u64 {
    if job.responded_at != 0 {
        return job.responded_at;
    }
    let deadline = job.disputed_at.saturating_add(SELLER_RESPONSE_WINDOW);
    if now > deadline {
        deadline
    } else {
        0
    }
}

fn settlement_split(
    amount: i128,
    bond: i128,
    fee: i128,
    seller_award_bps: u32,
) -> Result<DisputeSettlement, Error> {
    let seller_gross = mul_bps(amount, seller_award_bps)?;
    let mut seller_fee = mul_bps(fee, BPS_DENOMINATOR - seller_award_bps)?;
    let mut buyer_fee = fee.checked_sub(seller_fee).ok_or(Error::MathOverflow)?;
    if seller_fee > seller_gross {
        buyer_fee = buyer_fee
            .checked_add(seller_fee - seller_gross)
            .ok_or(Error::MathOverflow)?;
        seller_fee = seller_gross;
    }
    let from_bond = if buyer_fee < bond { buyer_fee } else { bond };
    buyer_fee = buyer_fee.checked_sub(from_bond).ok_or(Error::MathOverflow)?;
    let buyer_gross = amount.checked_sub(seller_gross).ok_or(Error::MathOverflow)?;
    if buyer_fee > buyer_gross {
        seller_fee = seller_fee
            .checked_add(buyer_fee - buyer_gross)
            .ok_or(Error::MathOverflow)?;
        buyer_fee = buyer_gross;
    }
    let bond_remaining = bond.checked_sub(from_bond).ok_or(Error::MathOverflow)?;
    let bond_to_seller = mul_bps(bond_remaining, seller_award_bps)?;
    let seller_amount = seller_gross
        .checked_sub(seller_fee)
        .ok_or(Error::MathOverflow)?
        .checked_add(bond_to_seller)
        .ok_or(Error::MathOverflow)?;
    let buyer_amount = buyer_gross
        .checked_sub(buyer_fee)
        .ok_or(Error::MathOverflow)?
        .checked_add(
            bond_remaining
                .checked_sub(bond_to_seller)
                .ok_or(Error::MathOverflow)?,
        )
        .ok_or(Error::MathOverflow)?;
    Ok(DisputeSettlement {
        seller_amount,
        buyer_amount,
        bond_to_seller,
    })
}

fn resolve_judge(
    env: &Env,
    cfg: &Config,
    buyer: &Address,
    seller: &Address,
    chosen: Option<Address>,
) -> Result<(Address, u32, u32), Error> {
    match chosen {
        Some(arbiter) => {
            let listing = load_listing(env, &arbiter).ok_or(Error::ArbiterNotListed)?;
            if !listing.active {
                return Err(Error::ArbiterNotListed);
            }
            if &arbiter == buyer || &arbiter == seller {
                return Err(Error::PartyCannotJudge);
            }
            Ok((arbiter, listing.fee_bps, cfg.protocol_cut_bps))
        }
        None => Ok((cfg.arbiter.clone(), cfg.arbitration_fee_bps, BPS_DENOMINATOR)),
    }
}

#[allow(clippy::too_many_arguments)]
fn create_job_inner(
    env: &Env,
    cfg: &Config,
    buyer: &Address,
    seller: &Address,
    amount: i128,
    terms_hash: &BytesN<32>,
    delivery_deadline: u64,
    review_window: u64,
) -> Result<u64, Error> {
    if cfg.new_jobs_paused {
        return Err(Error::NewJobsPaused);
    }
    if seller == buyer {
        return Err(Error::InvalidSeller);
    }
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    if amount > cfg.max_job_amount {
        return Err(Error::AmountAboveCap);
    }
    let now = env.ledger().timestamp();
    if delivery_deadline <= now {
        return Err(Error::DeadlineInPast);
    }
    if review_window == 0 {
        return Err(Error::InvalidReviewWindow);
    }
    if review_window > MAX_REVIEW_WINDOW {
        return Err(Error::ReviewWindowTooLong);
    }

    let current: u64 = env
        .storage()
        .instance()
        .get(&DataKey::JobCount)
        .unwrap_or(0);
    let job_id = current.checked_add(1).ok_or(Error::MathOverflow)?;
    env.storage().instance().set(&DataKey::JobCount, &job_id);

    let job = Job {
        buyer: buyer.clone(),
        seller: seller.clone(),
        amount,
        delivery_deadline,
        review_window,
        delivered_at: 0,
        state: JobState::Created,
        terms_hash: terms_hash.clone(),
        deliverable_hash: zero_hash(env),
        dispute_hash: zero_hash(env),
        verdict_hash: zero_hash(env),
        disputed_at: 0,
        responded_at: 0,
        response_hash: zero_hash(env),
        arbiter: cfg.arbiter.clone(),
        platform_fee_bps: 0,
        arbitration_fee_bps: 0,
        protocol_cut_bps: 0,
        buyer_offer_bps: 0,
        seller_ask_bps: BPS_DENOMINATOR,
    };
    save_job(env, job_id, &job);
    JobCreated {
        job_id,
        buyer: buyer.clone(),
        seller: seller.clone(),
        amount,
        terms_hash: terms_hash.clone(),
        delivery_deadline,
        review_window,
    }
    .publish(env);
    Ok(job_id)
}

#[allow(clippy::too_many_arguments)]
fn lock_terms(
    env: &Env,
    cfg: &Config,
    job_id: u64,
    judge: Address,
    arbitration_fee_bps: u32,
    protocol_cut_bps: u32,
    referrer: Option<Address>,
) -> Result<(), Error> {
    let mut job = load_job(env, job_id)?;
    job.arbiter = judge.clone();
    job.platform_fee_bps = cfg.platform_fee_bps;
    job.arbitration_fee_bps = arbitration_fee_bps;
    job.protocol_cut_bps = protocol_cut_bps;
    save_job(env, job_id, &job);

    let extras = JobExtras {
        referrer,
        referral_share_bps: cfg.referral_share_bps,
        arbitration_fee_floor: cfg.arbitration_fee_floor,
    };
    let extras_key = DataKey::JobExtras(job_id);
    env.storage().persistent().set(&extras_key, &extras);
    bump_persistent(env, &extras_key);

    JobTermsLocked {
        job_id,
        arbiter: judge,
        platform_fee_bps: job.platform_fee_bps,
        arbitration_fee_bps,
        protocol_cut_bps,
        arbitration_fee_floor: cfg.arbitration_fee_floor,
    }
    .publish(env);
    Ok(())
}

fn settle_accepted(env: &Env, job_id: u64, job: &mut Job) -> Result<(), Error> {
    let mut cfg = load_config(env)?;
    let fee = mul_bps(job.amount, job.platform_fee_bps)?;
    let seller_amount = job.amount.checked_sub(fee).ok_or(Error::MathOverflow)?;
    let extras = load_extras(env, job_id);
    job.state = JobState::Settled;
    cfg.open_value = cfg
        .open_value
        .checked_sub(job.amount)
        .ok_or(Error::MathOverflow)?;
    save_config(env, &cfg);
    save_job(env, job_id, job);
    add_credit(env, &job.seller, seller_amount)?;
    credit_protocol(env, &cfg, &extras, job_id, fee)?;
    JobAccepted {
        job_id,
        seller_amount,
        platform_fee: fee,
    }
    .publish(env);
    Ok(())
}

fn compute_verdict_digest(env: &Env, verdict: &Verdict) -> BytesN<32> {
    let mut buf = Bytes::from_slice(env, VERDICT_DOMAIN);
    let contract_str = env.current_contract_address().to_string();
    buf.append(&contract_str.to_bytes());
    buf.append(&Bytes::from_slice(env, &verdict.job_id.to_be_bytes()));
    buf.append(&Bytes::from_slice(env, &verdict.seller_award_bps.to_be_bytes()));
    buf.append(&Bytes::from_slice(env, &verdict.evidence_hash.to_array()));
    buf.append(&Bytes::from_slice(env, &verdict.rationale_hash.to_array()));
    buf.append(&Bytes::from_slice(env, &verdict.issued_at.to_be_bytes()));
    buf.append(&Bytes::from_slice(env, &verdict.valid_until.to_be_bytes()));
    env.crypto().sha256(&buf).to_bytes()
}
