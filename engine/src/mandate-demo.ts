import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { hashCanonical, hashText, type JobTerms } from './canonical.js';
import { Escrow } from './chain.js';
import { formatUnits, loadConfig, parseUnits, STORE_DIR } from './config.js';
import { loadMandateConfig, Mandate, MandateError, type MandateRuntime } from './mandate.js';
import { startServer } from './server.js';
import { appendActivity, ensureStore, jsonReplacer, writeReceipt } from './store.js';
import { encodePaymentHeader, X402_HEADER, X402_PRICE_UNITS, X402_RESOURCE_PATH } from './x402.js';

const explorerTx = (hash: string): string => `https://stellar.expert/explorer/testnet/tx/${hash}`;
const nowSec = (): number => Math.floor(Date.now() / 1000);

type Step = { step: string; actor: string; label: string; tx: string; explorer: string; ledger: number | null; at: string };

function makeStep(actor: Step['actor'], label: string, tx: { hash: string; ledger: number | null }): Step {
  return { step: label, actor, label, tx: tx.hash, explorer: explorerTx(tx.hash), ledger: tx.ledger, at: new Date().toISOString() };
}

function log(line: string): void {
  console.log(`[mandate] ${line}`);
}

const RELEASE_NOTES = [
  '# Release notes — mobile app, batch 03',
  '',
  '## Login timeout',
  'The sign-in screen now waits 30 seconds before it asks for a new code.',
  '',
  '## Offline sync',
  'Drafts saved without a connection upload in order when the app comes back online.',
  '',
  '## Export',
  'The export button now writes one CSV file per workspace.',
  '',
].join('\n');

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForCredit(escrow: Escrow, account: string, atLeast: bigint, tries = 12): Promise<bigint> {
  let credits = 0n;
  for (let i = 0; i < tries; i += 1) {
    credits = await escrow.getCredits(account);
    if (credits >= atLeast) return credits;
    await sleep(4000);
  }
  return credits;
}

async function waitForServer(base: string, tries = 40): Promise<void> {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await sleep(250);
  }
  throw new Error(`the local engine server on ${base} did not start`);
}

/// The live story of the agent key on mandate contract v2 (daily cap + direct
/// payments for HTTP 402 calls):
///   1. The principal (Peep, buyer) gives the agent key Scout a bounded
///      mandate: 0.50 USDC budget, 0.25 USDC per job/payment, 0.30 USDC per
///      day, only the seller Bolt, 75 seconds. The expiry is short so the live
///      run can end the way the contract says it should: by expiry.
///   2. The contract refuses calls outside the policy: over the per-job cap,
///      wrong seller, over the daily cap.
///   3. The agent pays 0.01 USDC through the mandate for an HTTP 402
///      (x402-style) paid endpoint and gets the resource on retry. A replay of
///      the same payment is refused.
///   4. Inside the policy the agent key creates and accepts a 0.25 USDC job,
///      Bolt pulls 0.24375 USDC. A further 0.10 USDC job is refused by the
///      daily cap (0.01 + 0.25 + 0.10 > 0.30).
///   5. The mandate expires. The agent key is refused with MandateExpired, and
///      anyone closes the mandate: the unspent 0.24 USDC goes back.
async function main(): Promise<void> {
  ensureStore();
  const cfg = loadConfig();
  const rt: MandateRuntime = loadMandateConfig();
  const escrow = new Escrow(cfg);
  const mandate = new Mandate(cfg, rt);
  const { agent } = rt;
  const principal = cfg.buyer;
  const sellerAddr = cfg.seller.publicKey();
  const agentAddr = agent.publicKey();

  const chain = await mandate.getConfig();
  if (chain.token !== cfg.usdcSacId || chain.escrow !== cfg.contractId) {
    throw new Error('MANDATE_CONTRACT_ID points at a mandate deployed for a different token or escrow');
  }
  const version = await mandate.version();
  if (!/^2\./.test(version)) throw new Error(`mandate contract ${rt.contractId} reports version ${version}; expected 2.x (daily cap + pay_seller)`);
  log(`mandate contract ${rt.contractId} (version ${version}) on Stellar Testnet`);
  log(`agent key ${agentAddr} (holds no USDC; its only route to funds is the mandate)`);

  // A previous run may have left an active mandate for this agent key; close it
  // first so the demo starts from a clean, empty mandate.
  const existing = await mandate.getMandate(agentAddr);
  if (existing && !existing.revoked) {
    log('previous mandate is still active: revoking it before the new one');
    const old = await mandate.revoke(principal, agentAddr);
    log(`revoked: ${formatUnits(old.value, cfg.usdcDecimals)} USDC unspent returned (tx ${old.hash})`);
  }

  const buyerBefore = await escrow.balanceOf(principal.publicKey());
  const sellerBefore = await escrow.balanceOf(sellerAddr);
  log(`balances before: principal ${formatUnits(buyerBefore, cfg.usdcDecimals)} USDC, agent ${formatUnits(await escrow.balanceOf(agentAddr), cfg.usdcDecimals)} USDC, seller ${formatUnits(sellerBefore, cfg.usdcDecimals)} USDC`);

  // 1. Set the mandate ---------------
  const perJobCap = parseUnits('0.25', cfg.usdcDecimals);
  const perDayCap = parseUnits('0.30', cfg.usdcDecimals);
  const totalBudget = parseUnits('0.50', cfg.usdcDecimals);
  const createdAt = nowSec();
  const expirySeconds = 75;
  const expiresAt = createdAt + expirySeconds;
  log(`set_mandate: budget ${formatUnits(totalBudget, cfg.usdcDecimals)} USDC, cap per job ${formatUnits(perJobCap, cfg.usdcDecimals)} USDC, daily cap ${formatUnits(perDayCap, cfg.usdcDecimals)} USDC, allowed seller ${sellerAddr.slice(0, 6)}…, expires ${new Date(expiresAt * 1000).toISOString()} (${expirySeconds}s)`);
  const set = await mandate.setMandate(principal, {
    agent: agentAddr,
    perJobCap,
    perDayCap,
    totalBudget,
    expiresAt,
    allowedSeller: sellerAddr,
  });
  log(`mandate set (tx ${set.hash}); principal funded ${formatUnits(totalBudget, cfg.usdcDecimals)} USDC into the mandate`);
  const setMandate = await mandate.getMandate(agentAddr);
  if (!setMandate) throw new Error('mandate missing right after set_mandate');
  log(`mandate remaining ${formatUnits(await mandate.remaining(agentAddr), cfg.usdcDecimals)} USDC today ${formatUnits(await mandate.remainingToday(agentAddr), cfg.usdcDecimals)} USDC, active ${await mandate.isActive(agentAddr)}`);

  // 2. Calls the policy refuses ---------------
  type Refusal = { call: string; attempt: string; expected: string; code: number | null; error: string; sent: false };
  const refusals: Refusal[] = [];
  const expectRefusal = async (
    call: string,
    attempt: string,
    expected: string,
    expectedCode: number,
    run: () => Promise<{ ok: boolean; code?: number | null; message?: string }>,
  ): Promise<void> => {
    const r = await run();
    if (r.ok) throw new Error(`policy failure: ${call} (${attempt}) was NOT refused`);
    if (r.code !== expectedCode) throw new Error(`policy failure: ${call} (${attempt}) refused with code ${String(r.code)}, expected ${expectedCode} (${expected}); raw: ${String(r.message).slice(0, 700)}`);
    refusals.push({ call, attempt, expected, code: r.code, error: String(r.message), sent: false });
    log(`refused ${call}: ${attempt} -> ${expected} (#${String(r.code)}); nothing signed, mandate unchanged`);
  };

  const jobsBefore = await escrow.nextJobId();
  const now = nowSec();
  await expectRefusal(
    'create_job',
    '0.26 USDC job (per-job cap is 0.25 USDC)',
    'AbovePerJobCap',
    12,
    () =>
      mandate.simulate(agent, 'create_job', (c) =>
        c.create_job({
          agent: agentAddr,
          seller: sellerAddr,
          amount: parseUnits('0.26', cfg.usdcDecimals),
          terms_hash: Buffer.from(hashCanonical({ probe: 'over-cap' }), 'hex'),
          delivery_deadline: BigInt(now + 3600),
          review_window: 3600n,
        }),
      ),
  );
  await expectRefusal(
    'create_job',
    '0.10 USDC job to a seller that is not on the allowed list',
    'SellerNotAllowed',
    14,
    () =>
      mandate.simulate(agent, 'create_job', (c) =>
        c.create_job({
          agent: agentAddr,
          seller: cfg.treasury.publicKey(),
          amount: parseUnits('0.10', cfg.usdcDecimals),
          terms_hash: Buffer.from(hashCanonical({ probe: 'wrong-seller' }), 'hex'),
          delivery_deadline: BigInt(now + 3600),
          review_window: 3600n,
        }),
      ),
  );
  await expectRefusal(
    'pay_seller',
    '0.26 USDC paid API call (per-job cap is 0.25 USDC)',
    'AbovePerJobCap',
    12,
    () =>
      mandate.simulate(agent, 'pay_seller', (c) =>
        c.pay_seller({
          agent: agentAddr,
          seller: sellerAddr,
          amount: parseUnits('0.26', cfg.usdcDecimals),
          memo: Buffer.from(hashCanonical({ probe: 'pay-over-cap' }), 'hex'),
        }),
      ),
  );
  const afterRefusals = await mandate.getMandate(agentAddr);
  if (!afterRefusals || afterRefusals.spent !== 0n) throw new Error('policy failure: a refused call changed the mandate');
  if ((await escrow.nextJobId()) !== jobsBefore) throw new Error('policy failure: a refused call opened a job in the escrow');

  // 3. An x402-style paid API call ---------------
  // The local engine serves /paid/rule-analysis. First call: HTTP 402 with the
  // price and the approved seller. The agent pays through the mandate, then
  // retries with the transaction hash as proof. A replay must be refused.
  const paidPort = 8798;
  const engineServer = startServer(escrow, cfg, { port: paidPort });
  const base = `http://127.0.0.1:${paidPort}`;
  await waitForServer(base);
  type X402Attempt = { status: number; body: Record<string, unknown> };
  let x402: { resource: string; price: string; payTx: string; payLedger: number | null; challenge: number; paid: number; replay: number; paidTo: string };
  try {
    const resource = `${base}${X402_RESOURCE_PATH}?jobId=1`;
    const first = await fetch(resource);
    const challenge = (await first.json()) as {
      accepts?: { maxAmountRequired?: string; payTo?: string; asset?: string; extra?: { mandateContractId?: string } }[];
      error?: string;
    };
    const requirement = challenge.accepts?.[0];
    if (first.status !== 402 || !requirement) throw new Error(`paid endpoint did not answer 402 with requirements (status ${first.status}): ${JSON.stringify(challenge).slice(0, 400)}`);
    if (requirement.maxAmountRequired !== X402_PRICE_UNITS.toString()) throw new Error(`paid endpoint price is ${String(requirement.maxAmountRequired)}, expected ${X402_PRICE_UNITS.toString()}`);
    if (requirement.payTo !== sellerAddr) throw new Error('paid endpoint payTo is not the allowed seller');
    if (requirement.extra?.mandateContractId !== rt.contractId) throw new Error('paid endpoint names a different mandate contract');
    log(`x402: GET ${X402_RESOURCE_PATH} -> 402 Payment Required (${formatUnits(X402_PRICE_UNITS, cfg.usdcDecimals)} USDC to ${sellerAddr.slice(0, 6)}…, paid by ${rt.contractId.slice(0, 6)}…)`);

    const memo = hashText(`bound:x402:${resource}:${Date.now()}`);
    const payTx = await mandate.paySeller(agent, sellerAddr, X402_PRICE_UNITS, memo);
    log(`x402: agent key paid ${formatUnits(X402_PRICE_UNITS, cfg.usdcDecimals)} USDC through the mandate (pay_seller tx ${payTx.hash})`);
    appendActivity({ at: new Date().toISOString(), jobId: 0, actor: 'agent', action: `paid ${formatUnits(X402_PRICE_UNITS, cfg.usdcDecimals)} USDC through the mandate for a paid API call (x402-style)`, tx: payTx.hash });

    const header = encodePaymentHeader(payTx.hash, rt.contractId);
    const second = await fetch(resource, { headers: { [X402_HEADER]: header } });
    const paidBody = (await second.json()) as { paid?: { tx?: string; amount?: string; to?: string }; arbitration?: { verdict?: { sellerAwardBps?: number } } };
    if (second.status !== 200) throw new Error(`paid endpoint refused the payment proof (status ${second.status}): ${JSON.stringify(paidBody).slice(0, 400)}`);
    if (paidBody.paid?.tx !== payTx.hash) throw new Error('paid endpoint answered 200 without naming the payment transaction');
    if (paidBody.arbitration?.verdict?.sellerAwardBps !== 7500) throw new Error('paid endpoint returned unexpected content');
    log(`x402: retry with X-PAYMENT -> 200 OK (tx ${payTx.hash} verified on chain); returned the 7500 bps certified ruling of job 1`);

    const replay = await fetch(resource, { headers: { [X402_HEADER]: header } });
    if (replay.status !== 402) throw new Error(`paid endpoint accepted a replayed payment (status ${replay.status})`);
    log('x402: the same payment used again -> 402 (replay refused)');
    x402 = {
      resource,
      price: X402_PRICE_UNITS.toString(),
      payTx: payTx.hash,
      payLedger: payTx.ledger,
      challenge: first.status,
      paid: second.status,
      replay: replay.status,
      paidTo: paidBy(paidBody),
    };
  } finally {
    engineServer.close();
  }

  const afterPaid = await mandate.getMandate(agentAddr);
  if (!afterPaid || afterPaid.spent !== X402_PRICE_UNITS) throw new Error(`mandate spent is ${afterPaid?.spent.toString()}, expected the 0.01 USDC paid call only`);
  if (afterPaid.daySpent !== X402_PRICE_UNITS) throw new Error('the paid call did not count against the daily cap');
  log(`mandate after paid call: spent ${formatUnits(afterPaid.spent, cfg.usdcDecimals)} USDC, today ${formatUnits(afterPaid.daySpent, cfg.usdcDecimals)} / ${formatUnits(afterPaid.perDayCap, cfg.usdcDecimals)} USDC`);

  // 4. One job inside the policy, then the daily cap refuses more ---------------
  const steps: Step[] = [];
  const amount = parseUnits('0.25', cfg.usdcDecimals);
  const t0 = nowSec();
  const terms: JobTerms = {
    title: 'Mobile-app release notes, batch 03',
    deliverableSpec: 'A Markdown file with release notes for three fixes: login timeout, offline sync and export.',
    acceptanceCriteria: [
      { id: 'c1', text: 'The notes cover the login timeout fix', weight: 40, check: { type: 'contains', all: ['Login timeout'] } },
      {
        id: 'c2',
        text: 'The notes cover offline sync and export',
        weight: 60,
        check: { type: 'contains', all: ['Offline sync', 'Export'] },
      },
    ],
    amount: '0.25',
    currency: 'USDC',
    buyer: rt.contractId,
    seller: sellerAddr,
  };
  const termsHash = hashCanonical(terms);
  const deliverableHash = hashText(RELEASE_NOTES);

  log(`create_job via mandate: ${formatUnits(amount, cfg.usdcDecimals)} USDC to ${sellerAddr.slice(0, 6)}… (signed by the agent key only)`);
  const created = await mandate.createJob(agent, {
    seller: sellerAddr,
    amount,
    termsHash,
    deliveryDeadline: t0 + 3600,
    reviewWindow: 3600,
  });
  const jobId = created.value;
  steps.push(makeStep('agent', 'create_job (mandate)', created));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'agent', action: 'created and funded the job through the agent mandate', tx: created.hash });
  log(`job ${jobId} created and funded by the mandate contract (tx ${created.hash})`);

  // Daily cap: 0.01 (paid call) + 0.25 (job) = 0.26 USDC today. A 0.10 USDC
  // job fits the 0.50 budget (0.36) but crosses the 0.30 daily cap (0.36).
  await expectRefusal(
    'create_job',
    '0.10 USDC job after 0.26 USDC spent today (daily cap is 0.30 USDC)',
    'AboveDailyCap',
    20,
    () =>
      mandate.simulate(agent, 'create_job', (c) =>
        c.create_job({
          agent: agentAddr,
          seller: sellerAddr,
          amount: parseUnits('0.10', cfg.usdcDecimals),
          terms_hash: Buffer.from(hashCanonical({ probe: 'over-daily-cap' }), 'hex'),
          delivery_deadline: BigInt(nowSec() + 3600),
          review_window: 3600n,
        }),
      ),
  );
  const afterDaily = await mandate.getMandate(agentAddr);
  if (!afterDaily || afterDaily.spent !== X402_PRICE_UNITS + amount) throw new Error('the daily cap refusal changed the mandate');

  const delivered = await escrow.deliver(cfg.seller, jobId, deliverableHash, '');
  steps.push(makeStep('seller', 'deliver', delivered));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'seller', action: 'delivered release notes', tx: delivered.hash });

  const accepted = await mandate.acceptDelivery(agent, jobId);
  steps.push(makeStep('agent', 'accept_delivery (mandate)', accepted));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'agent', action: 'accepted the delivery as the mandate contract', tx: accepted.hash });
  log(`delivery accepted by the agent key (tx ${accepted.hash})`);

  // Refund credits (if any earlier job credited the mandate) are pulled to the
  // principal; in this flow the escrow holds none, so sweep is a no-op read.
  const credits = await waitForCredit(escrow, rt.contractId, 1n, 2);
  let swept: { hash: string; value: bigint } | null = null;
  if (credits > 0n) {
    const s = await mandate.sweep(principal, agentAddr);
    swept = { hash: s.hash, value: s.value };
    log(`swept ${formatUnits(s.value, cfg.usdcDecimals)} USDC of escrow credits to the principal (tx ${s.hash})`);
  }

  const sellerPaid = await escrow.withdraw(cfg.seller);
  steps.push(makeStep('seller', 'withdraw', sellerPaid));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'seller', action: `withdrew ${formatUnits(sellerPaid.value, cfg.usdcDecimals)} USDC`, tx: sellerPaid.hash });
  log(`seller withdrew ${formatUnits(sellerPaid.value, cfg.usdcDecimals)} USDC (tx ${sellerPaid.hash})`);

  const job = await escrow.getJob(jobId);
  if (job.state !== 'Settled') throw new Error(`job ${jobId} is ${job.state}, expected Settled`);

  const afterJob = await mandate.getMandate(agentAddr);
  if (!afterJob) throw new Error('mandate disappeared');
  log(`mandate after job: spent ${formatUnits(afterJob.spent, cfg.usdcDecimals)} USDC, today ${formatUnits(afterJob.daySpent, cfg.usdcDecimals)} USDC, remaining ${formatUnits(await mandate.remaining(agentAddr), cfg.usdcDecimals)} USDC`);

  // 5. Wait for expiry: the agent key dies and the rest of the budget goes home ---------------
  let waitSeconds = expiresAt - nowSec() + 2;
  if (waitSeconds > 0) log(`waiting ${waitSeconds}s for the mandate to expire at ${new Date(expiresAt * 1000).toISOString()} (no revoke: the live run ends by expiry)`);
  while (nowSec() <= expiresAt) {
    await sleep(Math.min(3000, Math.max(500, (expiresAt - nowSec() + 1) * 1000)));
  }
  await sleep(2500);
  if (await mandate.isActive(agentAddr)) throw new Error('mandate still reports active after its expiry');
  log(`mandate expired at ${new Date(expiresAt * 1000).toISOString()} (now ${new Date(nowSec() * 1000).toISOString()})`);

  await expectRefusal(
    'create_job',
    '0.10 USDC job by the agent key after the mandate expired',
    'MandateExpired',
    10,
    () =>
      mandate.simulate(agent, 'create_job', (c) =>
        c.create_job({
          agent: agentAddr,
          seller: sellerAddr,
          amount: parseUnits('0.10', cfg.usdcDecimals),
          terms_hash: Buffer.from(hashCanonical({ probe: 'after-expiry' }), 'hex'),
          delivery_deadline: BigInt(nowSec() + 3600),
          review_window: 3600n,
        }),
      ),
  );
  await expectRefusal(
    'pay_seller',
    '0.01 USDC paid API call by the agent key after the mandate expired',
    'MandateExpired',
    10,
    () =>
      mandate.simulate(agent, 'pay_seller', (c) =>
        c.pay_seller({
          agent: agentAddr,
          seller: sellerAddr,
          amount: X402_PRICE_UNITS,
          memo: Buffer.from(hashCanonical({ probe: 'pay-after-expiry' }), 'hex'),
        }),
      ),
  );

  // Anyone may close an expired mandate; the engine uses the principal key.
  const closed = await mandate.closeExpired(principal, agentAddr);
  log(`expired mandate closed: ${formatUnits(closed.value, cfg.usdcDecimals)} USDC unspent returned to the principal (tx ${closed.hash})`);
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'principal', action: `closed the expired mandate; ${formatUnits(closed.value, cfg.usdcDecimals)} USDC unspent returned`, tx: closed.hash });

  const finalMandate = await mandate.getMandate(agentAddr);
  if (!finalMandate || !finalMandate.revoked) throw new Error('mandate is not marked closed after close_expired');
  if (await mandate.isActive(agentAddr)) throw new Error('mandate still reports active after close_expired');
  const mandateBalance = await escrow.balanceOf(rt.contractId);
  if (mandateBalance !== 0n) throw new Error(`mandate contract still holds ${mandateBalance.toString()} units after close_expired`);

  const buyerAfter = await escrow.balanceOf(principal.publicKey());
  const sellerAfter = await escrow.balanceOf(sellerAddr);
  const agentAfter = await escrow.balanceOf(agentAddr);
  const sweptValue = swept?.value ?? 0n;
  const expectedNet = X402_PRICE_UNITS + amount;
  if (buyerBefore - buyerAfter !== expectedNet - sweptValue) {
    throw new Error(`principal balance moved by ${(buyerBefore - buyerAfter).toString()} units, expected the paid call plus the job ${expectedNet.toString()} minus swept credits ${sweptValue.toString()}`);
  }
  if (agentAfter !== 0n) throw new Error(`agent key holds ${agentAfter.toString()} USDC units, expected 0`);
  log(`balances after: principal ${formatUnits(buyerAfter, cfg.usdcDecimals)} USDC (spent exactly ${formatUnits(expectedNet, cfg.usdcDecimals)}: ${formatUnits(X402_PRICE_UNITS, cfg.usdcDecimals)} paid call + ${formatUnits(amount, cfg.usdcDecimals)} job), agent ${formatUnits(agentAfter, cfg.usdcDecimals)} USDC, seller ${formatUnits(sellerAfter, cfg.usdcDecimals)} USDC, mandate ${formatUnits(mandateBalance, cfg.usdcDecimals)} USDC`);

  // 6. Receipt, snapshot and activity ---------------
  const mandateTx = {
    principal: principal.publicKey(),
    agent: agentAddr,
    perJobCap: perJobCap.toString(),
    perDayCap: perDayCap.toString(),
    totalBudget: totalBudget.toString(),
    spent: finalMandate.spent.toString(),
    daySpent: finalMandate.daySpent.toString(),
    unspentReturned: closed.value.toString(),
    expiresAt: finalMandate.expiresAt,
    setTx: set.hash,
    payTx: x402.payTx,
    createTx: created.hash,
    acceptTx: accepted.hash,
    closeExpiredTx: closed.hash,
    revoked: finalMandate.revoked,
    refusals: refusals.map((r) => `${r.call}: ${r.attempt} -> ${r.expected} (#${String(r.code)})`),
    x402,
  };
  const receipt = {
    jobId,
    flow: 'accept',
    title: terms.title,
    amount: formatUnits(amount, cfg.usdcDecimals),
    amountUnits: amount.toString(),
    buyer: rt.contractId,
    seller: sellerAddr,
    arbiter: cfg.arbiter.publicKey(),
    state: job.state,
    createdAt: new Date().toISOString(),
    terms,
    termsHash,
    deliverable: { text: RELEASE_NOTES, hash: deliverableHash },
    disputeHash: null,
    responseHash: null,
    steps,
    withdrawals: { seller: sellerPaid.value.toString(), sellerTx: sellerPaid.hash },
    mandate: mandateTx,
  };
  const file = writeReceipt(jobId, receipt);
  log(`job ${jobId} (accept, via mandate): receipt ${path.relative(process.cwd(), file)}`);

  const snapshotFile = path.join(STORE_DIR, 'snapshot.json');
  const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8')) as {
    roles: Record<string, { address: string; name: string; role: string }>;
    balances: Record<string, string>;
    jobs: Record<string, unknown>[];
    activity: unknown[];
    generatedAt: string;
    mandate?: Record<string, unknown>;
  };
  snapshot.jobs = [...snapshot.jobs.filter((j) => Number(j.jobId) !== jobId), receipt].sort((a, b) => Number(a.jobId) - Number(b.jobId)).filter((r) => r.flow !== undefined);
  snapshot.roles = {
    ...snapshot.roles,
    agent: { address: agentAddr, name: 'Scout', role: 'delegated agent key' },
    mandate: { address: rt.contractId, name: 'Mandate', role: 'agent mandate contract' },
  };
  snapshot.balances = {
    ...snapshot.balances,
    buyer: buyerAfter.toString(),
    seller: sellerAfter.toString(),
    escrow: (await escrow.balanceOf(cfg.contractId)).toString(),
    arbiter: (await escrow.balanceOf(cfg.arbiter.publicKey())).toString(),
    treasury: (await escrow.balanceOf(cfg.treasury.publicKey())).toString(),
    agent: agentAfter.toString(),
    mandate: mandateBalance.toString(),
  };
  const mandateInfo = {
    contractId: rt.contractId,
    version,
    principal: principal.publicKey(),
    agent: agentAddr,
    allowedSeller: finalMandate.allowedSeller,
    perJobCap: finalMandate.perJobCap.toString(),
    perDayCap: finalMandate.perDayCap.toString(),
    totalBudget: finalMandate.totalBudget.toString(),
    spent: finalMandate.spent.toString(),
    daySpent: finalMandate.daySpent.toString(),
    dayStartedAt: finalMandate.dayStartedAt,
    unspentReturned: closed.value.toString(),
    remaining: (finalMandate.totalBudget - finalMandate.spent).toString(),
    remainingToday: (await mandate.remainingToday(agentAddr)).toString(),
    createdAt: finalMandate.createdAt,
    expiresAt: finalMandate.expiresAt,
    revoked: finalMandate.revoked,
    active: await mandate.isActive(agentAddr),
    closedAtExpiry: true,
    token: chain.token,
    escrow: chain.escrow,
    jobId,
    refusals,
    payments: [
      {
        resource: x402.resource,
        description: 'HTTP 402 (x402-style) paid endpoint',
        price: x402.price,
        to: x402.paidTo,
        tx: x402.payTx,
        status: x402.paid,
        replayStatus: x402.replay,
      },
    ],
    x402,
    txs: { set: set.hash, pay: x402.payTx, revoke: null, closeExpired: closed.hash, create: created.hash, accept: accepted.hash, sweep: swept ? swept.hash : null },
    recordedAt: new Date().toISOString(),
  };
  snapshot.mandate = mandateInfo;
  snapshot.generatedAt = new Date().toISOString();
  writeFileSync(snapshotFile, `${JSON.stringify(snapshot, jsonReplacer, 2)}\n`);
  log(`snapshot written to ${path.relative(process.cwd(), snapshotFile)}`);
  log(`RESULT ${JSON.stringify({ jobId, mandate: mandateInfo })}`);
}

function paidBy(body: { paid?: { to?: string } }): string {
  return body.paid?.to ?? '';
}

void main().catch((error) => {
  if (error instanceof MandateError) {
    console.error(`[mandate] failed: ${error.message}`);
  } else {
    console.error(`[mandate] failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  }
  process.exit(1);
});
