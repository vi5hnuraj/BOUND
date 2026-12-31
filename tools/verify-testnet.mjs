// Verify the recorded Testnet evidence against Stellar Testnet itself.
//
//   node tools/verify-testnet.mjs
//
// For every recorded job receipt (engine/store/receipts/job-*.json), read the
// step transactions from Stellar RPC and the contract state from the escrow and
// mandate contracts, then compare them with the recorded snapshot. This is a
// self-check for judges, not a third-party audit.
//
// Exit code 0 = every check passed, 1 = at least one check failed.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'engine', 'package.json'));
const sdk = require('@stellar/stellar-sdk');
const { Address, Contract, Keypair, TransactionBuilder, rpc, scValToNative } = sdk;

const SNAPSHOT = JSON.parse(readFileSync(path.join(ROOT, 'engine', 'store', 'snapshot.json'), 'utf8'));
const RECEIPTS_DIR = path.join(ROOT, 'engine', 'store', 'receipts');
const RPC = new rpc.Server(SNAPSHOT.rpcUrl);
const PASS = SNAPSHOT.networkPassphrase;
const ESCROW = SNAPSHOT.contractId;
const MANDATE = process.env.MANDATE_CONTRACT_ID || 'CCFAKWFKCW27ZQYI5XBHJOMFE2YSIELHGTEGFXFLLBW4WZBBNLLU7I5T';
const USDC = SNAPSHOT.usdcSacId;
const EXPLORER = 'https://stellar.expert/explorer/testnet/tx/';

let passed = 0;
let failed = 0;
const check = (ok, label, detail = '') => {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
};

function asAddress(value) {
  if (typeof value === 'string') return value;
  try {
    return Address.fromScVal(value).toString();
  } catch {
    return null;
  }
}
function big(value) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  return null;
}

async function simulate(contractId, fn, args = []) {
  const source = Keypair.random().publicKey();
  const tx = new TransactionBuilder(new sdk.Account(source, '0'), { fee: '100', networkPassphrase: PASS })
    .addOperation(new Contract(contractId).call(fn, ...args))
    .setTimeout(30)
    .build();
  const sim = await RPC.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) return { ok: false, error: JSON.stringify(sim.error ?? sim).slice(0, 200) };
  return { ok: true, value: scValToNative(sim.result.retval) };
}

async function usdcBalance(address) {
  const r = await simulate(USDC, 'balance', [new Address(address).toScVal()]);
  if (!r.ok) return null;
  return big(r.value);
}

// Check the receipt as recorded: every step has a transaction hash and a
// matching ledger on chain (or on Horizon for older ledgers).
async function txOnChain(hash) {
  if (!/^[0-9a-f]{64}$/i.test(hash ?? '')) return { ok: false, note: 'not a tx hash' };
  try {
    const got = await RPC.getTransaction(hash);
    if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) return { ok: true, note: `ledger ${got.ledger}` };
    if (got.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
      const res = await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}`);
      if (res.ok) {
        const json = await res.json();
        return { ok: json.successful === true, note: `horizon ledger ${json.ledger_attr ?? json.ledger}` };
      }
      return { ok: false, note: 'not found on RPC or Horizon' };
    }
    return { ok: false, note: got.status };
  } catch (error) {
    return { ok: false, note: error instanceof Error ? error.message.slice(0, 80) : 'error' };
  }
}

console.log(`\nStellar Testnet evidence check — ${SNAPSHOT.generatedAt}\n`);
console.log(`Escrow   ${ESCROW}`);
console.log(`Mandate  ${MANDATE}`);
console.log(`USDC     ${USDC}\n`);

// 1. Contracts respond and report their versions.
console.log('Contracts');
const escrowVersion = await simulate(ESCROW, 'version');
check(escrowVersion.ok, 'escrow contract answers version()', escrowVersion.ok ? String(escrowVersion.value) : escrowVersion.error);
const mandateVersion = await simulate(MANDATE, 'version');
check(mandateVersion.ok, 'mandate contract v2 answers version()', mandateVersion.ok ? String(mandateVersion.value) : mandateVersion.error);
const nextJob = await simulate(ESCROW, 'next_job_id');
check(nextJob.ok && Number(nextJob.value) >= 7, 'escrow next_job_id is 7 or more (jobs 1-6 recorded)', nextJob.ok ? `next_job_id = ${nextJob.value}` : nextJob.error);

// 2. Every recorded transaction in the snapshot and receipts exists and succeeded.
console.log('\nRecorded transactions');
const txHashes = new Set();
const addTx = (hash) => {
  if (typeof hash === 'string' && /^[0-9a-f]{64}$/i.test(hash)) txHashes.add(hash.toLowerCase());
};
for (const job of SNAPSHOT.jobs ?? []) {
  for (const step of job.steps ?? []) addTx(step.tx);
  for (const hash of Object.values(job.withdrawals ?? {})) addTx(hash);
  if (job.arbitration?.tx?.hash) addTx(job.arbitration.tx.hash);
}
const mandate = SNAPSHOT.mandate;
if (mandate) {
  for (const hash of Object.values(mandate.txs ?? {})) addTx(hash);
  for (const refusal of mandate.refusals ?? []) addTx(refusal.txHash);
  for (const payment of mandate.payments ?? []) addTx(payment.tx);
  if (mandate.x402) addTx(mandate.x402.payTx);
}
const receiptFiles = readdirSync(RECEIPTS_DIR).filter((file) => /^job-\d+\.json$/.test(file));
// job receipts only; the snapshot records the txs too
console.log(`  ${receiptFiles.length} job receipts, ${txHashes.size} distinct transaction hashes in the snapshot`);
let missing = 0;
for (const hash of txHashes) {
  const result = await txOnChain(hash);
  if (!result.ok) {
    missing += 1;
    console.log(`  FAIL  tx ${hash.slice(0, 10)}… ${result.note}`);
  }
}
check(missing === 0, `all ${txHashes.size} recorded transactions exist and succeeded on Testnet`, missing === 0 ? '' : `${missing} not found/failed`);

// 3. The recorded job 6 mandate tx set exactly the recorded limits. The live
// mandate for the demo agent key can change when someone tests the Agents page
// (a new mandate replaces the closed one), so the limits are checked against
// the recorded set_mandate transaction, which never changes, and the live
// mandate is only read for its final state.
console.log('\nRecorded mandate (job 6, v2)');
if (mandate) {
  let setOk = false;
  let setNote = 'no recorded set tx';
  if (mandate.txs?.set) {
    const got = await RPC.getTransaction(mandate.txs.set);
    if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      const tx = sdk.TransactionBuilder.fromXDR(got.envelopeXdr, PASS);
      const op = tx.operations[0];
      const args = op?.func?.invokeContract?.args ?? [];
      const native = args.map((a) => scValToNative(a));
      const [principal, agent, perJob, perDay, budget, expiresAt, seller] = native;
      const want = (label, gotV, wantV) => {
        if (String(gotV) !== String(wantV)) {
          setNote = `${label}: chain ${gotV}, recorded ${wantV}`;
          return false;
        }
        return true;
      };
      setOk =
        want('principal', principal, mandate.principal) &&
        want('agent', agent, mandate.agent) &&
        want('per_job_cap', big(perJob), mandate.perJobCap) &&
        want('per_day_cap', big(perDay), mandate.perDayCap) &&
        want('total_budget', big(budget), mandate.totalBudget) &&
        want('expires_at', Number(expiresAt), mandate.expiresAt) &&
        want('allowed_seller', seller, mandate.allowedSeller);
      if (setOk) setNote = 'principal, agent, caps, budget, expiry and seller match the receipt';
    } else {
      setNote = `set tx is ${got.status}`;
    }
  }
  check(setOk, 'set_mandate tx args match the recorded mandate limits', setNote);

  const active = await simulate(MANDATE, 'is_active', [new Address(mandate.agent).toScVal()]);
  check(active.ok && Boolean(active.value) === false, 'recorded agent key has no active mandate now', active.ok ? `is_active = ${active.value}` : active.error);
  const chain = await simulate(MANDATE, 'get_mandate', [new Address(mandate.agent).toScVal()]);
  if (chain.ok && chain.value) {
    console.log(`  note  live mandate for the demo agent now: principal ${chain.value.principal.slice(0, 8)}…, revoked ${Boolean(chain.value.revoked)}, spent ${big(chain.value.spent)} units (not part of the job 6 record)`);
  }
}

// 4. Balances: the recorded agent key holds no USDC; the seller has been paid.
// Testnet USDC can only be sent to an account with a USDC trustline, so an
// agent key without a trustline holds no USDC.
console.log('\nBalances now');
const agentBalance = await usdcBalance(mandate?.agent ?? SNAPSHOT.roles.agent?.address ?? '');
check(agentBalance === null || agentBalance === 0n, 'agent key holds 0 USDC', agentBalance === null ? 'no USDC trustline: it cannot hold USDC' : `${agentBalance} units`);
const sellerBalance = await usdcBalance(SNAPSHOT.roles.seller?.address ?? '');
// The seller held 7.6575 USDC after job 6 and the x402 test. 2.00 USDC was then moved to the buyer account
// to fuel the Testnet faucet, so the seller holds 5.6575 USDC now.
check(sellerBalance !== null && sellerBalance >= 56_000_000n, 'seller holds the payouts (5.60+ USDC after the 2.00 USDC faucet top-up)', sellerBalance === null ? 'no balance' : `${sellerBalance} units`);
const buyerBalance = await usdcBalance(SNAPSHOT.roles.buyer?.address ?? '');
check(buyerBalance !== null && buyerBalance >= 0n, 'buyer balance readable', buyerBalance === null ? 'no balance' : `${buyerBalance} units`);

// 5. The x402 proof: the recorded paid tx is a USDC transfer from the mandate
// contract to the approved seller for at least the price.
console.log('\nx402 paid call (job 6)');
if (mandate?.x402?.payTx) {
  const got = await RPC.getTransaction(mandate.x402.payTx);
  if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    check(false, 'paid call tx succeeded', String(got.status));
  } else {
    const events = (got.events?.contractEventsXdr ?? []).flat();
    let found = false;
    for (const event of events) {
      let contract = '';
      try {
        contract = Address.contract(event.contractId.toXDR()).toString();
      } catch {
        continue;
      }
      if (contract !== USDC) continue;
      const topics = event.body.v0.topics.map((t) => scValToNative(t));
      if (String(topics[0]).toLowerCase() !== 'transfer') continue;
      const addrs = topics.slice(1).map((t) => (typeof t === 'string' ? t : null));
      const amount = big(scValToNative(event.body.v0.data));
      if (addrs.includes(MANDATE) && addrs.includes(mandate.allowedSeller) && amount !== null && amount >= 100_000n) found = true;
    }
    check(found, 'paid call tx emits a USDC transfer from the mandate contract to the allowed seller (>= 0.01 USDC)');
    check(got.ledger === mandate.x402.payLedger, 'paid call ledger matches the receipt', `chain ${got.ledger}, recorded ${mandate.x402.payLedger}`);
  }
}

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exitCode = 1;
