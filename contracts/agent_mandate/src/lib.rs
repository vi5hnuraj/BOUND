#![no_std]

mod error;
pub use error::Error;

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractevent, contractimpl, contracttype,
    token::TokenClient,
    vec, Address, BytesN, Env, IntoVal, String, Symbol, TryFromVal, Val, Vec,
};

// TTL policy: ledgers close about every 5 seconds, the network maximum TTL is
// 3,110,400 ledgers (~180 days).
const INSTANCE_TTL_THRESHOLD: u32 = 518_400; // ~30 days
const INSTANCE_TTL_EXTEND_TO: u32 = 1_036_800; // ~60 days
const PERSISTENT_TTL_THRESHOLD: u32 = 518_400; // ~30 days
const PERSISTENT_TTL_EXTEND_TO: u32 = 2_592_000; // ~150 days

/// Length of one spending day for the daily cap, in seconds.
const DAY_SECONDS: u64 = 24 * 60 * 60;

// --- Types -------------------------------------------------------------------

/// Fixed addresses of the deployment: the payment token and the escrow this
/// mandate may open jobs in.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub token: Address,
    pub escrow: Address,
}

/// The authority a principal gives one agent key.
///
/// The principal deposits `total_budget` into this contract. The agent may
/// spend it only through the escrow or a direct `pay_seller` call, only up to
/// `per_job_cap` per job or payment, only up to `per_day_cap` in any 24-hour
/// window, only on `allowed_seller` when one is set, only while
/// `now <= expires_at`, and only until the principal revokes the mandate.
/// Unspent budget goes back to the principal on revoke, on expiry, or when a
/// new mandate replaces the old one.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Mandate {
    pub principal: Address,
    pub agent: Address,
    pub per_job_cap: i128,
    pub per_day_cap: i128,
    pub total_budget: i128,
    /// Budget consumed: job amounts funded, dispute bonds posted and direct
    /// payments made.
    pub spent: i128,
    /// Budget consumed in the current 24-hour window.
    pub day_spent: i128,
    /// Start of the current 24-hour window.
    pub day_started_at: u64,
    pub expires_at: u64,
    pub created_at: u64,
    pub allowed_seller: Option<Address>,
    pub revoked: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    Mandate(Address),
}

// --- Events ------------------------------------------------------------------

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MandateSet {
    #[topic]
    pub agent: Address,
    pub principal: Address,
    pub per_job_cap: i128,
    pub per_day_cap: i128,
    pub total_budget: i128,
    pub expires_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MandateRevoked {
    #[topic]
    pub agent: Address,
    pub unspent_returned: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentJobCreated {
    #[topic]
    pub agent: Address,
    pub job_id: u64,
    pub seller: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CreditsSwept {
    #[topic]
    pub agent: Address,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentPaid {
    #[topic]
    pub agent: Address,
    #[topic]
    pub seller: Address,
    pub amount: i128,
    pub memo: BytesN<32>,
}

// --- Contract ----------------------------------------------------------------

#[contract]
pub struct AgentMandate;

#[contractimpl]
impl AgentMandate {
    /// Pin the token and the escrow once.
    pub fn __constructor(env: Env, token: Address, escrow: Address) -> Result<(), Error> {
        let cfg = Config { token, escrow };
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// Contract version, so an upgrade is visible on chain.
    pub fn version(env: Env) -> String {
        String::from_str(&env, "2.0.0")
    }

    // ------------------------------------------------------------ principal

    /// Give an agent key a bounded budget. The principal's tokens move into
    /// this contract and stay under the rules below until spent or returned.
    #[allow(clippy::too_many_arguments)]
    pub fn set_mandate(
        env: Env,
        principal: Address,
        agent: Address,
        per_job_cap: i128,
        per_day_cap: i128,
        total_budget: i128,
        expires_at: u64,
        allowed_seller: Option<Address>,
    ) -> Result<(), Error> {
        principal.require_auth();
        let cfg = load_config(&env)?;
        if agent == principal {
            return Err(Error::AgentIsPrincipal);
        }
        if per_job_cap <= 0 {
            return Err(Error::InvalidCap);
        }
        if total_budget <= 0 {
            return Err(Error::InvalidBudget);
        }
        if per_job_cap > total_budget {
            return Err(Error::CapAboveBudget);
        }
        if per_day_cap <= 0 || per_day_cap > total_budget || per_job_cap > per_day_cap {
            return Err(Error::InvalidDailyCap);
        }
        let now = env.ledger().timestamp();
        if expires_at <= now {
            return Err(Error::ExpiryInPast);
        }

        if let Some(existing) = load_mandate_opt(&env, &agent) {
            if is_live(&existing, now) {
                return Err(Error::MandateExists);
            }
            // Return what is left of an old, no-longer-live mandate before
            // the new one is installed, so budgets never mix.
            refund_unspent(&env, &cfg.token, &existing)?;
        }

        let token = TokenClient::new(&env, &cfg.token);
        token.transfer(&principal, &env.current_contract_address(), &total_budget);

        let mandate = Mandate {
            principal: principal.clone(),
            agent: agent.clone(),
            per_job_cap,
            per_day_cap,
            total_budget,
            spent: 0,
            day_spent: 0,
            day_started_at: now,
            expires_at,
            created_at: now,
            allowed_seller,
            revoked: false,
        };
        save_mandate(&env, &agent, &mandate);
        MandateSet {
            agent,
            principal,
            per_job_cap,
            per_day_cap,
            total_budget,
            expires_at,
        }
        .publish(&env);
        Ok(())
    }

    /// The principal ends the mandate now. Unspent budget goes back to the
    /// principal and the agent key can no longer act. Credits the mandate has
    /// in the escrow are not touched here; use `sweep` for them.
    pub fn revoke(env: Env, principal: Address, agent: Address) -> Result<i128, Error> {
        principal.require_auth();
        let mut mandate = load_mandate(&env, &agent)?;
        if mandate.principal != principal {
            return Err(Error::NotPrincipal);
        }
        let cfg = load_config(&env)?;
        let returned = refund_unspent(&env, &cfg.token, &mandate)?;
        mandate.revoked = true;
        save_mandate(&env, &agent, &mandate);
        MandateRevoked {
            agent,
            unspent_returned: returned,
        }
        .publish(&env);
        Ok(returned)
    }

    /// After the expiry anyone may close the mandate. Unspent budget goes back
    /// to the principal.
    pub fn close_expired(env: Env, agent: Address) -> Result<i128, Error> {
        let mut mandate = load_mandate(&env, &agent)?;
        if mandate.revoked {
            return Err(Error::MandateRevoked);
        }
        if env.ledger().timestamp() <= mandate.expires_at {
            return Err(Error::ExpiryNotReached);
        }
        let cfg = load_config(&env)?;
        let returned = refund_unspent(&env, &cfg.token, &mandate)?;
        mandate.revoked = true;
        save_mandate(&env, &agent, &mandate);
        MandateRevoked {
            agent,
            unspent_returned: returned,
        }
        .publish(&env);
        Ok(returned)
    }

    /// Pull whatever the escrow has credited to the mandate (a refund, or the
    /// buyer's share of a ruled dispute) and pay it to the principal. Works
    /// after revoke, so no credit is stranded. Returns the amount swept.
    pub fn sweep(env: Env, principal: Address, agent: Address) -> Result<i128, Error> {
        principal.require_auth();
        let mandate = load_mandate(&env, &agent)?;
        if mandate.principal != principal {
            return Err(Error::NotPrincipal);
        }
        let cfg = load_config(&env)?;
        let contract = env.current_contract_address();
        let credits: i128 = match escrow_call(&env, &cfg.escrow, "withdraw", (contract.clone(),).into_val(&env)) {
            Ok(amount) => amount,
            // NothingToWithdraw, or another refusal from the escrow: no credit.
            Err(Error::EscrowRejected) => 0,
            Err(other) => return Err(other),
        };
        if credits > 0 {
            let token = TokenClient::new(&env, &cfg.token);
            token.transfer(&contract, &principal, &credits);
        }
        CreditsSwept {
            agent,
            to: principal,
            amount: credits,
        }
        .publish(&env);
        Ok(credits)
    }

    // ---------------------------------------------------------------- agent

    /// Create and fund a job as the mandate contract, inside the policy. The
    /// agent pays nothing itself: the tokens come from the deposited budget.
    #[allow(clippy::too_many_arguments)]
    pub fn create_job(
        env: Env,
        agent: Address,
        seller: Address,
        amount: i128,
        terms_hash: BytesN<32>,
        delivery_deadline: u64,
        review_window: u64,
    ) -> Result<u64, Error> {
        agent.require_auth();
        let mut mandate = load_active(&env, &agent)?;
        if let Some(allowed) = &mandate.allowed_seller {
            if seller != *allowed {
                return Err(Error::SellerNotAllowed);
            }
        }
        if amount <= 0 {
            return Err(Error::AmountInvalid);
        }
        if amount > mandate.per_job_cap {
            return Err(Error::AbovePerJobCap);
        }
        let next_spent = mandate.spent.checked_add(amount).ok_or(Error::MathOverflow)?;
        if next_spent > mandate.total_budget {
            return Err(Error::BudgetExceeded);
        }
        let now = env.ledger().timestamp();
        charge_day(&mut mandate, amount, now)?;

        let cfg = load_config(&env)?;
        let contract = env.current_contract_address();
        let job_id: u64 = escrow_call(
            &env,
            &cfg.escrow,
            "create_job",
            (
                contract.clone(),
                seller.clone(),
                amount,
                terms_hash,
                delivery_deadline,
                review_window,
            )
                .into_val(&env),
        )?;
        // The escrow pulls the amount from this contract; authorize that pull.
        authorize_token_pull(&env, &cfg.token, &cfg.escrow, amount);
        let _: () = escrow_call(
            &env,
            &cfg.escrow,
            "fund",
            (job_id, contract).into_val(&env),
        )?;

        mandate.spent = next_spent;
        save_mandate(&env, &agent, &mandate);
        AgentJobCreated {
            agent,
            job_id,
            seller,
            amount,
        }
        .publish(&env);
        Ok(job_id)
    }

    /// Accept a delivery as the mandate contract.
    pub fn accept_delivery(env: Env, agent: Address, job_id: u64) -> Result<(), Error> {
        agent.require_auth();
        let _mandate = load_active(&env, &agent)?;
        let cfg = load_config(&env)?;
        let contract = env.current_contract_address();
        let _: () = escrow_call(
            &env,
            &cfg.escrow,
            "accept",
            (job_id, contract).into_val(&env),
        )?;
        Ok(())
    }

    /// Dispute a delivery as the mandate contract. The 5% bond comes out of
    /// the budget and counts against `spent`.
    pub fn dispute_delivery(
        env: Env,
        agent: Address,
        job_id: u64,
        dispute_hash: BytesN<32>,
        offer_bps: u32,
    ) -> Result<(), Error> {
        agent.require_auth();
        let mut mandate = load_active(&env, &agent)?;
        let cfg = load_config(&env)?;
        let contract = env.current_contract_address();
        let bond: i128 = escrow_call(&env, &cfg.escrow, "dispute_bond", (job_id,).into_val(&env))?;
        let next_spent = mandate.spent.checked_add(bond).ok_or(Error::MathOverflow)?;
        if next_spent > mandate.total_budget {
            return Err(Error::BudgetExceeded);
        }
        let now = env.ledger().timestamp();
        charge_day(&mut mandate, bond, now)?;
        // The escrow pulls the bond from this contract; authorize that pull.
        authorize_token_pull(&env, &cfg.token, &cfg.escrow, bond);
        let _: () = escrow_call(
            &env,
            &cfg.escrow,
            "dispute",
            (job_id, contract, dispute_hash, offer_bps).into_val(&env),
        )?;
        mandate.spent = next_spent;
        save_mandate(&env, &agent, &mandate);
        Ok(())
    }

    /// Pay an approved seller directly from the budget, for per-call payments
    /// such as an HTTP 402 (x402-style) paid endpoint. The same limits apply:
    /// allowed seller, per-job cap, total budget, daily cap and expiry.
    pub fn pay_seller(
        env: Env,
        agent: Address,
        seller: Address,
        amount: i128,
        memo: BytesN<32>,
    ) -> Result<(), Error> {
        agent.require_auth();
        let mut mandate = load_active(&env, &agent)?;
        if let Some(allowed) = &mandate.allowed_seller {
            if seller != *allowed {
                return Err(Error::SellerNotAllowed);
            }
        }
        if amount <= 0 {
            return Err(Error::AmountInvalid);
        }
        if amount > mandate.per_job_cap {
            return Err(Error::AbovePerJobCap);
        }
        let next_spent = mandate.spent.checked_add(amount).ok_or(Error::MathOverflow)?;
        if next_spent > mandate.total_budget {
            return Err(Error::BudgetExceeded);
        }
        let now = env.ledger().timestamp();
        charge_day(&mut mandate, amount, now)?;
        let cfg = load_config(&env)?;
        let contract = env.current_contract_address();
        let token = TokenClient::new(&env, &cfg.token);
        token.transfer(&contract, &seller, &amount);
        mandate.spent = next_spent;
        save_mandate(&env, &agent, &mandate);
        AgentPaid {
            agent,
            seller,
            amount,
            memo,
        }
        .publish(&env);
        Ok(())
    }

    // ---------------------------------------------------------------- views

    pub fn get_config(env: Env) -> Result<Config, Error> {
        load_config(&env)
    }

    /// The mandate for an agent key, revoked or not. `None` when none exists.
    pub fn get_mandate(env: Env, agent: Address) -> Option<Mandate> {
        load_mandate_opt(&env, &agent)
    }

    /// True while the mandate exists, is not revoked and has not expired.
    pub fn is_active(env: Env, agent: Address) -> bool {
        match load_mandate_opt(&env, &agent) {
            Some(mandate) => is_live(&mandate, env.ledger().timestamp()),
            None => false,
        }
    }

    /// Budget the agent can still spend: total budget minus spent. Zero when
    /// no mandate exists.
    pub fn remaining(env: Env, agent: Address) -> i128 {
        match load_mandate_opt(&env, &agent) {
            Some(mandate) => mandate.total_budget - mandate.spent,
            None => 0,
        }
    }

    /// Budget the agent can still spend today, inside the daily window. The
    /// window resets 24 hours after its start; this view does not write.
    pub fn remaining_today(env: Env, agent: Address) -> i128 {
        match load_mandate_opt(&env, &agent) {
            Some(mandate) => {
                let now = env.ledger().timestamp();
                if now >= mandate.day_started_at + DAY_SECONDS {
                    mandate.per_day_cap
                } else {
                    mandate.per_day_cap - mandate.day_spent
                }
            }
            None => 0,
        }
    }
}

// --- Internal helpers --------------------------------------------------------

/// Call a function of the escrow contract. `Ok(Ok(value))` is the answer, a
/// contract refusal (`Err(Ok(_))`) becomes `EscrowRejected`, and a host or
/// decoding failure becomes `EscrowCallFailed`.
fn escrow_call<T>(env: &Env, escrow: &Address, func: &str, args: Vec<Val>) -> Result<T, Error>
where
    T: TryFromVal<Env, Val>,
{
    let symbol = Symbol::new(env, func);
    match env.try_invoke_contract::<T, soroban_sdk::Error>(escrow, &symbol, args) {
        Ok(Ok(value)) => Ok(value),
        Ok(Err(_)) => Err(Error::EscrowCallFailed),
        Err(Ok(_)) => Err(Error::EscrowRejected),
        Err(Err(_)) => Err(Error::EscrowCallFailed),
    }
}

/// A contract that pays through another contract (the escrow pulling USDC from
/// this mandate) must authorize that token transfer itself. Without this the
/// token contract refuses the pull as an unauthorized sub-invocation.
fn authorize_token_pull(env: &Env, token: &Address, escrow: &Address, amount: i128) {
    let contract = env.current_contract_address();
    env.authorize_as_current_contract(vec![
        env,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: token.clone(),
                fn_name: Symbol::new(env, "transfer"),
                args: (contract, escrow.clone(), amount).into_val(env),
            },
            sub_invocations: vec![env],
        }),
    ]);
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
        .ok_or(Error::EscrowCallFailed)
}

fn load_mandate_opt(env: &Env, agent: &Address) -> Option<Mandate> {
    env.storage().persistent().get(&DataKey::Mandate(agent.clone()))
}

fn load_mandate(env: &Env, agent: &Address) -> Result<Mandate, Error> {
    load_mandate_opt(env, agent).ok_or(Error::MandateMissing)
}

fn save_mandate(env: &Env, agent: &Address, mandate: &Mandate) {
    let key = DataKey::Mandate(agent.clone());
    env.storage().persistent().set(&key, mandate);
    bump_persistent(env, &key);
}

fn is_live(mandate: &Mandate, now: u64) -> bool {
    !mandate.revoked && now <= mandate.expires_at
}

/// Apply a charge to the daily window. The window is 24 hours from its start;
/// the first charge after a window ends opens a new window.
fn charge_day(mandate: &mut Mandate, amount: i128, now: u64) -> Result<(), Error> {
    if now >= mandate.day_started_at + DAY_SECONDS {
        mandate.day_started_at = now;
        mandate.day_spent = 0;
    }
    let next_day = mandate.day_spent.checked_add(amount).ok_or(Error::MathOverflow)?;
    if next_day > mandate.per_day_cap {
        return Err(Error::AboveDailyCap);
    }
    mandate.day_spent = next_day;
    Ok(())
}

/// Load a mandate the agent may act under: present, not revoked, not expired.
fn load_active(env: &Env, agent: &Address) -> Result<Mandate, Error> {
    let mandate = load_mandate(env, agent)?;
    if mandate.revoked {
        return Err(Error::MandateRevoked);
    }
    if env.ledger().timestamp() > mandate.expires_at {
        return Err(Error::MandateExpired);
    }
    Ok(mandate)
}

/// Return the unspent budget (total budget minus spent) to the principal,
/// exactly once. A mandate already revoked has already paid it back.
fn refund_unspent(env: &Env, token: &Address, mandate: &Mandate) -> Result<i128, Error> {
    if mandate.revoked {
        return Ok(0);
    }
    let unspent = mandate.total_budget - mandate.spent;
    if unspent > 0 {
        let client = TokenClient::new(env, token);
        client.transfer(&env.current_contract_address(), &mandate.principal, &unspent);
    }
    Ok(unspent)
}
