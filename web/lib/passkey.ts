import { PasskeyKit } from 'passkey-kit';
import { IndexedDBStorage } from 'passkey-kit/storage';
import { TransactionBuilder, xdr } from '@stellar/stellar-sdk';

/// WASM hash of the Passkey Kit smart-wallet contract (v1.1). The engine
/// relayer accepts only this hash for wallet deploys.
export const PASSKEY_WALLET_WASM_HASH = '97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e';

let kit: PasskeyKit | null = null;

/// One PasskeyKit client per tab. Holds no secrets: the passkey lives in the
/// device authenticator and the wallet is a Soroban smart account (C…).
export function passkeyKit(cfg: { rpcUrl: string; networkPassphrase: string }): PasskeyKit {
  if (!kit) {
    kit = new PasskeyKit({
      rpcUrl: cfg.rpcUrl,
      networkPassphrase: cfg.networkPassphrase,
      walletWasmHash: PASSKEY_WALLET_WASM_HASH,
      storage: new IndexedDBStorage(),
    });
  }
  return kit;
}

export type RelayPayload = { func: string; auth: string[] };

type InvokeOp = {
  type?: string;
  func?: xdr.HostFunction;
  auth?: xdr.SorobanAuthorizationEntry[];
};

function payloadFromOperation(op: InvokeOp | undefined): RelayPayload {
  if (!op || op.type !== 'invokeHostFunction' || !op.func) {
    throw new Error('The transaction has no invokeHostFunction operation to relay.');
  }
  return {
    func: op.func.toXDR('base64'),
    auth: (op.auth ?? []).map((entry) => entry.toXDR('base64')),
  };
}

/// `{ func, auth }` of a signed deployment carrier (base64 XDR envelope).
export function relayPayloadFromXdr(transactionXdr: string, networkPassphrase: string): RelayPayload {
  const tx = TransactionBuilder.fromXDR(transactionXdr, networkPassphrase);
  const op = (tx as unknown as { operations: InvokeOp[] }).operations[0];
  return payloadFromOperation(op);
}

/// `{ func, auth }` of an assembled transaction whose auth entries were signed
/// by the passkey (PasskeyKit `sign(tx)` writes them into `tx.built`).
export function relayPayloadFromAssembled(tx: { built?: unknown }): RelayPayload {
  const built = tx.built as { operations?: InvokeOp[] } | undefined;
  return payloadFromOperation(built?.operations?.[0]);
}

/// Send `{ func, auth }` to the engine fee relayer. The relayer checks the
/// allowed host functions, signs the outer envelope with its own account and
/// pays the fee.
export async function relayToEngine(
  engineUrl: string,
  payload: RelayPayload,
): Promise<{ hash: string; ledger: number | null; action: string }> {
  const response = await fetch(`${engineUrl}/api/relay`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await response.json().catch(() => ({}))) as { hash?: string; ledger?: number | null; action?: string; message?: string; error?: string };
  if (!response.ok || !body.hash) throw new Error(body.message ?? body.error ?? `The relayer answered ${response.status}.`);
  return { hash: body.hash, ledger: body.ledger ?? null, action: body.action ?? '' };
}
