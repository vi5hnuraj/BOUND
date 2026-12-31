import { Address, scValToNative, rpc } from '@stellar/stellar-sdk';

import type { Config } from './config.js';

/// A tiny x402-style paid endpoint: HTTP 402 with payment requirements, then a
/// retry that carries the hash of a Testnet transaction as proof of payment.
/// The payment itself is a `pay_seller` call on the agent mandate contract, so
/// the agent key never holds USDC and every mandate limit (allowed seller,
/// per-job cap, daily cap, total budget, expiry) applies to each call.

/// Price of one call: 0.01 USDC (7 decimals).
export const X402_PRICE_UNITS = 100_000n;
export const X402_RESOURCE_PATH = '/paid/rule-analysis';
export const X402_DESCRIPTION = 'Bound rule analysis: the checks, band, bounded band and certified digest of a recorded dispute.';
export const X402_HEADER = 'x-payment';
export const X402_MAX_AGE_SECONDS = 300;

export type X402Requirement = {
  scheme: 'exact';
  network: 'stellar-testnet';
  asset: string;
  payTo: string;
  maxAmountRequired: string;
  resource: string;
  description: string;
  mimeType: string;
  maxTimeoutSeconds: number;
  extra: { mandateContractId: string; decimals: number; mandateCall: 'pay_seller' };
};

export type X402Challenge = {
  x402Version: 1;
  error: string;
  accepts: X402Requirement[];
};

export type X402VerifyResponse = {
  isValid: boolean;
  invalidReason?: string;
  payer?: string;
};

export type X402SettleResponse = {
  success: boolean;
  errorReason?: string;
  transaction?: string;
  network?: string;
  payer?: string;
};

/// `X-PAYMENT-RESPONSE` header: base64 JSON `{ success, transaction, network, payer }`.
export function encodeSettlementHeader(tx: string, payer: string): string {
  return Buffer.from(JSON.stringify({ success: true, transaction: tx, network: 'stellar-testnet', payer }), 'utf8').toString('base64');
}

export function x402Challenge(cfg: Config, mandateContractId: string, resourceUrl: string): X402Challenge {
  return {
    x402Version: 1,
    error: 'Payment required',
    accepts: [
      {
        scheme: 'exact',
        network: 'stellar-testnet',
        asset: cfg.usdcSacId,
        payTo: cfg.seller.publicKey(),
        maxAmountRequired: X402_PRICE_UNITS.toString(),
        resource: resourceUrl,
        description: X402_DESCRIPTION,
        mimeType: 'application/json',
        maxTimeoutSeconds: X402_MAX_AGE_SECONDS,
        extra: { mandateContractId, decimals: cfg.usdcDecimals, mandateCall: 'pay_seller' },
      },
    ],
  };
}

/// The client sends the payment transaction hash in the `X-PAYMENT` header as
/// base64 JSON: `{ scheme: 'exact', network: 'stellar-testnet', tx, from }`.
export function encodePaymentHeader(tx: string, from: string): string {
  return Buffer.from(JSON.stringify({ scheme: 'exact', network: 'stellar-testnet', tx, from }), 'utf8').toString('base64');
}

export function decodePaymentHeader(header: string | undefined): { tx: string; from: string | null } | null {
  if (!header) return null;
  try {
    const parsed = JSON.parse(Buffer.from(header, 'base64').toString('utf8')) as { tx?: unknown; from?: unknown };
    if (typeof parsed.tx !== 'string' || !/^[0-9a-f]{64}$/i.test(parsed.tx)) return null;
    return { tx: parsed.tx.toLowerCase(), from: typeof parsed.from === 'string' ? parsed.from : null };
  } catch {
    return null;
  }
}

export type PaymentCheck =
  | { ok: true; tx: string; from: string; to: string; amount: bigint; ledger: number | null; createdAt: number }
  | { ok: false; reason: string; code?: string };

/// Payment hashes already spent on this engine process. A paid call cannot be
/// replayed for a second response. Exposed as a set so the facilitator routes
/// (`/facilitator/verify` and `/facilitator/settle`) share the same ledger of
/// spent payments as the paid endpoint.
export const usedPayments = new Set<string>();

export function resetUsedPaymentsForTests(): void {
  usedPayments.clear();
}

/// Read-only verification for the facilitator: checks the proof on chain and
/// does NOT mark it spent. `settle` marks it spent.
export async function verifyPaymentReadOnly(
  cfg: Config,
  mandateContractId: string,
  header: string | undefined,
  minAmount: bigint = X402_PRICE_UNITS,
): Promise<PaymentCheck> {
  const decoded = decodePaymentHeader(header);
  if (!decoded) return { ok: false, reason: 'missing or malformed X-PAYMENT header', code: 'invalid_payload' };
  return verifyProof(cfg, mandateContractId, decoded.tx, minAmount, false);
}

/// Mark a verified proof as spent (the facilitator `settle` step). Returns the
/// check so the caller can answer with the settlement details.
export async function settlePayment(
  cfg: Config,
  mandateContractId: string,
  header: string | undefined,
  minAmount: bigint = X402_PRICE_UNITS,
): Promise<PaymentCheck> {
  const decoded = decodePaymentHeader(header);
  if (!decoded) return { ok: false, reason: 'missing or malformed X-PAYMENT header', code: 'invalid_payload' };
  if (usedPayments.has(decoded.tx)) return { ok: false, reason: 'this payment transaction was already used', code: 'invalid_transaction_state' };
  return verifyProof(cfg, mandateContractId, decoded.tx, minAmount, true);
}

/// Native value of an event topic or data as an address string, when it is one.
function asAddressString(value: unknown): string | null {
  return typeof value === 'string' && /^[GC][A-Z2-7]{55}$/.test(value) ? value : null;
}

function asAmount(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  if (value !== null && typeof value === 'object') {
    // A contractevent struct arrives as a map: { amount, memo }.
    const map = value as Record<string, unknown>;
    if ('amount' in map) return asAmount(map.amount);
  }
  return null;
}

/// Verify a payment proof against Testnet: the transaction must exist, have
/// succeeded, be fresh, and contain a USDC transfer from the mandate contract
/// to the approved seller for at least `minAmount`. Returns the transfer it
/// found so the caller can show who paid whom.
export async function verifyX402Payment(
  cfg: Config,
  mandateContractId: string,
  header: string | undefined,
  minAmount: bigint = X402_PRICE_UNITS,
): Promise<PaymentCheck> {
  const decoded = decodePaymentHeader(header);
  if (!decoded) return { ok: false, reason: 'missing or malformed X-PAYMENT header' };
  return verifyProof(cfg, mandateContractId, decoded.tx, minAmount, true);
}

/// Shared proof check. `markSpent` is true for the paid endpoint and for the
/// facilitator `settle` step; false for the read-only `verify` step.
async function verifyProof(
  cfg: Config,
  mandateContractId: string,
  txHash: string,
  minAmount: bigint,
  markSpent: boolean,
): Promise<PaymentCheck> {
  const decoded = { tx: txHash };
  if (usedPayments.has(txHash)) return { ok: false, reason: 'this payment transaction was already used', code: 'invalid_transaction_state' };

  const server = new rpc.Server(cfg.rpcUrl);
  let got: rpc.Api.GetTransactionResponse;
  try {
    got = await server.getTransaction(decoded.tx);
  } catch (error) {
    return { ok: false, reason: `could not read the payment transaction: ${error instanceof Error ? error.message : String(error)}`, code: 'invalid_transaction_state' };
  }
  if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    return { ok: false, reason: `payment transaction ${decoded.tx} is ${got.status}`, code: 'invalid_transaction_state' };
  }
  const now = Math.floor(Date.now() / 1000);
  if (now - got.createdAt > X402_MAX_AGE_SECONDS) {
    return { ok: false, reason: 'payment transaction is older than 5 minutes', code: 'invalid_transaction_state' };
  }

  const payTo = cfg.seller.publicKey();
  let found: { amount: bigint; from: string; to: string } | null = null;
  outer: for (const group of got.events?.contractEventsXdr ?? []) {
    for (const event of group) {
      if (!event.contractId) continue;
      let contract: string;
      try {
        contract = Address.contract(event.contractId.toXDR()).toString();
      } catch {
        continue;
      }
      if (contract !== cfg.usdcSacId) continue;
      const body = event.body.v0;
      const topics = body.topics.map((topic) => scValToNative(topic) as unknown);
      const first = typeof topics[0] === 'string' ? (topics[0] as string).toLowerCase() : '';
      if (first !== 'transfer') continue;
      const addresses = topics.map(asAddressString).filter((value): value is string => value !== null);
      const amount = asAmount(scValToNative(body.data));
      if (amount === null) continue;
      if (addresses.includes(mandateContractId) && addresses.includes(payTo) && amount >= minAmount) {
        found = { amount, from: mandateContractId, to: payTo };
        break outer;
      }
    }
  }
  if (!found) {
    return {
      ok: false,
      reason: `transaction ${decoded.tx} has no USDC transfer from the mandate contract ${mandateContractId} to the approved seller ${payTo} of at least ${minAmount.toString()} units`,
      code: 'invalid_transaction_state',
    };
  }
  if (markSpent) usedPayments.add(decoded.tx);
  return { ok: true, tx: decoded.tx, ...found, ledger: got.ledger ?? null, createdAt: got.createdAt };
}
