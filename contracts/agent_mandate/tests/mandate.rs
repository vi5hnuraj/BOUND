//! Integration tests for the agent mandate.
//!
//! The mandate calls a real bounded escrow contract with a local Stellar Asset
//! Contract standing in for Testnet USDC. All arithmetic is in token base units
//! (7 decimals for USDC, so 1 USDC = 10_000_000).
//!
//! The generated clients panic on a contract error when called directly; the
//! `try_*` variants return `Result<Result<T, ConvertError>, Result<Error, InvokeError>>`.
//! A contract refusal is `Err(Ok(error))`, which is what `assert_contract_err!`
//! checks.

use agent_mandate::{AgentMandate, AgentMandateClient, Error, Mandate};
use bounded_escrow::{BoundedEscrow, BoundedEscrowClient, JobState};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{self, StellarAssetClient},
    Address, BytesN, Env, String,
};

const NOW: u64 = 1_800_000_000;
const UNIT: i128 = 10_000_000;
const DAY: u64 = 86_400;
const PLATFORM_BPS: u32 = 250; // 2.5%
const ARBITRATION_BPS: u32 = 500; // 5%

/// Budget and caps for the standard fixture: 5 USDC budget, 2 USDC per job.
const BUDGET: i128 = 5 * UNIT;
const CAP: i128 = 2 * UNIT;
/// Daily cap for the standard fixture: the whole budget fits in one day, so
/// the other tests are not limited by it.
const DAILY: i128 = 5 * UNIT;
const EXPIRES: u64 = NOW + 7 * DAY;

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
    env: &'a Env,
    mandate: AgentMandateClient<'a>,
    mandate_address: Address,
    escrow: BoundedEscrowClient<'a>,
    token: token::Client<'a>,
    principal: Address,
    agent: Address,
    seller: Address,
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
    let seller = Address::generate(env);
    let escrow_address = env.register(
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

    let principal = Address::generate(env);
    let agent = Address::generate(env);
    let stranger = Address::generate(env);

    let mandate_address = env.register(AgentMandate, (token.clone(), escrow_address.clone()));

    token_admin.mint(&principal, &(100 * UNIT));
    token_admin.mint(&stranger, &(10 * UNIT));

    let ctx = Ctx {
        env,
        mandate: AgentMandateClient::new(env, &mandate_address),
        mandate_address,
        escrow: BoundedEscrowClient::new(env, &escrow_address),
        token: token::Client::new(env, &token),
        principal: principal.clone(),
        agent: agent.clone(),
        seller: seller.clone(),
        stranger,
    };

    // Standard mandate: principal → agent, 5 USDC budget, 2 USDC cap,
    // 5 USDC daily cap, seller only.
    ctx.mandate
        .set_mandate(&principal, &agent, &CAP, &DAILY, &BUDGET, &EXPIRES, &Some(seller));
    ctx
}

fn hash(env: &Env, byte: u8) -> BytesN<32> {
    BytesN::from_array(env, &[byte; 32])
}

fn deadline(env: &Env) -> u64 {
    env.ledger().timestamp() + 7_200
}

#[test]
fn set_mandate_pulls_the_budget_and_records_the_policy() {
    let env = Env::default();
    let ctx = setup(&env);

    assert_eq!(ctx.token.balance(&ctx.principal), 95 * UNIT);
    assert_eq!(ctx.token.balance(&ctx.mandate_address), BUDGET);
    assert_eq!(ctx.mandate.remaining(&ctx.agent), BUDGET);
    assert!(ctx.mandate.is_active(&ctx.agent));

    let mandate: Mandate = ctx.mandate.get_mandate(&ctx.agent).unwrap();
    assert_eq!(mandate.principal, ctx.principal);
    assert_eq!(mandate.agent, ctx.agent);
    assert_eq!(mandate.per_job_cap, CAP);
    assert_eq!(mandate.per_day_cap, DAILY);
    assert_eq!(mandate.total_budget, BUDGET);
    assert_eq!(mandate.spent, 0);
    assert_eq!(mandate.day_spent, 0);
    assert_eq!(mandate.day_started_at, NOW);
    assert_eq!(mandate.expires_at, EXPIRES);
    assert_eq!(mandate.created_at, NOW);
    assert_eq!(mandate.allowed_seller, Some(ctx.seller.clone()));
    assert!(!mandate.revoked);
}

#[test]
fn views_report_a_missing_mandate() {
    let env = Env::default();
    let ctx = setup(&env);
    let nobody = Address::generate(&env);
    assert!(ctx.mandate.get_mandate(&nobody).is_none());
    assert!(!ctx.mandate.is_active(&nobody));
    assert_eq!(ctx.mandate.remaining(&nobody), 0);
    assert_contract_err!(
        ctx.mandate.try_revoke(&ctx.principal, &nobody),
        Error::MandateMissing
    );
}

#[test]
fn set_mandate_validates_its_arguments() {
    let env = Env::default();
    let ctx = setup(&env);
    let new_agent = Address::generate(&env);

    assert_contract_err!(
        ctx.mandate
            .try_set_mandate(&ctx.principal, &ctx.principal, &CAP, &DAILY, &BUDGET, &EXPIRES, &None),
        Error::AgentIsPrincipal
    );
    assert_contract_err!(
        ctx.mandate
            .try_set_mandate(&ctx.principal, &new_agent, &0, &DAILY, &BUDGET, &EXPIRES, &None),
        Error::InvalidCap
    );
    assert_contract_err!(
        ctx.mandate
            .try_set_mandate(&ctx.principal, &new_agent, &CAP, &DAILY, &0, &EXPIRES, &None),
        Error::InvalidBudget
    );
    assert_contract_err!(
        ctx.mandate
            .try_set_mandate(&ctx.principal, &new_agent, &(BUDGET + 1), &DAILY, &BUDGET, &EXPIRES, &None),
        Error::CapAboveBudget
    );
    assert_contract_err!(
        ctx.mandate
            .try_set_mandate(&ctx.principal, &new_agent, &CAP, &DAILY, &BUDGET, &NOW, &None),
        Error::ExpiryInPast
    );
    // None of the failed attempts moved any tokens.
    assert_eq!(ctx.token.balance(&ctx.principal), 95 * UNIT);
    assert!(ctx.mandate.get_mandate(&new_agent).is_none());
}

#[test]
fn a_second_mandate_for_a_live_agent_is_refused() {
    let env = Env::default();
    let ctx = setup(&env);
    let other_principal = ctx.stranger.clone();
    assert_contract_err!(
        ctx.mandate.try_set_mandate(
            &other_principal,
            &ctx.agent,
            &UNIT,
            &UNIT,
            &UNIT,
            &EXPIRES,
            &None
        ),
        Error::MandateExists
    );
}

#[test]
fn agent_creates_and_funds_a_job_as_the_mandate_contract() {
    let env = Env::default();
    let ctx = setup(&env);
    let amount = 2 * UNIT;

    let job_id = ctx.mandate.create_job(
        &ctx.agent,
        &ctx.seller,
        &amount,
        &hash(&env, 7),
        &deadline(&env),
        &3_600,
    );
    assert_eq!(job_id, 1);

    let job = ctx.escrow.get_job(&job_id);
    assert_eq!(job.buyer, ctx.mandate_address);
    assert_eq!(job.seller, ctx.seller);
    assert_eq!(job.amount, amount);
    assert_eq!(job.state, JobState::Funded);
    assert_eq!(ctx.escrow.next_job_id(), 2);

    // The money came out of the deposited budget and is now in escrow.
    assert_eq!(ctx.token.balance(&ctx.mandate_address), BUDGET - amount);
    assert_eq!(ctx.token.balance(&ctx.escrow.address), amount);
    assert_eq!(ctx.token.balance(&ctx.principal), 95 * UNIT);
    assert_eq!(ctx.token.balance(&ctx.agent), 0);

    let mandate = ctx.mandate.get_mandate(&ctx.agent).unwrap();
    assert_eq!(mandate.spent, amount);
    assert_eq!(ctx.mandate.remaining(&ctx.agent), BUDGET - amount);
}

#[test]
fn a_job_above_the_per_job_cap_is_refused() {
    let env = Env::default();
    let ctx = setup(&env);
    assert_contract_err!(
        ctx.mandate.try_create_job(
            &ctx.agent,
            &ctx.seller,
            &(CAP + 1),
            &hash(&env, 7),
            &deadline(&env),
            &3_600,
        ),
        Error::AbovePerJobCap
    );
    assert_eq!(ctx.escrow.next_job_id(), 1);
    assert_eq!(ctx.mandate.get_mandate(&ctx.agent).unwrap().spent, 0);
}

#[test]
fn the_total_budget_is_a_hard_ceiling() {
    let env = Env::default();
    let ctx = setup(&env);

    // 2 + 2 = 4 of 5 USDC spent.
    assert_eq!(
        ctx.mandate
            .create_job(&ctx.agent, &ctx.seller, &CAP, &hash(&env, 1), &deadline(&env), &3_600),
        1
    );
    assert_eq!(
        ctx.mandate
            .create_job(&ctx.agent, &ctx.seller, &CAP, &hash(&env, 2), &deadline(&env), &3_600),
        2
    );
    // A third job within the cap but above what is left (1 USDC) is refused.
    assert_contract_err!(
        ctx.mandate.try_create_job(
            &ctx.agent,
            &ctx.seller,
            &CAP,
            &hash(&env, 3),
            &deadline(&env),
            &3_600,
        ),
        Error::BudgetExceeded
    );
    assert_eq!(ctx.escrow.next_job_id(), 3);
    // Exactly the remaining 1 USDC still works.
    assert_eq!(
        ctx.mandate
            .create_job(&ctx.agent, &ctx.seller, &UNIT, &hash(&env, 4), &deadline(&env), &3_600),
        3
    );
    assert_eq!(ctx.mandate.remaining(&ctx.agent), 0);
    assert_eq!(ctx.token.balance(&ctx.mandate_address), 0);
}

#[test]
fn a_seller_outside_the_allowlist_is_refused() {
    let env = Env::default();
    let ctx = setup(&env);
    assert_contract_err!(
        ctx.mandate.try_create_job(
            &ctx.agent,
            &ctx.stranger,
            &UNIT,
            &hash(&env, 7),
            &deadline(&env),
            &3_600,
        ),
        Error::SellerNotAllowed
    );
    assert_eq!(ctx.escrow.next_job_id(), 1);
}

#[test]
fn zero_amount_is_refused() {
    let env = Env::default();
    let ctx = setup(&env);
    assert_contract_err!(
        ctx.mandate
            .try_create_job(&ctx.agent, &ctx.seller, &0, &hash(&env, 7), &deadline(&env), &3_600),
        Error::AmountInvalid
    );
}

#[test]
fn accept_delivery_settles_to_the_seller() {
    let env = Env::default();
    let ctx = setup(&env);
    let amount = 2 * UNIT;
    let job_id = ctx.mandate.create_job(
        &ctx.agent,
        &ctx.seller,
        &amount,
        &hash(&env, 7),
        &deadline(&env),
        &3_600,
    );

    ctx.escrow
        .deliver(&job_id, &ctx.seller, &hash(&env, 8), &String::from_str(&env, ""));
    ctx.mandate.accept_delivery(&ctx.agent, &job_id);

    let job = ctx.escrow.get_job(&job_id);
    assert_eq!(job.state, JobState::Settled);
    let fee = amount * PLATFORM_BPS as i128 / 10_000;
    assert_eq!(ctx.escrow.get_credits(&ctx.seller), amount - fee);
    assert_eq!(ctx.escrow.get_credits(&ctx.mandate_address), 0);
    // The mandate's spent budget does not change when the job settles.
    assert_eq!(ctx.mandate.get_mandate(&ctx.agent).unwrap().spent, amount);
}

#[test]
fn dispute_bond_counts_against_the_budget() {
    let env = Env::default();
    let ctx = setup(&env);
    let amount = 2 * UNIT;
    let job_id = ctx.mandate.create_job(
        &ctx.agent,
        &ctx.seller,
        &amount,
        &hash(&env, 7),
        &deadline(&env),
        &3_600,
    );
    ctx.escrow
        .deliver(&job_id, &ctx.seller, &hash(&env, 8), &String::from_str(&env, ""));

    ctx.mandate
        .dispute_delivery(&ctx.agent, &job_id, &hash(&env, 9), &3_000);

    let bond = ctx.escrow.dispute_bond(&job_id);
    assert_eq!(bond, amount * 500 / 10_000);
    assert_eq!(ctx.escrow.get_job(&job_id).state, JobState::Disputed);
    assert_eq!(ctx.token.balance(&ctx.escrow.address), amount + bond);
    let mandate = ctx.mandate.get_mandate(&ctx.agent).unwrap();
    assert_eq!(mandate.spent, amount + bond);
    assert_eq!(
        ctx.mandate.remaining(&ctx.agent),
        BUDGET - amount - bond
    );
}

#[test]
fn a_dispute_whose_bond_exceeds_the_remaining_budget_is_refused() {
    let env = Env::default();
    let ctx = setup(&env);
    // Two jobs of 2 USDC and one of 1 USDC use the whole 5 USDC budget.
    for byte in [1u8, 2, 3] {
        let amount = if byte == 3 { UNIT } else { CAP };
        let job_id = ctx.mandate.create_job(
            &ctx.agent,
            &ctx.seller,
            &amount,
            &hash(&env, byte),
            &deadline(&env),
            &3_600,
        );
        if byte == 2 {
            ctx.escrow
                .deliver(&job_id, &ctx.seller, &hash(&env, 8), &String::from_str(&env, ""));
        }
    }
    assert_eq!(ctx.mandate.remaining(&ctx.agent), 0);
    // The 0.1 USDC bond on job 2 no longer fits.
    assert_contract_err!(
        ctx.mandate
            .try_dispute_delivery(&ctx.agent, &2, &hash(&env, 9), &3_000),
        Error::BudgetExceeded
    );
    // The job is still Delivered: nothing was pinned or moved.
    assert_eq!(ctx.escrow.get_job(&2).state, JobState::Delivered);
}

#[test]
fn refunded_jobs_are_swept_to_the_principal() {
    let env = Env::default();
    let ctx = setup(&env);
    let amount = UNIT;
    let job_id = ctx.mandate.create_job(
        &ctx.agent,
        &ctx.seller,
        &amount,
        &hash(&env, 7),
        &deadline(&env),
        &3_600,
    );

    // The seller misses the deadline; anyone can trigger the refund.
    env.ledger().set_timestamp(deadline(&env) + 1);
    ctx.escrow.refund_expired(&job_id);
    assert_eq!(ctx.escrow.get_job(&job_id).state, JobState::Refunded);
    assert_eq!(ctx.escrow.get_credits(&ctx.mandate_address), amount);

    // Sweeping pulls the escrow credit and pays the principal.
    let before = ctx.token.balance(&ctx.principal);
    assert_eq!(ctx.mandate.sweep(&ctx.principal, &ctx.agent), amount);
    assert_eq!(ctx.token.balance(&ctx.principal), before + amount);
    assert_eq!(ctx.escrow.get_credits(&ctx.mandate_address), 0);
    // A second sweep finds nothing and moves nothing.
    assert_eq!(ctx.mandate.sweep(&ctx.principal, &ctx.agent), 0);

    // The budget still counts the job amount as spent; the credit came back as
    // cash, not as budget.
    assert_eq!(ctx.mandate.get_mandate(&ctx.agent).unwrap().spent, amount);
}

#[test]
fn revoke_returns_the_unspent_budget_and_stops_the_agent() {
    let env = Env::default();
    let ctx = setup(&env);
    ctx.mandate
        .create_job(&ctx.agent, &ctx.seller, &(2 * UNIT), &hash(&env, 7), &deadline(&env), &3_600);
    let before = ctx.token.balance(&ctx.principal);

    let returned = ctx.mandate.revoke(&ctx.principal, &ctx.agent);
    assert_eq!(returned, BUDGET - 2 * UNIT);
    assert_eq!(ctx.token.balance(&ctx.principal), before + BUDGET - 2 * UNIT);
    assert_eq!(ctx.token.balance(&ctx.mandate_address), 0);
    assert!(ctx.mandate.get_mandate(&ctx.agent).unwrap().revoked);
    assert!(!ctx.mandate.is_active(&ctx.agent));

    // The agent key cannot act any more.
    assert_contract_err!(
        ctx.mandate.try_create_job(
            &ctx.agent,
            &ctx.seller,
            &UNIT,
            &hash(&env, 8),
            &deadline(&env),
            &3_600,
        ),
        Error::MandateRevoked
    );
    // Revoking twice returns nothing the second time.
    assert_eq!(ctx.mandate.revoke(&ctx.principal, &ctx.agent), 0);
    // A non-principal cannot revoke.
    assert_contract_err!(
        ctx.mandate.try_revoke(&ctx.stranger, &ctx.agent),
        Error::NotPrincipal
    );
}

#[test]
fn expiry_ends_the_agent_key_and_anyone_can_close_the_mandate() {
    let env = Env::default();
    let ctx = setup(&env);
    ctx.mandate
        .create_job(&ctx.agent, &ctx.seller, &(2 * UNIT), &hash(&env, 7), &deadline(&env), &3_600);

    // Before expiry the mandate cannot be closed, and the escrow still decides
    // what the agent may do with its jobs.
    assert_contract_err!(
        ctx.mandate.try_close_expired(&ctx.agent),
        Error::ExpiryNotReached
    );
    assert_contract_err!(
        ctx.mandate.try_accept_delivery(&ctx.agent, &1),
        Error::EscrowRejected // job 1 is Funded, not Delivered: the escrow says no
    );

    env.ledger().set_timestamp(EXPIRES + 1);
    assert!(!ctx.mandate.is_active(&ctx.agent));
    assert_contract_err!(
        ctx.mandate.try_create_job(
            &ctx.agent,
            &ctx.seller,
            &UNIT,
            &hash(&env, 8),
            &deadline(&env),
            &3_600,
        ),
        Error::MandateExpired
    );

    // A stranger closes it; the unspent budget goes to the principal.
    let before = ctx.token.balance(&ctx.principal);
    let returned = ctx.mandate.close_expired(&ctx.agent);
    assert_eq!(returned, BUDGET - 2 * UNIT);
    assert_eq!(ctx.token.balance(&ctx.principal), before + returned);
    assert!(ctx.mandate.get_mandate(&ctx.agent).unwrap().revoked);
    assert_contract_err!(
        ctx.mandate.try_close_expired(&ctx.agent),
        Error::MandateRevoked
    );
}

#[test]
fn set_mandate_validates_the_daily_cap() {
    let env = Env::default();
    let ctx = setup(&env);
    let new_agent = Address::generate(&env);
    // Zero or negative daily cap.
    assert_contract_err!(
        ctx.mandate
            .try_set_mandate(&ctx.principal, &new_agent, &CAP, &0, &BUDGET, &EXPIRES, &None),
        Error::InvalidDailyCap
    );
    // Daily cap above the total budget.
    assert_contract_err!(
        ctx.mandate.try_set_mandate(
            &ctx.principal,
            &new_agent,
            &CAP,
            &(BUDGET + 1),
            &BUDGET,
            &EXPIRES,
            &None
        ),
        Error::InvalidDailyCap
    );
    // Per-job cap above the daily cap.
    assert_contract_err!(
        ctx.mandate
            .try_set_mandate(&ctx.principal, &new_agent, &CAP, &UNIT, &BUDGET, &EXPIRES, &None),
        Error::InvalidDailyCap
    );
    assert!(ctx.mandate.get_mandate(&new_agent).is_none());
}

#[test]
fn the_daily_cap_limits_spending_in_the_window_and_resets_after_a_day() {
    let env = Env::default();
    let ctx = setup(&env);
    // Fresh agent with a 3 USDC daily cap inside an 8 USDC budget, so the
    // budget is never the reason a call is refused in this test.
    let agent = Address::generate(&env);
    ctx.mandate.set_mandate(
        &ctx.principal,
        &agent,
        &CAP,
        &(3 * UNIT),
        &(8 * UNIT),
        &EXPIRES,
        &Some(ctx.seller.clone()),
    );

    // 2 + 1 = 3 USDC fills today's window.
    assert_eq!(
        ctx.mandate
            .create_job(&agent, &ctx.seller, &CAP, &hash(&env, 1), &deadline(&env), &3_600),
        1
    );
    assert_eq!(
        ctx.mandate
            .create_job(&agent, &ctx.seller, &UNIT, &hash(&env, 2), &deadline(&env), &3_600),
        2
    );
    let mandate = ctx.mandate.get_mandate(&agent).unwrap();
    assert_eq!(mandate.day_spent, 3 * UNIT);
    assert_eq!(mandate.spent, 3 * UNIT);
    assert_eq!(ctx.mandate.remaining(&agent), 5 * UNIT);
    assert_eq!(ctx.mandate.remaining_today(&agent), 0);

    // More spending today is refused by the daily cap, even though 5 USDC of
    // the total budget is still free.
    assert_contract_err!(
        ctx.mandate
            .try_create_job(&agent, &ctx.seller, &UNIT, &hash(&env, 3), &deadline(&env), &3_600),
        Error::AboveDailyCap
    );
    assert_contract_err!(
        ctx.mandate
            .try_pay_seller(&agent, &ctx.seller, &UNIT, &hash(&env, 4)),
        Error::AboveDailyCap
    );
    assert_eq!(ctx.escrow.next_job_id(), 3);
    assert_eq!(ctx.mandate.get_mandate(&agent).unwrap().spent, 3 * UNIT);

    // The next day the window resets: 1 USDC works again.
    env.ledger().set_timestamp(NOW + DAY);
    assert_eq!(ctx.mandate.remaining_today(&agent), 3 * UNIT);
    assert_eq!(
        ctx.mandate
            .create_job(&agent, &ctx.seller, &UNIT, &hash(&env, 5), &deadline(&env), &3_600),
        3
    );
    let mandate = ctx.mandate.get_mandate(&agent).unwrap();
    assert_eq!(mandate.day_spent, UNIT);
    assert_eq!(mandate.day_started_at, NOW + DAY);
    assert_eq!(mandate.spent, 4 * UNIT);

    // A 2 USDC job the same new day fills the window to 3 USDC.
    assert_eq!(
        ctx.mandate
            .create_job(&agent, &ctx.seller, &CAP, &hash(&env, 6), &deadline(&env), &3_600),
        4
    );
    let mandate = ctx.mandate.get_mandate(&agent).unwrap();
    assert_eq!(mandate.day_spent, 3 * UNIT);
    assert_eq!(mandate.spent, 6 * UNIT);
    // One more USDC fits the budget (8 USDC) but not the day.
    assert_contract_err!(
        ctx.mandate
            .try_create_job(&agent, &ctx.seller, &UNIT, &hash(&env, 7), &deadline(&env), &3_600),
        Error::AboveDailyCap
    );
    assert_eq!(ctx.mandate.get_mandate(&agent).unwrap().spent, 6 * UNIT);
}

#[test]
fn pay_seller_pays_the_allowed_seller_inside_the_limits() {
    let env = Env::default();
    let ctx = setup(&env);
    let before_seller = ctx.token.balance(&ctx.seller);
    let memo = hash(&env, 42);

    ctx.mandate.pay_seller(&ctx.agent, &ctx.seller, &UNIT, &memo);

    // Money moved straight from the mandate to the seller; the agent key
    // itself never holds tokens.
    assert_eq!(ctx.token.balance(&ctx.seller), before_seller + UNIT);
    assert_eq!(ctx.token.balance(&ctx.agent), 0);
    assert_eq!(ctx.token.balance(&ctx.mandate_address), BUDGET - UNIT);
    let mandate = ctx.mandate.get_mandate(&ctx.agent).unwrap();
    assert_eq!(mandate.spent, UNIT);
    assert_eq!(mandate.day_spent, UNIT);
    assert_eq!(ctx.mandate.remaining(&ctx.agent), BUDGET - UNIT);

    // Same policy as a job: positive amount, per-payment cap, allowed seller.
    assert_contract_err!(
        ctx.mandate.try_pay_seller(&ctx.agent, &ctx.seller, &0, &memo),
        Error::AmountInvalid
    );
    assert_contract_err!(
        ctx.mandate
            .try_pay_seller(&ctx.agent, &ctx.seller, &(CAP + 1), &memo),
        Error::AbovePerJobCap
    );
    assert_contract_err!(
        ctx.mandate
            .try_pay_seller(&ctx.agent, &ctx.stranger, &UNIT, &memo),
        Error::SellerNotAllowed
    );
    // The seller is paid before the daily budget is checked only for the
    // allowed seller; nothing else moved.
    assert_eq!(ctx.token.balance(&ctx.seller), before_seller + UNIT);
}

#[test]
fn pay_seller_respects_the_daily_cap_budget_and_revoke() {
    let env = Env::default();
    let ctx = setup(&env);
    // A fresh agent with a 1.5 USDC daily cap.
    let agent = Address::generate(&env);
    ctx.mandate.set_mandate(
        &ctx.principal,
        &agent,
        &UNIT,
        &(UNIT + UNIT / 2),
        &(2 * UNIT),
        &EXPIRES,
        &Some(ctx.seller.clone()),
    );
    let memo = hash(&env, 43);
    ctx.mandate.pay_seller(&agent, &ctx.seller, &UNIT, &memo);
    // 1.0 of 1.5 USDC spent today; 0.5 more is fine, then the day is full.
    ctx.mandate
        .pay_seller(&agent, &ctx.seller, &(UNIT / 2), &memo);
    assert_contract_err!(
        ctx.mandate
            .try_pay_seller(&agent, &ctx.seller, &UNIT, &memo),
        Error::BudgetExceeded // only 0.5 USDC of the 2.0 budget is left
    );
    // 0.25 more fits the budget but not the day.
    assert_contract_err!(
        ctx.mandate
            .try_pay_seller(&agent, &ctx.seller, &(UNIT / 4), &memo),
        Error::AboveDailyCap
    );
    assert_eq!(ctx.mandate.get_mandate(&agent).unwrap().spent, UNIT + UNIT / 2);

    // After revoke the key cannot pay anyone.
    ctx.mandate.revoke(&ctx.principal, &agent);
    assert_contract_err!(
        ctx.mandate
            .try_pay_seller(&agent, &ctx.seller, &(UNIT / 4), &memo),
        Error::MandateRevoked
    );
}

#[test]
fn pay_seller_is_refused_after_expiry_and_anyone_can_close() {
    let env = Env::default();
    let ctx = setup(&env);
    ctx.mandate.pay_seller(&ctx.agent, &ctx.seller, &UNIT, &hash(&env, 44));
    env.ledger().set_timestamp(EXPIRES + 1);
    assert_contract_err!(
        ctx.mandate
            .try_pay_seller(&ctx.agent, &ctx.seller, &UNIT, &hash(&env, 45)),
        Error::MandateExpired
    );
    let returned = ctx.mandate.close_expired(&ctx.agent);
    assert_eq!(returned, BUDGET - UNIT);
}

#[test]
fn a_dispute_bond_counts_against_the_daily_cap_too() {
    let env = Env::default();
    let ctx = setup(&env);
    // 2 USDC per job, slightly under 2.1 USDC per day: the 2 USDC job fits,
    // but the 0.1 USDC dispute bond would cross the daily cap.
    let agent = Address::generate(&env);
    ctx.mandate.set_mandate(
        &ctx.principal,
        &agent,
        &CAP,
        &(CAP + UNIT / 20 - 1),
        &BUDGET,
        &EXPIRES,
        &Some(ctx.seller.clone()),
    );
    let job_id = ctx.mandate.create_job(
        &agent,
        &ctx.seller,
        &CAP,
        &hash(&env, 7),
        &deadline(&env),
        &3_600,
    );
    ctx.escrow
        .deliver(&job_id, &ctx.seller, &hash(&env, 8), &String::from_str(&env, ""));
    assert_contract_err!(
        ctx.mandate
            .try_dispute_delivery(&agent, &job_id, &hash(&env, 9), &3_000),
        Error::AboveDailyCap
    );
    assert_eq!(ctx.escrow.get_job(&job_id).state, JobState::Delivered);
}

#[test]
fn a_new_mandate_replaces_a_dead_one_and_returns_its_unspent_budget() {
    let env = Env::default();
    let ctx = setup(&env);
    ctx.mandate
        .create_job(&ctx.agent, &ctx.seller, &(2 * UNIT), &hash(&env, 7), &deadline(&env), &3_600);
    env.ledger().set_timestamp(EXPIRES + 1);

    let before = ctx.token.balance(&ctx.principal);
    let new_expiry = EXPIRES + 14 * DAY;
    ctx.mandate
        .set_mandate(&ctx.principal, &ctx.agent, &UNIT, &(3 * UNIT), &(3 * UNIT), &new_expiry, &None);

    // Old unspent (3 USDC) came back; the new budget (3 USDC) went in.
    assert_eq!(ctx.token.balance(&ctx.principal), before);
    assert_eq!(ctx.token.balance(&ctx.mandate_address), 3 * UNIT);

    let mandate = ctx.mandate.get_mandate(&ctx.agent).unwrap();
    assert_eq!(mandate.total_budget, 3 * UNIT);
    assert_eq!(mandate.spent, 0);
    assert_eq!(mandate.expires_at, new_expiry);
    assert_eq!(mandate.allowed_seller, None);
    assert!(!mandate.revoked);
    assert!(ctx.mandate.is_active(&ctx.agent));

    // With no allowlist, any seller is accepted.
    assert_eq!(
        ctx.mandate
            .create_job(&ctx.agent, &ctx.stranger, &UNIT, &hash(&env, 8), &deadline(&env), &3_600),
        2
    );
}

#[test]
fn escrow_refusals_surface_as_escrow_rejected_without_changing_the_mandate() {
    let env = Env::default();
    let ctx = setup(&env);
    let affordable = ctx.mandate.create_job(
        &ctx.agent,
        &ctx.seller,
        &(2 * UNIT),
        &hash(&env, 7),
        &deadline(&env),
        &3_600,
    );

    // A deadline in the past is refused by the escrow (DeadlineInPast).
    assert_contract_err!(
        ctx.mandate
            .try_create_job(&ctx.agent, &ctx.seller, &UNIT, &hash(&env, 8), &NOW, &3_600),
        Error::EscrowRejected
    );
    // A zero review window is refused by the escrow too.
    assert_contract_err!(
        ctx.mandate
            .try_create_job(&ctx.agent, &ctx.seller, &UNIT, &hash(&env, 8), &deadline(&env), &0),
        Error::EscrowRejected
    );
    // Accepting a job that is still Funded is the escrow's refusal as well.
    assert_contract_err!(
        ctx.mandate.try_accept_delivery(&ctx.agent, &affordable),
        Error::EscrowRejected
    );
    // None of the refused calls consumed budget or opened a job.
    assert_eq!(ctx.mandate.get_mandate(&ctx.agent).unwrap().spent, 2 * UNIT);
    assert_eq!(ctx.escrow.next_job_id(), 2);
}

#[test]
fn version_and_config_are_readable() {
    let env = Env::default();
    let ctx = setup(&env);
    assert_eq!(ctx.mandate.version(), String::from_str(&env, "2.0.0"));
    let cfg = ctx.mandate.get_config();
    assert_eq!(cfg.escrow, ctx.escrow.address);
    assert_eq!(cfg.token, ctx.token.address);
}
