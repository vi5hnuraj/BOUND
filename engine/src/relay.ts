import { Address, Operation, TransactionBuilder, rpc, xdr } from '@stellar/stellar-sdk';

import type { Escrow } from './chain.js';
import type { Config } from './config.js';

/// WASM hash of the Passkey Kit smart-wallet contract (v1.1) that the relayer
/// accepts for passkey wallet deployments. See stellar/passkey-kit.
export const PASSKEY_WALLET_WASM_HASH = '97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e';

/// Mandate functions a passkey owner may send through the relayer.
const ALLOWED_MANDATE_FNS = new Set(['set_mandate', 'revoke']);

export type RelayRequest = { func?: string; auth?: string[] };
export type RelayResult = { hash: string; ledger: number | null };

/// The relayer only submits transactions the browser has already authorized
/// with a passkey: the auth entries carry the WebAuthn signatures. It signs the
/// outer envelope with the recorded buyer key (the fee payer) and pays the fee.
/// Everything else in the request is refused before simulation.
/// SDK 17 XDR: HostFunction is a typed union (`func.type`), and each variant
/// carries its arguments as fields.
function checkHostFunction(func: xdr.HostFunction, mandateId: string): string {
  if (func.type === 'hostFunctionTypeInvokeContract') {
    const call = func.invokeContract;
    const target = Address.fromScAddress(call.contractAddress).toString();
    const fn = String(call.functionName);
    if (target !== mandateId || !ALLOWED_MANDATE_FNS.has(fn)) {
      throw new Error(`relay refused: ${fn} on ${target} is not allowed`);
    }
    return fn;
  }
  if (func.type === 'hostFunctionTypeCreateContractV2') {
    const executable = func.createContractV2.executable;
    if (executable.type !== 'contractExecutableWasm') {
      throw new Error('relay refused: only WASM passkey wallet deploys are allowed');
    }
    const wasmHash = Buffer.from(executable.wasmHash.toXdrObject() as Uint8Array).toString('hex');
    if (wasmHash !== PASSKEY_WALLET_WASM_HASH) throw new Error('relay refused: unknown wallet WASM hash');
    return 'create_wallet';
  }
  throw new Error(`relay refused: host function ${String((func as { type?: string }).type)} is not allowed`);
}

export async function relayPasskeyTx(
  escrow: Escrow,
  cfg: Config,
  mandateId: string,
  body: RelayRequest,
): Promise<RelayResult & { action: string }> {
  const func = typeof body.func === 'string' ? body.func.trim() : '';
  const auth = Array.isArray(body.auth) ? body.auth : [];
  if (!func) throw new Error('func is required (base64 HostFunction XDR)');
  if (auth.length > 4) throw new Error('relay refused: too many auth entries');
  const hostFn = xdr.HostFunction.fromXDR(func, 'base64');
  const action = checkHostFunction(hostFn, mandateId);
  const entries = auth.map((entry) => {
    if (typeof entry !== 'string') throw new Error('auth entries must be base64 strings');
    return xdr.SorobanAuthorizationEntry.fromXDR(entry, 'base64');
  });

  const server = escrow.server;
  const relayer = cfg.buyer;
  const source = await server.getAccount(relayer.publicKey());
  const tx = new TransactionBuilder(source, { fee: '1000000', networkPassphrase: cfg.networkPassphrase })
    .addOperation(Operation.invokeHostFunction({ func: hostFn, auth: entries }))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) {
    const err = (sim as { error?: unknown }).error;
    throw new Error(`relay simulation failed: ${typeof err === 'string' ? err : JSON.stringify(err ?? sim).slice(0, 300)}`);
  }
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(relayer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status !== 'PENDING' && sent.status !== 'DUPLICATE') {
    throw new Error(`relay submit failed (${sent.status}): ${JSON.stringify(sent.errorResult ?? '').slice(0, 300)}`);
  }
  for (let i = 0; i < 30; i += 1) {
    const got = await server.getTransaction(sent.hash);
    if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) return { hash: sent.hash, ledger: got.ledger ?? null, action };
    if (got.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error(`relayed transaction ${sent.hash} failed on chain`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`relayed transaction ${sent.hash} was not confirmed in time`);
}
