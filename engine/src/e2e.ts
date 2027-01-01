import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { caseIntegrity, hashCanonical, hashText, responseHashOf, type EvidenceCase, type JobTerms } from './canonical.js';
import { Escrow } from './chain.js';
import { ENGINE_DIR, formatUnits, loadConfig, parseUnits, STORE_DIR } from './config.js';
import { AmountLimiter, RateLimiter } from './limits.js';
import { ensureStore, jsonReplacer, readActivity, readCase, writeReceipt } from './store.js';
import { localVerdictDigest } from './verdict.js';

/// End-to-end test of Bound on Stellar Testnet.
///
///   npm run e2e            offline rule checks + every engine API read/refusal
///   npm run e2e -- --live  also runs one real 1.00 USDC job through the API:
///                          create → fund → deliver → dispute → respond → rule → withdraw
///
/// The live run spends Testnet USDC from the buyer account and adds the job to
/// the engine snapshot (so the web app shows it). The default run spends nothing.

const LIVE = process.argv.includes('--live');
const TEST_PORT = 8799;

type Band = { lowBps: number; highBps: number; center?: number };
type VerdictFields = { jobId: number; sellerAwardBps: number; evidenceHash: string; rationaleHash: string; issuedAt: number; validUntil: number };
type Money = {
  amount: string;
  bond: string;
  bondToSeller: string;
  arbitrationFee: string;
  arbitrationFeeBps: number;
  sellerAmount: string;
  buyerAmount: string;
};
type Arbitration = {
  engine: string;
  model: string;
  verdict: VerdictFields;
  ruling: {
    sellerAwardBps: number;
    rationale: string;
    model: string;
    band: Band;
    boundedBand: Band;
    offers: { lowBps: number; highBps: number };
    clamped: boolean;
    flags: string[];
  };
  digest: string;
  onChainDigest: string;
  certified: boolean;
  band: Band;
  boundedBand: Band;
  offers: { lowBps: number; highBps: number };
  clamped: boolean;
  flags: string[];
  notes: string[];
  signals: Record<string, unknown> & { deliverableText?: string };
  money: Money;
  tx: { hash: string; ledger: number | null } | null;
  explorer: string | null;
};
type Receipt = {
  jobId: number;
  flow: string;
  state: string;
  title: string;
  buyer?: string;
  seller?: string;
  arbiter?: string;
  createdAt?: string;
  terms?: JobTerms;
  claim?: string;
  statement?: string;
  bundle?: unknown;
  response?: unknown;
  amount: string;
  amountUnits: string;
  termsHash: string;
  disputeHash: string | null;
  responseHash: string | null;
  deliverable: { text: string; hash: string } | null;
  steps: { step: string; actor: string; label: string; tx: string; explorer: string; ledger: number | null; at: string }[];
  arbitration?: Arbitration;
  withdrawals: Record<string, string>;
};
type Snapshot = {
  generatedAt: string;
  network: string;
  networkPassphrase: string;
  rpcUrl: string;
  contractId: string;
  usdcSacId: string;
  usdcDecimals: number;
  version: string;
  config: Record<string, string | number | boolean>;
  engineModel: string;
  roles: Record<string, { address: string; name: string; role: string }>;
  balances: Record<string, string>;
  jobs: Receipt[];
  activity: { at: string; jobId: number; actor: string; action: string; tx: string | null }[];
};
type ApiResponse = { status: number; body: Record<string, unknown> };

const HEX64 = /^[0-9a-f]{64}$/;
const txUrl = (hash: string): string => `https://stellar.expert/explorer/testnet/tx/${hash}`;

let passed = 0;
const failures: string[] = [];

async function step(name: string, body: () => void | Promise<void>): Promise<void> {
  try {
    await body();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    failures.push(`${name}: ${message}`);
    console.log(`  FAIL  ${name}\n        ${message}`);
  }
}

/// Independent mirror of the contract's settlement_split, written here so the
/// test does not reuse the code it is checking.
function splitSettlement(amount: bigint, bond: bigint, fee: bigint, sellerAwardBps: number) {
  const mulBps = (value: bigint, bps: number): bigint => (value * BigInt(bps)) / 10_000n;
  const sellerGross = mulBps(amount, sellerAwardBps);
  let sellerFee = mulBps(fee, 10_000 - sellerAwardBps);
  let buyerFee = fee - sellerFee;
  if (sellerFee > sellerGross) {
    buyerFee += sellerFee - sellerGross;
    sellerFee = sellerGross;
  }
  const fromBond = buyerFee < bond ? buyerFee : bond;
  buyerFee -= fromBond;
  const buyerGross = amount - sellerGross;
  if (buyerFee > buyerGross) {
    sellerFee += buyerFee - buyerGross;
    buyerFee = buyerGross;
  }
  const bondRemaining = bond - fromBond;
  const bondToSeller = mulBps(bondRemaining, sellerAwardBps);
  return { sellerAmount: sellerGross - sellerFee + bondToSeller, buyerAmount: buyerGross - buyerFee + (bondRemaining - bondToSeller), bondToSeller };
}

type EngineServer = { base: string; stop: () => Promise<void> };

async function startEngine(port: number, extraEnv: Record<string, string> = {}): Promise<EngineServer> {
  const tsx = path.join(ENGINE_DIR, 'node_modules', 'tsx');
  if (!existsSync(tsx)) throw new Error(`tsx not found at ${tsx}; run "npm install" in engine/ first`);
  // Start Node itself: on Windows node_modules/.bin/tsx is a shell script that spawn cannot run.
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: ENGINE_DIR,
    env: { ...process.env, ENGINE_PORT: String(port), ENGINE_ADMIN_TOKEN: '', ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  const stop = async (): Promise<void> => {
    if (child.exitCode !== null) return;
    child.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 3000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  };
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) return { base, stop };
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  await stop();
  throw new Error(`the engine did not become healthy on port ${port}. Output:\n${output.slice(-1500)}`);
}

function makeClient(base: string) {
  return async function api(method: 'GET' | 'POST', route: string, body?: unknown): Promise<ApiResponse> {
    const response = await fetch(`${base}${route}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const parsed = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: response.status, body: parsed };
  };
}

async function main(): Promise<void> {
  ensureStore();
  const cfg = loadConfig();
  const escrow = new Escrow(cfg);
  const snapshotFile = path.join(STORE_DIR, 'snapshot.json');
  const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8')) as Snapshot;
  const contractId = snapshot.contractId;

  console.log(`\nBound e2e · contract ${contractId} · ${LIVE ? 'live run ON (spends Testnet USDC)' : 'live run off (add --live to run one real job)'}\n`);

  // ------------------------------------------------------------ 1. records
  console.log('1. Recorded run (offline: case files, hashes, digest, payout arithmetic)');

  await step('snapshot lists jobs 1, 2 and 3', () => {
    for (const id of [1, 2, 3]) assert.ok(snapshot.jobs.some((job) => job.jobId === id), `job ${id} missing from snapshot`);
  });

  await step('every recorded step carries a 64-hex transaction hash', () => {
    for (const job of snapshot.jobs) {
      assert.ok(job.steps.length > 0, `job ${job.jobId} has no steps`);
      for (const entry of job.steps) assert.match(entry.tx, HEX64, `job ${job.jobId} step ${entry.step}`);
    }
  });

  await step('job 1 case files hash to the terms, dispute and response pinned on chain', () => {
    const receipt = snapshot.jobs.find((job) => job.jobId === 1);
    assert.ok(receipt, 'job 1 missing');
    const evidenceCase = readCase(1);
    assert.ok(evidenceCase, 'case files for job 1 missing');
    assert.deepEqual(caseIntegrity(evidenceCase), []);
    assert.equal(hashCanonical(evidenceCase.terms), receipt.termsHash);
    assert.equal(hashCanonical(evidenceCase.bundle), receipt.disputeHash);
    assert.ok(evidenceCase.response, 'seller response missing');
    assert.equal(responseHashOf(evidenceCase.response), receipt.responseHash);
    assert.ok(receipt.deliverable, 'deliverable missing');
    assert.equal(hashText(receipt.deliverable.text), receipt.deliverable.hash);
  });

  await step('job 1 verdict digest recomputes locally and matches the certified digest', () => {
    const arbitration = snapshot.jobs.find((job) => job.jobId === 1)?.arbitration;
    assert.ok(arbitration, 'job 1 has no arbitration');
    const digest = localVerdictDigest(contractId, arbitration.verdict);
    assert.equal(digest, arbitration.digest);
    assert.equal(arbitration.digest, arbitration.onChainDigest);
    assert.equal(arbitration.certified, true);
  });

  await step('job 1 ruling is inside the rule band and the offers, and the payout arithmetic matches', () => {
    const arbitration = snapshot.jobs.find((job) => job.jobId === 1)?.arbitration;
    assert.ok(arbitration, 'job 1 has no arbitration');
    assert.equal(arbitration.verdict.sellerAwardBps, 7500);
    assert.deepEqual(arbitration.ruling.band, { lowBps: 6000, highBps: 9000, center: 7500 });
    assert.equal(arbitration.ruling.boundedBand.lowBps, 6000);
    assert.equal(arbitration.ruling.boundedBand.highBps, 8000);
    assert.ok(arbitration.verdict.sellerAwardBps >= arbitration.offers.lowBps && arbitration.verdict.sellerAwardBps <= arbitration.offers.highBps);
    const money = arbitration.money;
    const split = splitSettlement(BigInt(money.amount), BigInt(money.bond), BigInt(money.arbitrationFee), arbitration.verdict.sellerAwardBps);
    assert.equal(split.sellerAmount.toString(), money.sellerAmount);
    assert.equal(split.buyerAmount.toString(), money.buyerAmount);
    assert.equal(split.bondToSeller.toString(), money.bondToSeller);
  });

  await step('job 2 is a clean accept: seller credited 0.975 USDC of the 1.00 job', () => {
    const receipt = snapshot.jobs.find((job) => job.jobId === 2);
    assert.ok(receipt, 'job 2 missing');
    assert.equal(receipt.state, 'Settled');
    assert.equal(receipt.withdrawals['seller'], '9750000');
  });

  await step('job 3 is a refund after the deadline: buyer got the 0.50 USDC back', () => {
    const receipt = snapshot.jobs.find((job) => job.jobId === 3);
    assert.ok(receipt, 'job 3 missing');
    assert.equal(receipt.state, 'Refunded');
    assert.equal(receipt.withdrawals['buyer'], '5000000');
  });

  // -------------------------------------------------------------- 2. the API
  console.log('\n2. Engine HTTP API (own server on a spare port: reads and refusals)');

  let server: EngineServer | null = null;
  try {
    server = await startEngine(TEST_PORT);
  } catch (error) {
    failures.push(`engine server: ${error instanceof Error ? error.message : String(error)}`);
    console.log(`  FAIL  engine server\n        ${failures[failures.length - 1]}`);
  }

  if (server !== null) {
    const api = makeClient(server.base);
    try {
      await step('GET /health reports the contract', async () => {
        const response = await api('GET', '/health');
        assert.equal(response.status, 200);
        assert.equal(response.body['ok'], true);
        assert.equal(response.body['contractId'], contractId);
      });

      await step('GET /api/config matches the snapshot guardrails and roles', async () => {
        const response = await api('GET', '/api/config');
        assert.equal(response.status, 200);
        const config = response.body['config'] as Record<string, unknown>;
        assert.equal(Number(config['platform_fee_bps']), snapshot.config['platformFeeBps']);
        assert.equal(Number(config['arbitration_fee_bps']), snapshot.config['arbitrationFeeBps']);
        assert.equal(String(config['arbitration_fee_floor']), snapshot.config['arbitrationFeeFloor']);
        assert.equal(String(config['max_job_amount']), snapshot.config['maxJobAmount']);
        assert.equal(String(config['max_open_value']), snapshot.config['maxOpenValue']);
        const roles = response.body['roles'] as Record<string, string>;
        for (const key of ['buyer', 'seller', 'arbiter', 'treasury', 'owner']) {
          assert.equal(roles[key], snapshot.roles[key]?.address, `role ${key} differs from the snapshot`);
        }
      });

      await step('GET /api/jobs/1 returns the certified 7500 bps verdict', async () => {
        const response = await api('GET', '/api/jobs/1');
        assert.equal(response.status, 200);
        const job = response.body['job'] as Record<string, unknown>;
        assert.equal(job['state'], 'Settled');
        const receipt = response.body['receipt'] as { arbitration?: Arbitration };
        assert.equal(receipt.arbitration?.certified, true);
        assert.equal(receipt.arbitration?.ruling.sellerAwardBps, 7500);
      });

      await step('GET /api/cases/1 returns a case that passes integrity', async () => {
        const response = await api('GET', '/api/cases/1');
        assert.equal(response.status, 200);
        assert.deepEqual(response.body['integrity'], []);
        const evidenceCase = response.body['case'] as EvidenceCase;
        assert.equal(hashCanonical(evidenceCase.bundle), snapshot.jobs.find((job) => job.jobId === 1)?.disputeHash);
      });

      await step('POST /api/jobs with an empty body is refused with 400', async () => {
        const response = await api('POST', '/api/jobs', {});
        assert.equal(response.status, 400);
        assert.equal(response.body['message'], 'title is required');
      });

      await step('POST /api/rule/1 is refused with 409: the job is already settled', async () => {
        const response = await api('POST', '/api/rule/1', {});
        assert.equal(response.status, 409);
        assert.equal(response.body['error'], 'refused');
        assert.ok(Array.isArray(response.body['reasons']) && (response.body['reasons'] as unknown[]).length > 0);
      });

      await step('GET /api/activity returns the engine feed', async () => {
        const response = await api('GET', '/api/activity');
        assert.equal(response.status, 200);
        assert.ok(Array.isArray(response.body['activity']) && (response.body['activity'] as unknown[]).length > 0);
      });

      await step('an unknown route or job returns 404', async () => {
        for (const route of ['/nope', '/api/jobs/999999999', '/api/jobs/abc']) {
          const response = await api('GET', route);
          assert.equal(response.status, 404, route);
          assert.equal(response.body['error'], 'not_found');
        }
      });

      await step('limiters: per-IP request count and amount caps slide with the window', () => {
        const count = new RateLimiter(2, 1000);
        assert.equal(count.take('a', 0).ok, true);
        assert.equal(count.take('a', 100).ok, true);
        const third = count.take('a', 200);
        assert.equal(third.ok, false);
        if (!third.ok) assert.ok(third.retryAfterSeconds >= 1);
        assert.equal(count.take('b', 200).ok, true);
        assert.equal(count.take('a', 1001).ok, true);
        const amount = new AmountLimiter(10n, 1000);
        assert.equal(amount.take('ip', 6n, 0).ok, true);
        assert.equal(amount.take('ip', 5n, 10).ok, false);
        assert.equal(amount.take('ip', 4n, 20).ok, true);
        assert.equal(amount.take('other', 10n, 20).ok, true);
        assert.equal(amount.take('ip', 1n, 1001).ok, true);
        const total = new AmountLimiter(5n, 1000);
        assert.equal(total.take('all', 5n, 0).ok, true);
        assert.equal(total.take('all', 5n, 1).ok, false);
        total.release('all', 5n);
        assert.equal(total.take('all', 5n, 2).ok, true);
      });

      await step('hosted mode: buyer-key routes need the admin token, public jobs are capped', async () => {
        const token = 'e2e-admin-token-0123456789';
        const hosted = await startEngine(TEST_PORT + 1, {
          ENGINE_ADMIN_TOKEN: token,
          ENGINE_PUBLIC_URL: `http://127.0.0.1:${TEST_PORT + 1}`,
          PUBLIC_JOB_MAX_USDC: '0.05',
          PUBLIC_JOB_DAILY_USDC: '0.10',
          PUBLIC_JOB_IP_MAX: '2',
          FAUCET_IP_MAX_USDC: '0.05',
          FAUCET_DAILY_USDC: '0',
          TRUST_PROXY: '1',
        });
        try {
          const h = makeClient(hosted.base);
          const health = await h('GET', '/health');
          assert.equal(health.body['hosted'], true);
          assert.equal((health.body['limits'] as Record<string, unknown>)['publicJobMaxUsdc'], '0.05');

          // The faucet total holds for a visitor who sends a new address each time.
          for (const address of ['198.51.100.1', '198.51.100.2']) {
            const grant = await fetch(`${hosted.base}/api/faucet`, {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'x-forwarded-for': address },
              body: JSON.stringify({ account: `G${'A'.repeat(55)}` }),
            });
            assert.equal(grant.status, 429);
            assert.match(String(((await grant.json()) as { message?: string }).message), /total for the day/);
          }

          const capped = await h('POST', '/api/jobs', { title: 'Public test job', deliverableSpec: 'A one-line answer.', amount: '0.50' });
          assert.equal(capped.status, 400);
          assert.match(String(capped.body['message']), /capped at 0\.05 USDC/);

          for (const route of [
            '/api/jobs/1/accept',
            '/api/jobs/1/deliver',
            '/api/jobs/1/dispute',
            '/api/jobs/1/respond',
            '/api/jobs/1/withdraw',
            '/api/mandate',
            '/api/mandate/revoke',
            '/api/mandate/close',
            '/api/mandate/pay',
            '/api/rule/1',
          ]) {
            const refused = await h('POST', route, {});
            assert.equal(refused.status, 401, `${route} must need the token`);
            assert.equal(refused.body['error'], 'unauthorized');
          }

          const wrong = await fetch(`${hosted.base}/api/mandate`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-engine-token': 'not-the-token' },
            body: '{}',
          });
          assert.equal(wrong.status, 401);

          // With the right token the gate opens; an empty body still fails validation, not auth.
          const opened = await fetch(`${hosted.base}/api/mandate`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-engine-token': token },
            body: '{}',
          });
          assert.equal(opened.status, 400);

          const reads = await h('GET', '/api/config');
          assert.equal(reads.status, 200);
          const challenge = await h('GET', '/paid/rule-analysis?jobId=1');
          assert.equal(challenge.status, 402);
          const accepts = challenge.body['accepts'] as { resource?: string }[];
          assert.equal(accepts[0]?.resource, `http://127.0.0.1:${TEST_PORT + 1}/paid/rule-analysis?jobId=1`);
        } finally {
          await hosted.stop();
        }
      });

      // -------------------------------------------------------- 3. live run
      if (LIVE) {
        console.log('\n3. Live Testnet job through the API: 1.00 USDC dispute, rule and withdraw');
        try {
          await runLiveJob(api, escrow, cfg, snapshot, snapshotFile);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          failures.push(`live job: ${message}`);
          console.log(`  FAIL  live job\n        ${message}`);
        }
      } else {
        console.log('\n3. Live Testnet job skipped (run "npm run e2e -- --live" to spend Testnet USDC on one real job)');
      }
    } finally {
      await server.stop();
    }
  }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length > 0) {
    for (const failure of failures) console.log(`  - ${failure}`);
    process.exitCode = 1;
  }
}

async function runLiveJob(
  api: (method: 'GET' | 'POST', route: string, body?: unknown) => Promise<ApiResponse>,
  escrow: Escrow,
  cfg: ReturnType<typeof loadConfig>,
  snapshot: Snapshot,
  snapshotFile: string,
): Promise<void> {
  const DECIMALS = cfg.usdcDecimals;
  const title = 'Invoice line-item extraction, batch 21';
  const amount = parseUnits('1.00', DECIMALS);
  const bond = (amount * 500n) / 10_000n;
  const deliverable = [
    'invoice,date,vendor,total',
    'INV-2101,2026-12-02,Northwind Supply,128.40',
    'INV-2102,2026-12-03,Acme Ltd,64.00',
    'INV-2103,2026-12-04,Northwind Supply,210.75',
    'INV-2104,2026-12-05,Acme Ltd,88.10',
    'INV-2105,2026-12-06,Northwind Supply,45.00',
    'INV-2106,2026-12-07,Acme Ltd,302.90',
    'INV-2107,2026-12-08,Northwind Supply,19.99',
    'INV-2108,2026-12-09,Acme Ltd,156.30',
    'INV-2109,2026-12-10,Northwind Supply,77.25',
    'INV-2110,2026-12-11,Acme Ltd,91.60',
  ].join('\n');
  const claim = 'The vendor names do not match the agreed spelling: one required vendor is missing, so I offer 35% of the batch.';
  const statement = 'All ten invoices and their totals are present. One vendor trades under a shorter name than the agreed spelling; I ask 75% for the batch.';

  const balanceBefore = await escrow.balanceOf(cfg.buyer.publicKey());
  if (balanceBefore < amount + bond) {
    throw new Error(
      `buyer has ${formatUnits(balanceBefore, DECIMALS)} USDC but this test needs ${formatUnits(amount + bond, DECIMALS)} USDC; fund ${cfg.buyer.publicKey()} on Testnet first`,
    );
  }

  const createdAt = new Date().toISOString();

  // create + fund
  const created = await api('POST', '/api/jobs', {
    title,
    deliverableSpec: 'A CSV with one row per invoice: invoice, date, vendor, total. Ten invoices plus the header row.',
    amount: '1.00',
    criteria: [
      { id: 'c1', text: 'The CSV lists ten invoice rows', weight: 40, check: { type: 'count', unit: 'lines', min: 11 } },
      { id: 'c2', text: 'The vendor names use the agreed spelling', weight: 30, check: { type: 'contains', all: ['Northwind Supply', 'Acme Office'] } },
      { id: 'c3', text: 'The totals add up to the invoice amounts', weight: 30 },
    ],
    deliveryWindow: 7200,
    reviewWindow: 3600,
  });
  assert.equal(created.status, 201, `create failed: ${JSON.stringify(created.body)}`);
  const jobId = Number(created.body['jobId']);
  const createdTx = (created.body['transactions'] as { create: string; fund: string }).create;
  const fundedTx = (created.body['transactions'] as { create: string; fund: string }).fund;
  assert.ok(Number.isInteger(jobId) && jobId > 0);
  assert.ok(!snapshot.jobs.some((job) => job.jobId === jobId), `job ${jobId} is already in the snapshot`);
  assert.equal(created.body['amount'], amount.toString());
  assert.equal(created.body['state'], 'Funded');
  assert.match(String(created.body['termsHash']), HEX64);
  assert.match(createdTx, HEX64);
  assert.match(fundedTx, HEX64);
  console.log(`  PASS  POST /api/jobs created and funded job ${jobId}`);

  // deliver
  const delivered = await api('POST', `/api/jobs/${jobId}/deliver`, { content: deliverable });
  assert.equal(delivered.status, 200, `deliver failed: ${JSON.stringify(delivered.body)}`);
  assert.equal(delivered.body['deliverableHash'], hashText(deliverable));
  console.log('  PASS  POST /api/jobs/:id/deliver pinned the deliverable hash');

  // dispute
  const disputed = await api('POST', `/api/jobs/${jobId}/dispute`, { claim, offerBps: 3500 });
  assert.equal(disputed.status, 200, `dispute failed: ${JSON.stringify(disputed.body)}`);
  const disputeHash = String(disputed.body['disputeHash']);
  assert.match(disputeHash, HEX64);
  console.log('  PASS  POST /api/jobs/:id/dispute pinned the evidence bundle and posted the 5% bond');

  // respond
  const responded = await api('POST', `/api/jobs/${jobId}/respond`, { statement, askBps: 7500 });
  assert.equal(responded.status, 200, `respond failed: ${JSON.stringify(responded.body)}`);
  const responseHash = String(responded.body['responseHash']);
  assert.match(responseHash, HEX64);
  console.log('  PASS  POST /api/jobs/:id/respond pinned the seller answer');

  // rule
  const ruled = await api('POST', `/api/rule/${jobId}`, {});
  assert.equal(ruled.status, 200, `rule failed: ${JSON.stringify(ruled.body)}`);
  const rule = ruled.body as unknown as Arbitration & { jobId: number; verdict: VerdictFields };
  // c1 passes (40), c2 earns 1/2 (15), c3 is open (30): earned 55, open 30 → band 5500–8500, centre 7000.
  // Offers 3500–7500 narrow the band to 5500–7500; the centre 7000 is inside → award 7000 bps.
  assert.equal(rule.certified, true);
  assert.equal(rule.digest, rule.onChainDigest);
  assert.equal(localVerdictDigest(snapshot.contractId, rule.verdict), rule.digest);
  assert.equal(rule.ruling.sellerAwardBps, 7000);
  assert.equal(rule.verdict.sellerAwardBps, 7000);
  assert.equal(rule.verdict.evidenceHash, disputeHash);
  assert.equal(rule.band.lowBps, 5500);
  assert.equal(rule.band.highBps, 8500);
  assert.equal(rule.boundedBand.lowBps, 5500);
  assert.equal(rule.boundedBand.highBps, 7500);
  assert.equal(rule.offers.lowBps, 3500);
  assert.equal(rule.offers.highBps, 7500);
  assert.ok(rule.tx, 'the rule response carries no resolve transaction');
  assert.match(rule.tx.hash, HEX64);

  const fee = await escrow.arbitrationFee(jobId);
  const chainBond = await escrow.disputeBond(jobId);
  assert.equal(chainBond, bond);
  const preview = await escrow.settlementPreview(amount, bond, fee, 7000);
  assert.equal(rule.money.amount, amount.toString());
  assert.equal(rule.money.bond, bond.toString());
  assert.equal(rule.money.arbitrationFee, fee.toString());
  assert.equal(rule.money.sellerAmount, preview.seller_amount.toString());
  assert.equal(rule.money.buyerAmount, preview.buyer_amount.toString());
  const split = splitSettlement(amount, bond, fee, 7000);
  assert.equal(rule.money.sellerAmount, split.sellerAmount.toString());
  assert.equal(rule.money.buyerAmount, split.buyerAmount.toString());
  console.log(`  PASS  POST /api/rule/${jobId} ruled 7000 bps, certified digest, resolve tx ${rule.tx.hash.slice(0, 12)}…`);

  // the chain agrees
  const settled = await api('GET', `/api/jobs/${jobId}`);
  assert.equal(settled.status, 200);
  const chainJob = settled.body['job'] as Record<string, unknown>;
  assert.equal(chainJob['state'], 'Settled');
  assert.equal(chainJob['verdictHash'], rule.digest);
  console.log('  PASS  the contract holds the job as Settled with the verdict digest on chain');

  // a second ruling is refused
  const second = await api('POST', `/api/rule/${jobId}`, {});
  assert.equal(second.status, 409);
  assert.equal(second.body['error'], 'refused');
  console.log('  PASS  a second POST /api/rule is refused with 409');

  // withdraw the seller credit
  const withdrawn = await api('POST', `/api/jobs/${jobId}/withdraw`, { who: 'seller' });
  assert.equal(withdrawn.status, 200, `withdraw failed: ${JSON.stringify(withdrawn.body)}`);
  assert.equal(withdrawn.body['paid'], rule.money.sellerAmount);
  const sellerTx = String(withdrawn.body['tx']);
  assert.match(sellerTx, HEX64);
  assert.equal(await escrow.getCredits(cfg.buyer.publicKey()), 0n);
  console.log(`  PASS  POST /api/jobs/:id/withdraw paid the seller ${formatUnits(BigInt(rule.money.sellerAmount), DECIMALS)} USDC`);

  // record the job like the demo does, so the web app shows it
  const caseResponse = await api('GET', `/api/cases/${jobId}`);
  assert.equal(caseResponse.status, 200);
  const evidenceCase = caseResponse.body['case'] as EvidenceCase;
  const { deliverableText: _dropped, ...signals } = rule.signals;
  const steps: Receipt['steps'] = [
    { step: 'create', actor: 'buyer', label: 'create', tx: createdTx, explorer: txUrl(createdTx), ledger: null, at: createdAt },
    { step: 'fund', actor: 'buyer', label: 'fund', tx: fundedTx, explorer: txUrl(fundedTx), ledger: null, at: createdAt },
    { step: 'deliver', actor: 'seller', label: 'deliver', tx: String(delivered.body['tx']), explorer: txUrl(String(delivered.body['tx'])), ledger: null, at: createdAt },
    { step: 'dispute', actor: 'buyer', label: 'dispute', tx: String(disputed.body['tx']), explorer: txUrl(String(disputed.body['tx'])), ledger: null, at: createdAt },
    { step: 'respond', actor: 'seller', label: 'respond', tx: String(responded.body['tx']), explorer: txUrl(String(responded.body['tx'])), ledger: null, at: createdAt },
    { step: 'resolve', actor: 'arbiter', label: 'resolve', tx: rule.tx.hash, explorer: txUrl(rule.tx.hash), ledger: rule.tx.ledger, at: createdAt },
    { step: 'withdraw', actor: 'seller', label: 'withdraw', tx: sellerTx, explorer: txUrl(sellerTx), ledger: null, at: createdAt },
  ];
  const terms = evidenceCase.terms as JobTerms;
  const receipt: Receipt = {
    jobId,
    flow: 'dispute',
    state: String(chainJob['state']),
    title: terms.title,
    amount: formatUnits(amount, DECIMALS),
    amountUnits: amount.toString(),
    termsHash: hashCanonical(terms),
    deliverable: { text: deliverable, hash: hashText(deliverable) },
    disputeHash,
    responseHash,
    steps,
    arbitration: {
      engine: rule.engine,
      model: rule.model,
      verdict: rule.verdict,
      ruling: rule.ruling,
      digest: rule.digest,
      onChainDigest: rule.onChainDigest,
      certified: rule.certified,
      offers: rule.offers,
      band: rule.band,
      boundedBand: rule.boundedBand,
      clamped: rule.clamped,
      flags: rule.flags,
      notes: rule.notes,
      signals,
      money: rule.money,
      tx: rule.tx,
      explorer: txUrl(rule.tx.hash),
    },
    withdrawals: { seller: rule.money.sellerAmount, sellerTx },
  };
  const stored: Receipt = { ...receipt, buyer: cfg.buyer.publicKey(), seller: cfg.seller.publicKey(), arbiter: cfg.arbiter.publicKey(), createdAt, terms, claim, statement, bundle: evidenceCase.bundle, ...(evidenceCase.response ? { response: evidenceCase.response } : {}) };
  writeReceipt(jobId, stored);
  assert.ok(existsSync(path.join(STORE_DIR, 'receipts', `job-${jobId}.json`)));

  // refresh the snapshot the web app reads
  const chain = await escrow.getConfig();
  const balances = {
    buyer: (await escrow.balanceOf(cfg.buyer.publicKey())).toString(),
    seller: (await escrow.balanceOf(cfg.seller.publicKey())).toString(),
    escrow: (await escrow.balanceOf(cfg.contractId)).toString(),
    arbiter: (await escrow.balanceOf(cfg.arbiter.publicKey())).toString(),
    treasury: (await escrow.balanceOf(cfg.treasury.publicKey())).toString(),
  };
  const jobs = [...snapshot.jobs.filter((job) => job.jobId !== jobId), stored].sort((a, b) => a.jobId - b.jobId);
  const updated: Snapshot = {
    ...snapshot,
    generatedAt: new Date().toISOString(),
    version: await escrow.version(),
    config: {
      owner: chain.owner,
      arbiter: chain.arbiter,
      treasury: chain.treasury,
      token: chain.token,
      platformFeeBps: Number(chain.platform_fee_bps),
      arbitrationFeeBps: Number(chain.arbitration_fee_bps),
      arbitrationFeeFloor: String(chain.arbitration_fee_floor),
      protocolCutBps: Number(chain.protocol_cut_bps),
      referralShareBps: Number(chain.referral_share_bps),
      maxJobAmount: String(chain.max_job_amount),
      maxOpenValue: String(chain.max_open_value),
      newJobsPaused: Boolean(chain.new_jobs_paused),
      openValue: String(chain.open_value),
    },
    balances,
    jobs,
    activity: readActivity(),
  };
  writeFileSync(snapshotFile, `${JSON.stringify(updated, jsonReplacer, 2)}\n`);
  assert.equal(updated.jobs.find((job) => job.jobId === jobId)?.arbitration?.certified, true);
  console.log(`  PASS  receipt and snapshot updated (job ${jobId} is now in the web app)`);
  console.log(`        balances: buyer ${formatUnits(BigInt(balances['buyer'] ?? '0'), DECIMALS)} · seller ${formatUnits(BigInt(balances['seller'] ?? '0'), DECIMALS)} · escrow ${formatUnits(BigInt(balances['escrow'] ?? '0'), DECIMALS)} USDC`);
}

void main().catch((error) => {
  console.error(`\n[e2e] failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exit(1);
});
