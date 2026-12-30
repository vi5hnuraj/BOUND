//! Integration tests for the bounded settlement escrow.
//!
//! A local Stellar Asset Contract stands in for Testnet USDC. All arithmetic is
//! in token base units (7 decimals for USDC, so 1 USDC = 10_000_000).

use bounded_escrow::{
    BoundedEscrow, BoundedEscrowClient, Error, JobState, Milestone, Verdict, ARBITRATION_WINDOW,
    BPS_DENOMINATOR, DISPUTE_BOND_BPS, SELLER_RESPONSE_WINDOW,
};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{self, StellarAssetClient},
    Address, BytesN, Env, String,
};

const NOW: u64 = 1_800_000_000;
const UNIT: i128 = 10_000_000;
const AMOUNT: i128 = 10 * UNIT;
const PLATFORM_BPS: u32 = 250; // 2.5%
const ARBITRATION_BPS: u32 = 500; // 5%
const DAY: u64 = 86_400;

macro_rules! assert_contract_err {
    ($expr:expr, $err:expr) => {{
        let result = $expr;
        assert!(
            matches!(&result, Err(Ok(e)) if *e == $err),
            "expected contract error {:?}, got a different result",
            $err
        );
    }};
}

struct Ctx<'a> {
    escrow: BoundedEscrowClient<'a>,
    contract: Address,
    token: token::Client<'a>,
    token_admin: StellarAssetClient<'a>,
    owner: Address,
    arbiter: Address,
    treasury: Address,
    buyer: Address,
    seller: Address,
    referrer: Address,
    stranger: Address,
}

fn setup(env: &Env) -> Ctx<'_> {
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);

    let admin = Address::generate(env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let token = sac.address();
    let token_admin = StellarAssetClient::new(env, &token);

    let owner = Address::generate(env);
    let arbiter = Address::generate(env);
    let treasury = Address::generate(env);
    let contract = env.register(
        BoundedEscrow,
        (
            token.clone(),
            owner.clone(),
            arbiter.clone(),
            treasury.clone(),
            PLATFORM_BPS,
            ARBITRATION_BPS,
        ),
    );
    let escrow = BoundedEscrowClient::new(env, &contract);

    let buyer = Address::generate(env);
    let seller = Address::generate(env);
    let referrer = Address::generate(env);
    let stranger = Address::generate(env);
    token_admin.mint(&buyer, &(AMOUNT * 20));
    token_admin.mint(&stranger, &(AMOUNT * 20));

    Ctx {
        escrow,
        contract,
        token: token::Client::new(env, &token),
        token_admin,
        owner,
        arbiter,
        treasury,
        buyer,
        seller,
        referrer,
        stranger,
    }
}

fn h(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

fn empty(env: &Env) -> String {
    String::from_str(env, "")
}

fn create(env: &Env, ctx: &Ctx, amount: i128) -> u64 {
    let deadline = env.ledger().timestamp() + DAY;
    ctx.escrow
        .create_job(&ctx.buyer, &ctx.seller, &amount, &h(env, 1), &deadline, &3_600)
}

fn open_job(env: &Env, ctx: &Ctx, amount: i128) -> u64 {
    let id = create(env, ctx, amount);
    ctx.escrow.fund(&id, &ctx.buyer);
    id
}

fn deliver(env: &Env, ctx: &Ctx, id: u64) {
    ctx.escrow
        .deliver(&id, &ctx.seller, &h(env, 9), &empty(env));
}

fn verdict(
    env: &Env,
    job_id: u64,
    award: u32,
    evidence: &BytesN<32>,
    issued_at: u64,
    valid_until: u64,
) -> Verdict {
    Verdict {
        job_id,
        seller_award_bps: award,
        evidence_hash: evidence.clone(),
        rationale_hash: h(env, 7),
        issued_at,
        valid_until,
    }
}

/// Open a dispute on `id` with the given buyer offer and return the dispute hash.
fn dispute(env: &Env, ctx: &Ctx, id: u64, offer: u32) -> BytesN<32> {
    let dispute_hash = h(env, 5);
    ctx.escrow
        .dispute(&id, &ctx.buyer, &dispute_hash, &offer);
    dispute_hash
}

// --- config & creation -------------------------------------------------------

#[test]
fn version_and_initial_config() {
    let env = Env::default();
    let ctx = setup(&env);
    assert_eq!(ctx.escrow.version(), String::from_str(&env, "1.0.0"));

    let cfg = ctx.escrow.get_config();
    assert_eq!(cfg.token, ctx.token.address);
    assert_eq!(cfg.owner, ctx.owner);
    assert_eq!(cfg.arbiter, ctx.arbiter);
    assert_eq!(cfg.treasury, ctx.treasury);
    assert_eq!(cfg.platform_fee_bps, PLATFORM_BPS);
    assert_eq!(cfg.arbitration_fee_bps, ARBITRATION_BPS);
    assert_eq!(cfg.protocol_cut_bps, 2_000);
    assert!(!cfg.new_jobs_paused);
    assert_eq!(cfg.max_job_amount, i128::MAX);
    assert_eq!(cfg.max_open_value, i128::MAX);
    assert_eq!(cfg.open_value, 0);
    assert_eq!(cfg.arbitration_fee_floor, 0);
    assert_eq!(cfg.referral_share_bps, 0);
    assert_eq!(ctx.escrow.next_job_id(), 1);
}

#[test]
fn create_job_locks_terms_and_validates_inputs() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = create(&env, &ctx, AMOUNT);
    assert_eq!(id, 1);
    assert_eq!(ctx.escrow.next_job_id(), 2);

    let job = ctx.escrow.get_job(&id);
    assert_eq!(job.buyer, ctx.buyer);
    assert_eq!(job.seller, ctx.seller);
    assert_eq!(job.amount, AMOUNT);
    assert_eq!(job.state, JobState::Created);
    assert_eq!(job.terms_hash, h(&env, 1));
    assert_eq!(job.review_window, 3_600);
    assert_eq!(job.arbiter, ctx.arbiter);
    assert_eq!(job.platform_fee_bps, PLATFORM_BPS);
    assert_eq!(job.arbitration_fee_bps, ARBITRATION_BPS);
    assert_eq!(job.protocol_cut_bps, BPS_DENOMINATOR);
    assert_eq!(job.seller_ask_bps, BPS_DENOMINATOR);
    assert_eq!(job.buyer_offer_bps, 0);
    assert_eq!(job.delivered_at, 0);

    let extras = ctx.escrow.job_extras(&id);
    assert!(extras.referrer.is_none());
    assert_eq!(extras.referral_share_bps, 0);
    assert_eq!(extras.arbitration_fee_floor, 0);

    let future = NOW + DAY;
    assert_contract_err!(
        ctx.escrow
            .try_create_job(&ctx.buyer, &ctx.buyer, &AMOUNT, &h(&env, 1), &future, &3_600),
        Error::InvalidSeller
    );
    assert_contract_err!(
        ctx.escrow
            .try_create_job(&ctx.buyer, &ctx.seller, &0, &h(&env, 1), &future, &3_600),
        Error::InvalidAmount
    );
    assert_contract_err!(
        ctx.escrow
            .try_create_job(&ctx.buyer, &ctx.seller, &AMOUNT, &h(&env, 1), &NOW, &3_600),
        Error::DeadlineInPast
    );
    assert_contract_err!(
        ctx.escrow
            .try_create_job(&ctx.buyer, &ctx.seller, &AMOUNT, &h(&env, 1), &future, &0),
        Error::InvalidReviewWindow
    );
    assert_contract_err!(
        ctx.escrow.try_create_job(
            &ctx.buyer,
            &ctx.seller,
            &AMOUNT,
            &h(&env, 1),
            &future,
            &(31 * DAY)
        ),
        Error::ReviewWindowTooLong
    );
    assert_contract_err!(
        ctx.escrow.try_get_job(&99),
        Error::JobNotFound
    );
    assert_contract_err!(
        ctx.escrow.try_job_extras(&99),
        Error::JobNotFound
    );
}

// --- happy path --------------------------------------------------------------

#[test]
fn accept_pays_seller_and_protocol_conserves_funds() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);

    assert_eq!(ctx.token.balance(&ctx.buyer), AMOUNT * 19);
    assert_eq!(ctx.token.balance(&ctx.contract), AMOUNT);
    assert_eq!(ctx.escrow.get_config().open_value, AMOUNT);

    deliver(&env, &ctx, id);
    assert_eq!(ctx.escrow.get_job(&id).state, JobState::Delivered);

    ctx.escrow.accept(&id, &ctx.buyer);
    let job = ctx.escrow.get_job(&id);
    assert_eq!(job.state, JobState::Settled);
    assert_eq!(ctx.escrow.get_config().open_value, 0);

    let fee = AMOUNT * PLATFORM_BPS as i128 / 10_000;
    assert_eq!(fee, 2_500_000);
    assert_eq!(ctx.escrow.get_credits(&ctx.seller), AMOUNT - fee);
    assert_eq!(ctx.escrow.get_credits(&ctx.treasury), fee);
    assert_eq!(ctx.escrow.get_credits(&ctx.buyer), 0);

    ctx.escrow.withdraw(&ctx.seller);
    ctx.escrow.withdraw(&ctx.treasury);
    assert_eq!(ctx.token.balance(&ctx.contract), 0);
    assert_eq!(ctx.token.balance(&ctx.seller), AMOUNT - fee);
    assert_eq!(ctx.token.balance(&ctx.treasury), fee);
    assert_eq!(ctx.token.balance(&ctx.buyer), AMOUNT * 20 - AMOUNT);
    assert_eq!(
        ctx.token.balance(&ctx.buyer)
            + ctx.token.balance(&ctx.seller)
            + ctx.token.balance(&ctx.treasury)
            + ctx.token.balance(&ctx.contract),
        AMOUNT * 20
    );
}

#[test]
fn auto_accept_is_permissionless_and_waits_for_review_window() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, id);
    let delivered_at = env.ledger().timestamp();

    assert_contract_err!(
        ctx.escrow.try_auto_accept(&id),
        Error::ReviewWindowOpen
    );

    env.ledger().set_timestamp(delivered_at + 3_600);
    // Called by nobody in particular: `env.mock_all_auths` does not matter here,
    // auto_accept takes no address and requires no auth.
    ctx.escrow.auto_accept(&id);
    assert_eq!(ctx.escrow.get_job(&id).state, JobState::Settled);
    assert_eq!(
        ctx.escrow.get_credits(&ctx.seller),
        AMOUNT - AMOUNT * PLATFORM_BPS as i128 / 10_000
    );

    assert_contract_err!(
        ctx.escrow.try_auto_accept(&id),
        Error::InvalidState
    );
}

#[test]
fn accept_guards_wrong_caller_and_state() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = create(&env, &ctx, AMOUNT);
    assert_contract_err!(
        ctx.escrow.try_accept(&id, &ctx.buyer),
        Error::InvalidState
    );
    ctx.escrow.fund(&id, &ctx.buyer);
    assert_contract_err!(
        ctx.escrow.try_accept(&id, &ctx.buyer),
        Error::InvalidState
    );
    deliver(&env, &ctx, id);
    assert_contract_err!(
        ctx.escrow.try_accept(&id, &ctx.stranger),
        Error::OnlyBuyer
    );
    assert_contract_err!(
        ctx.escrow.try_fund(&id, &ctx.buyer),
        Error::InvalidState
    );
}

#[test]
fn cancel_only_unfunded_job_by_buyer() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = create(&env, &ctx, AMOUNT);
    assert_contract_err!(
        ctx.escrow.try_cancel(&id, &ctx.stranger),
        Error::OnlyBuyer
    );
    ctx.escrow.cancel(&id, &ctx.buyer);
    assert_eq!(ctx.escrow.get_job(&id).state, JobState::Cancelled);
    assert_contract_err!(
        ctx.escrow.try_cancel(&id, &ctx.buyer),
        Error::InvalidState
    );
    assert_contract_err!(
        ctx.escrow.try_fund(&id, &ctx.buyer),
        Error::InvalidState
    );

    let funded = open_job(&env, &ctx, AMOUNT);
    assert_contract_err!(
        ctx.escrow.try_cancel(&funded, &ctx.buyer),
        Error::InvalidState
    );
}

#[test]
fn refund_expired_returns_funds_after_deadline() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    let deadline = ctx.escrow.get_job(&id).delivery_deadline;

    assert_contract_err!(
        ctx.escrow.try_refund_expired(&id),
        Error::DeadlinePassed
    );
    env.ledger().set_timestamp(deadline);
    assert_contract_err!(
        ctx.escrow.try_refund_expired(&id),
        Error::DeadlinePassed
    );
    env.ledger().set_timestamp(deadline + 1);
    // permissionless keeper call
    ctx.escrow.refund_expired(&id);

    let job = ctx.escrow.get_job(&id);
    assert_eq!(job.state, JobState::Refunded);
    assert_eq!(ctx.escrow.get_credits(&ctx.buyer), AMOUNT);
    assert_eq!(ctx.escrow.get_config().open_value, 0);
    ctx.escrow.withdraw(&ctx.buyer);
    assert_eq!(ctx.token.balance(&ctx.buyer), AMOUNT * 20);
    assert_contract_err!(
        ctx.escrow.try_refund_expired(&id),
        Error::InvalidState
    );
}

#[test]
fn delivery_guards_and_uri_storage() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = create(&env, &ctx, AMOUNT);
    assert_contract_err!(
        ctx.escrow
            .try_deliver(&id, &ctx.seller, &h(&env, 9), &empty(&env)),
        Error::InvalidState
    );
    ctx.escrow.fund(&id, &ctx.buyer);
    assert_contract_err!(
        ctx.escrow
            .try_deliver(&id, &ctx.stranger, &h(&env, 9), &empty(&env)),
        Error::OnlySeller
    );
    let long_uri = String::from_str(&env, &"a".repeat(2_049));
    assert_contract_err!(
        ctx.escrow
            .try_deliver(&id, &ctx.seller, &h(&env, 9), &long_uri),
        Error::UriTooLong
    );

    let uri = String::from_str(&env, "https://example.test/deliverable.json");
    ctx.escrow.deliver(&id, &ctx.seller, &h(&env, 9), &uri);
    assert_eq!(ctx.escrow.deliverable_uri(&id), Some(uri));

    // Seller cannot deliver twice.
    assert_contract_err!(
        ctx.escrow
            .try_deliver(&id, &ctx.seller, &h(&env, 9), &empty(&env)),
        Error::InvalidState
    );
}

// --- disputes ----------------------------------------------------------------

#[test]
fn dispute_posts_bond_and_pins_offer() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, id);

    let bond = ctx.escrow.dispute_bond(&id);
    assert_eq!(bond, AMOUNT * DISPUTE_BOND_BPS as i128 / 10_000);
    assert_eq!(bond, 5_000_000);

    let dispute_hash = dispute(&env, &ctx, id, 3_000);
    let job = ctx.escrow.get_job(&id);
    assert_eq!(job.state, JobState::Disputed);
    assert_eq!(job.dispute_hash, dispute_hash);
    assert_eq!(job.buyer_offer_bps, 3_000);
    assert_eq!(job.seller_ask_bps, BPS_DENOMINATOR);

    let bounds = ctx.escrow.award_bounds(&id);
    assert_eq!(bounds.low_bps, 3_000);
    assert_eq!(bounds.high_bps, 10_000);
    assert_eq!(ctx.escrow.evidence_closed_at(&id), 0);
    // Buyer paid the job amount plus the bond.
    assert_eq!(ctx.token.balance(&ctx.contract), AMOUNT + bond);
    assert_eq!(ctx.token.balance(&ctx.buyer), AMOUNT * 20 - AMOUNT - bond);
}

#[test]
fn dispute_guards_window_offer_and_state() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    assert_contract_err!(
        ctx.escrow.try_dispute(&id, &ctx.buyer, &h(&env, 5), &1_000),
        Error::InvalidState
    );
    deliver(&env, &ctx, id);
    assert_contract_err!(
        ctx.escrow.try_dispute(&id, &ctx.stranger, &h(&env, 5), &1_000),
        Error::OnlyBuyer
    );
    assert_contract_err!(
        ctx.escrow.try_dispute(&id, &ctx.buyer, &h(&env, 5), &10_001),
        Error::OfferTooHigh
    );
    // Review window closed: 1 second past delivered_at + review_window.
    env.ledger().set_timestamp(env.ledger().timestamp() + 3_601);
    assert_contract_err!(
        ctx.escrow.try_dispute(&id, &ctx.buyer, &h(&env, 5), &1_000),
        Error::ReviewWindowClosed
    );
}

#[test]
fn respond_pins_ask_and_is_allowed_once() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, id);
    dispute(&env, &ctx, id, 3_000);

    assert_contract_err!(
        ctx.escrow
            .try_respond(&id, &ctx.buyer, &h(&env, 6), &8_000),
        Error::OnlySeller
    );
    assert_contract_err!(
        ctx.escrow
            .try_respond(&id, &ctx.seller, &h(&env, 0), &8_000),
        Error::ZeroResponseHash
    );
    assert_contract_err!(
        ctx.escrow
            .try_respond(&id, &ctx.seller, &h(&env, 6), &10_001),
        Error::AskTooHigh
    );

    let disputed_at = env.ledger().timestamp();
    env.ledger().set_timestamp(disputed_at + 100);
    ctx.escrow
        .respond(&id, &ctx.seller, &h(&env, 6), &8_000);

    let job = ctx.escrow.get_job(&id);
    assert_eq!(job.responded_at, disputed_at + 100);
    assert_eq!(job.response_hash, h(&env, 6));
    assert_eq!(job.seller_ask_bps, 8_000);
    assert_eq!(ctx.escrow.evidence_closed_at(&id), disputed_at + 100);
    let bounds = ctx.escrow.award_bounds(&id);
    assert_eq!(bounds.low_bps, 3_000);
    assert_eq!(bounds.high_bps, 8_000);

    assert_contract_err!(
        ctx.escrow
            .try_respond(&id, &ctx.seller, &h(&env, 6), &7_000),
        Error::AlreadyResponded
    );
}

#[test]
fn respond_after_window_is_rejected() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, id);
    dispute(&env, &ctx, id, 3_000);
    let disputed_at = env.ledger().timestamp();

    env.ledger().set_timestamp(disputed_at + SELLER_RESPONSE_WINDOW + 1);
    assert_contract_err!(
        ctx.escrow
            .try_respond(&id, &ctx.seller, &h(&env, 6), &8_000),
        Error::ResponseWindowClosed
    );
    // The evidence record still closes at the end of the window.
    assert_eq!(
        ctx.escrow.evidence_closed_at(&id),
        disputed_at + SELLER_RESPONSE_WINDOW
    );
}

#[test]
fn resolve_75_percent_splits_amount_and_bond_by_rule() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, id);
    let dispute_hash = dispute(&env, &ctx, id, 3_000);
    let disputed_at = env.ledger().timestamp();
    env.ledger().set_timestamp(disputed_at + 100);
    ctx.escrow
        .respond(&id, &ctx.seller, &h(&env, 6), &8_000);
    let closed_at = disputed_at + 100;

    env.ledger().set_timestamp(closed_at + 60);
    let v = verdict(
        &env,
        id,
        7_500,
        &dispute_hash,
        closed_at + 60,
        closed_at + 86_400,
    );
    let digest = ctx.escrow.verdict_digest(&v);
    ctx.escrow.resolve(&id, &ctx.arbiter, &v);

    // fee 5% of 100 USDC-... = 5_000_000; seller bears 25% (1_250_000),
    // buyer bears 75% (3_750_000), paid from its bond first.
    // seller = 75_000_000 - 1_250_000 + 937_500 = 74_687_500
    // buyer  = 25_000_000 + (5_000_000 - 3_750_000 - 937_500) = 25_312_500
    assert_eq!(ctx.escrow.get_credits(&ctx.seller), 74_687_500);
    assert_eq!(ctx.escrow.get_credits(&ctx.buyer), 25_312_500);
    assert_eq!(ctx.escrow.get_credits(&ctx.treasury), 5_000_000);
    assert_eq!(ctx.escrow.get_credits(&ctx.arbiter), 0);

    let job = ctx.escrow.get_job(&id);
    assert_eq!(job.state, JobState::Settled);
    assert_eq!(job.verdict_hash, digest);
    assert_eq!(ctx.escrow.get_config().open_value, 0);

    // Everything leaves in full: amount + bond == credits + treasury.
    ctx.escrow.withdraw(&ctx.seller);
    ctx.escrow.withdraw(&ctx.buyer);
    ctx.escrow.withdraw(&ctx.treasury);
    assert_eq!(ctx.token.balance(&ctx.contract), 0);
    assert_eq!(
        ctx.token.balance(&ctx.buyer) + ctx.token.balance(&ctx.seller) + ctx.token.balance(&ctx.treasury),
        AMOUNT * 20
    );

    assert_contract_err!(
        ctx.escrow.try_resolve(&id, &ctx.arbiter, &v),
        Error::InvalidState
    );
}

#[test]
fn resolve_bounds_award_to_parties_offers() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, id);
    let dispute_hash = dispute(&env, &ctx, id, 3_000);
    ctx.escrow
        .respond(&id, &ctx.seller, &h(&env, 6), &8_000);
    let now = env.ledger().timestamp();
    let valid = now + 86_400;

    for award in [0u32, 2_999, 8_001, 9_500, 10_001] {
        let v = verdict(&env, id, award, &dispute_hash, now, valid);
        assert_contract_err!(
            ctx.escrow.try_resolve(&id, &ctx.arbiter, &v),
            if award > BPS_DENOMINATOR {
                Error::AwardTooHigh
            } else {
                Error::AwardOutsideOffers
            }
        );
    }

    // The offer edges themselves are inside the bounds.
    let low = verdict(&env, id, 3_000, &dispute_hash, now, valid);
    ctx.escrow.resolve(&id, &ctx.arbiter, &low);
    assert_eq!(ctx.escrow.get_job(&id).state, JobState::Settled);
}

#[test]
fn resolve_requires_the_jobs_own_arbiter_and_pinned_evidence() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, id);
    let dispute_hash = dispute(&env, &ctx, id, 3_000);
    let now = env.ledger().timestamp();
    let valid = now + 86_400;

    let good = verdict(&env, id, 5_000, &dispute_hash, now, valid);
    assert_contract_err!(
        ctx.escrow.try_resolve(&id, &ctx.stranger, &good),
        Error::OnlyArbiter
    );
    assert_contract_err!(
        ctx.escrow.try_resolve(&id, &ctx.stranger, &good),
        Error::OnlyArbiter
    );

    let wrong_job = verdict(&env, id + 1, 5_000, &dispute_hash, now, valid);
    assert_contract_err!(
        ctx.escrow.try_resolve(&id, &ctx.arbiter, &wrong_job),
        Error::JobIdMismatch
    );

    let wrong_evidence = verdict(&env, id, 5_000, &h(&env, 42), now, valid);
    assert_contract_err!(
        ctx.escrow.try_resolve(&id, &ctx.arbiter, &wrong_evidence),
        Error::EvidenceNotPinned
    );
}

#[test]
fn resolve_requires_seller_heard_and_enforces_verdict_time_window() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, id);
    let dispute_hash = dispute(&env, &ctx, id, 3_000);
    let disputed_at = env.ledger().timestamp();

    // No response yet and the response window is still open.
    env.ledger().set_timestamp(disputed_at + 1_000);
    let early = verdict(&env, id, 5_000, &dispute_hash, disputed_at + 1_000, disputed_at + DAY);
    assert_contract_err!(
        ctx.escrow.try_resolve(&id, &ctx.arbiter, &early),
        Error::SellerResponseWindowOpen
    );

    // Seller responds; a verdict issued before the response is invalid.
    env.ledger().set_timestamp(disputed_at + 2_000);
    ctx.escrow
        .respond(&id, &ctx.seller, &h(&env, 6), &8_000);
    let closed_at = disputed_at + 2_000;

    env.ledger().set_timestamp(closed_at + 10);
    let predates = verdict(&env, id, 5_000, &dispute_hash, closed_at - 1, closed_at + DAY);
    assert_contract_err!(
        ctx.escrow.try_resolve(&id, &ctx.arbiter, &predates),
        Error::VerdictPredatesSellerEvidence
    );

    let future = verdict(&env, id, 5_000, &dispute_hash, closed_at + 100, closed_at + DAY);
    assert_contract_err!(
        ctx.escrow.try_resolve(&id, &ctx.arbiter, &future),
        Error::VerdictNotYetValid
    );

    let expired = verdict(&env, id, 5_000, &dispute_hash, closed_at, closed_at - 1);
    assert_contract_err!(
        ctx.escrow.try_resolve(&id, &ctx.arbiter, &expired),
        Error::VerdictExpired
    );

    // Past the arbitration window the verdict can no longer settle the job.
    env.ledger().set_timestamp(closed_at + ARBITRATION_WINDOW + 1);
    let late = verdict(&env, id, 5_000, &dispute_hash, closed_at + 1, closed_at + ARBITRATION_WINDOW + 1);
    assert_contract_err!(
        ctx.escrow.try_resolve(&id, &ctx.arbiter, &late),
        Error::ArbitrationWindowLapsed
    );
}

#[test]
fn silent_seller_is_heard_at_window_end_and_asks_for_everything() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, id);
    let dispute_hash = dispute(&env, &ctx, id, 3_000);
    let disputed_at = env.ledger().timestamp();

    let closed_at = disputed_at + SELLER_RESPONSE_WINDOW;
    env.ledger().set_timestamp(closed_at + 1);
    assert_eq!(ctx.escrow.evidence_closed_at(&id), closed_at);
    let bounds = ctx.escrow.award_bounds(&id);
    assert_eq!(bounds.low_bps, 3_000);
    assert_eq!(bounds.high_bps, BPS_DENOMINATOR);

    let v = verdict(&env, id, 5_000, &dispute_hash, closed_at + 1, closed_at + DAY);
    ctx.escrow.resolve(&id, &ctx.arbiter, &v);
    assert_eq!(ctx.escrow.get_job(&id).state, JobState::Settled);
}

#[test]
fn settle_lapsed_splits_midpoint_with_no_fee_and_refunds_bond() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, id);
    dispute(&env, &ctx, id, 3_000);
    let responded_at = env.ledger().timestamp() + 10;
    env.ledger().set_timestamp(responded_at);
    ctx.escrow
        .respond(&id, &ctx.seller, &h(&env, 6), &8_000);

    // Midpoint of 3000 and 8000 is 5500.
    env.ledger().set_timestamp(responded_at + ARBITRATION_WINDOW);
    assert_contract_err!(
        ctx.escrow.try_settle_lapsed(&id),
        Error::ArbitrationWindowOpen
    );
    env.ledger().set_timestamp(responded_at + ARBITRATION_WINDOW + 1);
    ctx.escrow.settle_lapsed(&id);

    assert_eq!(ctx.escrow.get_credits(&ctx.seller), 55_000_000);
    assert_eq!(ctx.escrow.get_credits(&ctx.buyer), 45_000_000 + 5_000_000);
    assert_eq!(ctx.escrow.get_credits(&ctx.treasury), 0);
    assert_eq!(ctx.escrow.get_credits(&ctx.arbiter), 0);
    assert_eq!(ctx.escrow.get_job(&id).state, JobState::Settled);
    assert_eq!(ctx.escrow.get_config().open_value, 0);

    ctx.escrow.withdraw(&ctx.seller);
    ctx.escrow.withdraw(&ctx.buyer);
    assert_eq!(ctx.token.balance(&ctx.contract), 0);
}

#[test]
fn settle_lapsed_waits_for_response_window_when_seller_silent() {
    let env = Env::default();
    let ctx = setup(&env);
    let id = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, id);
    dispute(&env, &ctx, id, 0);
    let disputed_at = env.ledger().timestamp();

    env.ledger().set_timestamp(disputed_at + SELLER_RESPONSE_WINDOW);
    assert_contract_err!(
        ctx.escrow.try_settle_lapsed(&id),
        Error::ArbitrationWindowOpen
    );
    env.ledger().set_timestamp(disputed_at + SELLER_RESPONSE_WINDOW + ARBITRATION_WINDOW + 1);
    ctx.escrow.settle_lapsed(&id);
    // Offers 0..10000, midpoint 5000: even split, bond returned.
    assert_eq!(ctx.escrow.get_credits(&ctx.seller), 50_000_000);
    assert_eq!(ctx.escrow.get_credits(&ctx.buyer), 50_000_000 + 5_000_000);
}

#[test]
fn dispute_settlement_math_conserves_value_for_all_awards() {
    let env = Env::default();
    let ctx = setup(&env);
    let amount = 100_000_000i128;
    let bonds = [0i128, 1, 5_000_000];
    let fees = [0i128, 7, 5_000_000, 100_000_000];
    for bond in bonds {
        for fee in fees {
            for award in (0u32..=10_000).step_by(137) {
                let split = ctx.escrow.dispute_settlement(&amount, &bond, &fee, &award);
                assert!(split.seller_amount >= 0, "negative seller amount");
                assert!(split.buyer_amount >= 0, "negative buyer amount");
                assert!(split.bond_to_seller >= 0, "negative bond share");
                assert!(split.bond_to_seller <= bond, "bond share above bond");
                assert_eq!(
                    split.seller_amount + split.buyer_amount,
                    amount + bond - fee,
                    "value not conserved (bond={bond}, fee={fee}, award={award})"
                );
            }
            // The edges too.
            for award in [0u32, BPS_DENOMINATOR] {
                let split = ctx.escrow.dispute_settlement(&amount, &bond, &fee, &award);
                assert_eq!(split.seller_amount + split.buyer_amount, amount + bond - fee);
            }
        }
    }
    assert_contract_err!(
        ctx.escrow.try_dispute_settlement(&amount, &0, &(amount + 1), &5_000),
        Error::InvalidAmount
    );
    assert_contract_err!(
        ctx.escrow.try_dispute_settlement(&amount, &0, &0, &10_001),
        Error::AwardTooHigh
    );
    assert_contract_err!(
        ctx.escrow.try_dispute_settlement(&(-1), &0, &0, &5_000),
        Error::InvalidAmount
    );
}

// --- arbiters ----------------------------------------------------------------

#[test]
fn listed_arbiter_locks_own_fee_and_earns_it_minus_protocol_cut() {
    let env = Env::default();
    let ctx = setup(&env);
    let arbiter2 = Address::generate(&env);
    ctx.escrow
        .list_arbiter(&arbiter2, &300, &String::from_str(&env, "ipfs://arbiter-2"));

    let listing = ctx.escrow.get_arbiter_listing(&arbiter2).unwrap();
    assert!(listing.active);
    assert_eq!(listing.fee_bps, 300);

    let deadline = NOW + DAY;
    let id = ctx.escrow.create_job_with_arbiter(
        &ctx.buyer,
        &ctx.seller,
        &AMOUNT,
        &h(&env, 1),
        &deadline,
        &3_600,
        &arbiter2,
    );
    let job = ctx.escrow.get_job(&id);
    assert_eq!(job.arbiter, arbiter2);
    assert_eq!(job.arbitration_fee_bps, 300);
    assert_eq!(job.protocol_cut_bps, 2_000);
    assert_eq!(ctx.escrow.arbitration_fee(&id), 3_000_000);

    ctx.escrow.fund(&id, &ctx.buyer);
    deliver(&env, &ctx, id);
    let dispute_hash = dispute(&env, &ctx, id, 2_000);
    ctx.escrow.respond(&id, &ctx.seller, &h(&env, 6), &9_000);
    let now = env.ledger().timestamp();
    let v = verdict(&env, id, 5_000, &dispute_hash, now, now + DAY);
    // The house arbiter cannot rule a job it was not named on.
    assert_contract_err!(
        ctx.escrow.try_resolve(&id, &ctx.arbiter, &v),
        Error::OnlyArbiter
    );
    ctx.escrow.resolve(&id, &arbiter2, &v);

    // fee 3_000_000: 20% protocol share (600_000) to treasury, rest to arbiter2.
    assert_eq!(ctx.escrow.get_credits(&arbiter2), 2_400_000);
    assert_eq!(ctx.escrow.get_credits(&ctx.treasury), 600_000);
    let split = ctx.escrow.dispute_settlement(&AMOUNT, &5_000_000, &3_000_000, &5_000);
    assert_eq!(ctx.escrow.get_credits(&ctx.seller), split.seller_amount);
    assert_eq!(ctx.escrow.get_credits(&ctx.buyer), split.buyer_amount);
}

#[test]
fn arbiter_listing_rules_and_party_cannot_judge() {
    let env = Env::default();
    let ctx = setup(&env);
    let arbiter2 = Address::generate(&env);
    let deadline = NOW + DAY;

    // Not listed yet.
    assert_contract_err!(
        ctx.escrow.try_create_job_with_arbiter(
            &ctx.buyer,
            &ctx.seller,
            &AMOUNT,
            &h(&env, 1),
            &deadline,
            &3_600,
            &arbiter2
        ),
        Error::ArbiterNotListed
    );
    assert_contract_err!(
        ctx.escrow
            .try_list_arbiter(&arbiter2, &1_001, &empty(&env)),
        Error::FeeTooHigh
    );
    let long_meta = String::from_str(&env, &"m".repeat(1_025));
    assert_contract_err!(
        ctx.escrow.try_list_arbiter(&arbiter2, &100, &long_meta),
        Error::MetadataTooLong
    );

    ctx.escrow.list_arbiter(&arbiter2, &100, &empty(&env));

    // Neither party may be its own judge (a party must be listed first to get past the listing check).
    ctx.escrow.list_arbiter(&ctx.buyer, &100, &empty(&env));
    assert_contract_err!(
        ctx.escrow.try_create_job_with_arbiter(
            &ctx.buyer,
            &ctx.seller,
            &AMOUNT,
            &h(&env, 1),
            &deadline,
            &3_600,
            &ctx.buyer
        ),
        Error::PartyCannotJudge
    );
    ctx.escrow.list_arbiter(&ctx.seller, &100, &empty(&env));
    assert_contract_err!(
        ctx.escrow.try_create_job_with_arbiter(
            &ctx.buyer,
            &ctx.seller,
            &AMOUNT,
            &h(&env, 1),
            &deadline,
            &3_600,
            &ctx.seller
        ),
        Error::PartyCannotJudge
    );

    ctx.escrow.delist_arbiter(&arbiter2);
    assert!(!ctx.escrow.get_arbiter_listing(&arbiter2).unwrap().active);
    assert_contract_err!(
        ctx.escrow.try_delist_arbiter(&arbiter2),
        Error::NotListed
    );
    assert_contract_err!(
        ctx.escrow.try_create_job_with_arbiter(
            &ctx.buyer,
            &ctx.seller,
            &AMOUNT,
            &h(&env, 1),
            &deadline,
            &3_600,
            &arbiter2
        ),
        Error::ArbiterNotListed
    );
}

#[test]
fn arbitration_fee_respects_floor_and_stays_capped_at_the_job_amount() {
    let env = Env::default();
    let ctx = setup(&env);
    ctx.escrow.set_arbitration_fee_floor(&1_000_000);

    // House fee 5% of 100M = 5M, above the floor.
    let id = create(&env, &ctx, AMOUNT);
    assert_eq!(ctx.escrow.arbitration_fee(&id), 5_000_000);

    // A zero rate stays free even when a floor exists.
    ctx.escrow.set_fees(&PLATFORM_BPS, &0);
    let free = create(&env, &ctx, AMOUNT);
    assert_eq!(ctx.escrow.arbitration_fee(&free), 0);

    // A listed arbiter at 10 bps would earn 100_000, raised to the 1_000_000 floor.
    let arbiter2 = Address::generate(&env);
    ctx.escrow.list_arbiter(&arbiter2, &10, &empty(&env));
    let deadline = NOW + DAY;
    let cheap = ctx.escrow.create_job_with_arbiter(
        &ctx.buyer,
        &ctx.seller,
        &AMOUNT,
        &h(&env, 1),
        &deadline,
        &3_600,
        &arbiter2,
    );
    assert_eq!(ctx.escrow.arbitration_fee(&cheap), 1_000_000);

    // A floor above the job amount is capped at the amount.
    ctx.escrow.set_arbitration_fee_floor(&(AMOUNT * 5));
    ctx.escrow.set_fees(&PLATFORM_BPS, &ARBITRATION_BPS);
    let floor_locked = create(&env, &ctx, AMOUNT);
    assert_eq!(ctx.escrow.arbitration_fee(&floor_locked), AMOUNT);
}

// --- referrals, milestones, guards ------------------------------------------

#[test]
fn referrer_is_paid_a_share_of_all_protocol_fees() {
    let env = Env::default();
    let ctx = setup(&env);
    ctx.escrow.set_referral_share(&2_000);
    let deadline = NOW + DAY;
    let id = ctx.escrow.create_job_with_referrer(
        &ctx.buyer,
        &ctx.seller,
        &AMOUNT,
        &h(&env, 1),
        &deadline,
        &3_600,
        &None,
        &ctx.referrer,
    );
    assert_eq!(ctx.escrow.get_job(&id).arbiter, ctx.arbiter);
    let extras = ctx.escrow.job_extras(&id);
    assert_eq!(extras.referrer, Some(ctx.referrer.clone()));
    assert_eq!(extras.referral_share_bps, 2_000);

    ctx.escrow.fund(&id, &ctx.buyer);
    deliver(&env, &ctx, id);
    ctx.escrow.accept(&id, &ctx.buyer);

    // Platform fee 2_500_000; 20% referral = 500_000; treasury keeps the rest.
    assert_eq!(ctx.escrow.get_credits(&ctx.referrer), 500_000);
    assert_eq!(ctx.escrow.get_credits(&ctx.treasury), 2_000_000);
    assert_eq!(ctx.escrow.get_credits(&ctx.seller), AMOUNT - 2_500_000);

    // Referrer share also applies to the protocol cut of the arbitration fee.
    let id2 = ctx.escrow.create_job_with_referrer(
        &ctx.buyer,
        &ctx.seller,
        &AMOUNT,
        &h(&env, 1),
        &deadline,
        &3_600,
        &None,
        &ctx.referrer,
    );
    ctx.escrow.fund(&id2, &ctx.buyer);
    deliver(&env, &ctx, id2);
    let dispute_hash = dispute(&env, &ctx, id2, 3_000);
    ctx.escrow.respond(&id2, &ctx.seller, &h(&env, 6), &8_000);
    let now = env.ledger().timestamp();
    let v = verdict(&env, id2, 7_500, &dispute_hash, now, now + DAY);
    ctx.escrow.resolve(&id2, &ctx.arbiter, &v);
    // House arbitration fee 5_000_000 goes to the treasury, referral paid 20% = 1_000_000.
    assert_eq!(ctx.escrow.get_credits(&ctx.treasury), 2_000_000 + 4_000_000);
    assert_eq!(ctx.escrow.get_credits(&ctx.referrer), 500_000 + 1_000_000);

    assert_contract_err!(
        ctx.escrow.try_create_job_with_referrer(
            &ctx.buyer,
            &ctx.seller,
            &AMOUNT,
            &h(&env, 1),
            &deadline,
            &3_600,
            &None,
            &ctx.buyer
        ),
        Error::PartyCannotRefer
    );
}

#[test]
fn milestones_open_one_job_per_tranche_and_fund_independently() {
    let env = Env::default();
    let ctx = setup(&env);
    let plan = h(&env, 77);
    let mut milestones = soroban_sdk::Vec::new(&env);
    milestones.push_back(Milestone {
        terms_hash: h(&env, 11),
        amount: 30_000_000,
        delivery_deadline: NOW + DAY,
    });
    milestones.push_back(Milestone {
        terms_hash: h(&env, 12),
        amount: 40_000_000,
        delivery_deadline: NOW + 2 * DAY,
    });
    milestones.push_back(Milestone {
        terms_hash: h(&env, 13),
        amount: 50_000_000,
        delivery_deadline: NOW + 3 * DAY,
    });

    let first = ctx
        .escrow
        .create_milestones(&ctx.buyer, &ctx.seller, &plan, &milestones, &3_600, &None);
    assert_eq!(first, 1);
    assert_eq!(ctx.escrow.next_job_id(), 4);
    for (offset, expected_amount) in [(0u64, 30_000_000i128), (1, 40_000_000), (2, 50_000_000)] {
        let id = first + offset;
        let job = ctx.escrow.get_job(&id);
        assert_eq!(job.state, JobState::Created);
        assert_eq!(job.amount, expected_amount);
        assert_eq!(job.terms_hash, h(&env, 11 + offset as u8));
        assert_eq!(ctx.escrow.milestone_plan_of(&id), Some(plan.clone()));
        assert_eq!(job.delivery_deadline, NOW + (offset as u64 + 1) * DAY);
    }

    // Fund the first tranche only: open value tracks it alone.
    ctx.escrow.fund(&1, &ctx.buyer);
    assert_eq!(ctx.escrow.get_config().open_value, 30_000_000);
    deliver(&env, &ctx, 1);
    // A dispute on one tranche never touches the other tranches.
    dispute(&env, &ctx, 1, 3_000);
    assert_eq!(ctx.escrow.get_job(&2).state, JobState::Created);
    assert_eq!(ctx.escrow.get_job(&3).state, JobState::Created);

    // Non-increasing deadlines are rejected.
    let mut bad = soroban_sdk::Vec::new(&env);
    bad.push_back(Milestone {
        terms_hash: h(&env, 21),
        amount: 10_000_000,
        delivery_deadline: NOW + 2 * DAY,
    });
    bad.push_back(Milestone {
        terms_hash: h(&env, 22),
        amount: 10_000_000,
        delivery_deadline: NOW + 2 * DAY,
    });
    assert_contract_err!(
        ctx.escrow
            .try_create_milestones(&ctx.buyer, &ctx.seller, &plan, &bad, &3_600, &None),
        Error::DeadlinesNotIncreasing
    );

    let mut single = soroban_sdk::Vec::new(&env);
    single.push_back(Milestone {
        terms_hash: h(&env, 23),
        amount: 10_000_000,
        delivery_deadline: NOW + DAY,
    });
    assert_contract_err!(
        ctx.escrow
            .try_create_milestones(&ctx.buyer, &ctx.seller, &plan, &single, &3_600, &None),
        Error::BadMilestoneCount
    );
    assert_contract_err!(
        ctx.escrow.try_create_milestones(
            &ctx.buyer,
            &ctx.seller,
            &h(&env, 0),
            &milestones,
            &3_600,
            &None
        ),
        Error::ZeroPlanHash
    );
}

#[test]
fn pause_stops_new_jobs_and_funding_but_never_exits() {
    let env = Env::default();
    let ctx = setup(&env);
    let unfunded = create(&env, &ctx, AMOUNT);
    let disputed = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, disputed);
    let dispute_hash = dispute(&env, &ctx, disputed, 3_000);

    ctx.escrow.set_new_jobs_paused(&true);
    assert!(ctx.escrow.get_config().new_jobs_paused);
    assert_contract_err!(
        ctx.escrow
            .try_create_job(&ctx.buyer, &ctx.seller, &AMOUNT, &h(&env, 1), &(NOW + DAY), &3_600),
        Error::NewJobsPaused
    );
    assert_contract_err!(
        ctx.escrow.try_fund(&unfunded, &ctx.buyer),
        Error::NewJobsPaused
    );

    // Exits keep working while paused.
    ctx.escrow.respond(&disputed, &ctx.seller, &h(&env, 6), &8_000);
    let now = env.ledger().timestamp();
    let v = verdict(&env, disputed, 7_500, &dispute_hash, now, now + DAY);
    ctx.escrow.resolve(&disputed, &ctx.arbiter, &v);
    assert_eq!(ctx.escrow.get_job(&disputed).state, JobState::Settled);

    ctx.escrow.set_new_jobs_paused(&false);
    ctx.escrow.fund(&unfunded, &ctx.buyer);
    assert_eq!(ctx.escrow.get_job(&unfunded).state, JobState::Funded);
}

#[test]
fn limits_cap_single_jobs_and_total_open_value() {
    let env = Env::default();
    let ctx = setup(&env);
    ctx.escrow.set_limits(&50_000_000, &60_000_000);
    let deadline = NOW + DAY;

    assert_contract_err!(
        ctx.escrow
            .try_create_job(&ctx.buyer, &ctx.seller, &60_000_000, &h(&env, 1), &deadline, &3_600),
        Error::AmountAboveCap
    );

    let first = create(&env, &ctx, 50_000_000);
    let second = create(&env, &ctx, 20_000_000);
    ctx.escrow.fund(&first, &ctx.buyer);
    assert_contract_err!(
        ctx.escrow.try_fund(&second, &ctx.buyer),
        Error::EscrowCapReached
    );
    assert_eq!(ctx.escrow.get_config().open_value, 50_000_000);

    // Settling frees the headroom.
    deliver(&env, &ctx, first);
    ctx.escrow.accept(&first, &ctx.buyer);
    assert_eq!(ctx.escrow.get_config().open_value, 0);
    ctx.escrow.fund(&second, &ctx.buyer);
    assert_eq!(ctx.escrow.get_config().open_value, 20_000_000);

    // Lowering the job cap does not touch funded jobs; it blocks only funding.
    ctx.escrow.set_limits(&10_000_000, &60_000_000);
    assert_eq!(ctx.escrow.get_job(&second).state, JobState::Funded);
    assert_contract_err!(
        ctx.escrow.try_set_limits(&0, &60_000_000),
        Error::CapZero
    );
}

#[test]
fn admin_bounds_are_enforced() {
    let env = Env::default();
    let ctx = setup(&env);

    assert_contract_err!(
        ctx.escrow.try_set_fees(&501, &100),
        Error::FeeTooHigh
    );
    assert_contract_err!(
        ctx.escrow.try_set_fees(&100, &1_001),
        Error::FeeTooHigh
    );
    assert_contract_err!(
        ctx.escrow.try_set_protocol_cut(&5_001),
        Error::ProtocolCutTooHigh
    );
    assert_contract_err!(
        ctx.escrow.try_set_referral_share(&5_001),
        Error::ReferralShareTooHigh
    );
    assert_contract_err!(
        ctx.escrow.try_set_arbitration_fee_floor(&(-1)),
        Error::FloorNegative
    );

    ctx.escrow.set_fees(&400, &900);
    ctx.escrow.set_protocol_cut(&4_000);
    ctx.escrow.set_referral_share(&1_500);
    ctx.escrow.set_arbitration_fee_floor(&5);
    ctx.escrow.set_arbiter(&ctx.stranger);
    ctx.escrow.set_treasury(&ctx.referrer);

    let cfg = ctx.escrow.get_config();
    assert_eq!(cfg.platform_fee_bps, 400);
    assert_eq!(cfg.arbitration_fee_bps, 900);
    assert_eq!(cfg.protocol_cut_bps, 4_000);
    assert_eq!(cfg.referral_share_bps, 1_500);
    assert_eq!(cfg.arbitration_fee_floor, 5);
    assert_eq!(cfg.arbiter, ctx.stranger);
    assert_eq!(cfg.treasury, ctx.referrer);

    // Existing jobs keep the terms they locked.
    let id = create(&env, &ctx, AMOUNT);
    let job = ctx.escrow.get_job(&id);
    assert_eq!(job.platform_fee_bps, 400);
    assert_eq!(job.arbitration_fee_bps, 900);
    assert_eq!(job.arbiter, ctx.stranger);
}

#[test]
fn withdraw_requires_credit_and_cannot_repeat() {
    let env = Env::default();
    let ctx = setup(&env);
    assert_contract_err!(
        ctx.escrow.try_withdraw(&ctx.seller),
        Error::NothingToWithdraw
    );
    let id = open_job(&env, &ctx, AMOUNT);
    deliver(&env, &ctx, id);
    ctx.escrow.accept(&id, &ctx.buyer);
    ctx.escrow.withdraw(&ctx.seller);
    assert_contract_err!(
        ctx.escrow.try_withdraw(&ctx.seller),
        Error::NothingToWithdraw
    );
    ctx.escrow.withdraw(&ctx.treasury);
    assert_eq!(ctx.token.balance(&ctx.contract), 0);
}

#[test]
fn state_changing_calls_require_account_auth() {
    let env = Env::default();
    env.ledger().set_timestamp(NOW);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let token = sac.address();
    let owner = Address::generate(&env);
    let arbiter = Address::generate(&env);
    let treasury = Address::generate(&env);
    let contract = env.register(
        BoundedEscrow,
        (token, owner, arbiter, treasury, PLATFORM_BPS, ARBITRATION_BPS),
    );
    let client = BoundedEscrowClient::new(&env, &contract);

    // Strict auth mode: no account has signed anything.
    assert!(client.try_set_fees(&100u32, &100u32).is_err());
    assert!(client.try_set_new_jobs_paused(&true).is_err());
    assert!(client
        .try_withdraw(&Address::generate(&env))
        .is_err());
    assert!(client
        .try_list_arbiter(&Address::generate(&env), &100u32, &empty(&env))
        .is_err());
    let buyer = Address::generate(&env);
    let seller = Address::generate(&env);
    assert!(client
        .try_create_job(
            &buyer,
            &seller,
            &AMOUNT,
            &h(&env, 1),
            &(NOW + DAY),
            &3_600u64
        )
        .is_err());
}
