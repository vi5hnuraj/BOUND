use soroban_sdk::contracterror;

/// Contract error codes. Missing account auth is a host error; every
/// validation, policy and state failure below returns one of these codes.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    MandateExists = 1,
    MandateMissing = 2,
    NotPrincipal = 3,
    AgentIsPrincipal = 4,
    InvalidCap = 5,
    InvalidBudget = 6,
    CapAboveBudget = 7,
    ExpiryInPast = 8,
    MandateRevoked = 9,
    MandateExpired = 10,
    AmountInvalid = 11,
    AbovePerJobCap = 12,
    BudgetExceeded = 13,
    SellerNotAllowed = 14,
    ExpiryNotReached = 15,
    MathOverflow = 16,
    EscrowCallFailed = 17,
    EscrowRejected = 18,
    InvalidDailyCap = 19,
    AboveDailyCap = 20,
}
