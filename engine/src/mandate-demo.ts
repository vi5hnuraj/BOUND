import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { hashCanonical, hashText, type JobTerms } from './canonical.js';
import { Escrow } from './chain.js';
import { formatUnits, loadConfig, parseUnits, STORE_DIR, type Config } from './config.js';
import { loadMandateConfig, Mandate, MandateError, type MandateRuntime, type MandateView } from './mandate.js';
import { appendActivity, ensureStore, jsonReplacer, writeReceipt } from './store.js';

const explorerTx = (hash: string): string => `https://stellar.expert/explorer/testnet/tx/${hash}`;
const nowSec = (): number => Math.floor(Date.now() / 1000);

type Step = { step: string; actor: string; label: string; tx: string; explorer: string; ledger: number | null; at: string };

type GlobalWithFetch = typeof globalThis;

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

/// The live story of the agent key:
///   1. The principal (Peep, buyer) gives a new agent key a bounded mandate:
///      0.50 USDC budget, 0.30 USDC per job, only the seller Bolt, 7 days.
///   2. The mandate contract refuses two calls the policy forbids: a job above
///      the per-job cap and a job to a seller that is not allowed.
///   3. The agent key creates a 0.25 USDC job through the mandate, Bolt delivers,
///      the agent key accepts, Bolt withdraws.
///   4. The principal revokes the mandate: the unspent 0.25 USDC comes back and
///      the agent key is refused.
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
  const perJobCap = parseUnits('0.30', cfg.usdcDecimals);
  const totalBudget = parseUnits('0.50', cfg.usdcDecimals);
  const createdAt = nowSec();
  const expiresAt = createdAt + 7 * 24 * 3600;
  log(`set_mandate: budget ${formatUnits(totalBudget, cfg.usdcDecimals)} USDC, cap per job ${formatUnits(perJobCap, cfg.usdcDecimals)} USDC, allowed seller ${sellerAddr.slice(0, 6)}…, expires ${new Date(expiresAt * 1000).toISOString()}`);
  const set = await mandate.setMandate(principal, {
    agent: agentAddr,
    perJobCap,
    totalBudget,
    expiresAt,
    allowedSeller: sellerAddr,
  });
  log(`mandate set (tx ${set.hash}); principal funded ${formatUnits(totalBudget, cfg.usdcDecimals)} USDC into the mandate`);
  const setMandate = await mandate.getMandate(agentAddr);
  if (!setMandate) throw new Error('mandate missing right after set_mandate');
  log(`mandate remaining ${formatUnits(await mandate.remaining(agentAddr), cfg.usdcDecimals)} USDC, active ${await mandate.isActive(agentAddr)}`);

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
    '0.31 USDC job (per-job cap is 0.30 USDC)',
    'AbovePerJobCap',
    12,
    () =>
      mandate.simulate(agent, 'create_job', (c) =>
        c.create_job({
          agent: agentAddr,
          seller: sellerAddr,
          amount: parseUnits('0.31', cfg.usdcDecimals),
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
  const afterRefusals = await mandate.getMandate(agentAddr);
  if (!afterRefusals || afterRefusals.spent !== 0n) throw new Error('policy failure: a refused call changed the mandate');
  if ((await escrow.nextJobId()) !== jobsBefore) throw new Error('policy failure: a refused call opened a job in the escrow');

  // 3. One job inside the policy ---------------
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
  log(`mandate after job: spent ${formatUnits(afterJob.spent, cfg.usdcDecimals)} USDC, remaining ${formatUnits(await mandate.remaining(agentAddr), cfg.usdcDecimals)} USDC`);

  // 4. Revoke: the agent key dies and the rest of the budget goes home -------
  const revoked = await mandate.revoke(principal, agentAddr);
  log(`mandate revoked: ${formatUnits(revoked.value, cfg.usdcDecimals)} USDC unspent returned to the principal (tx ${revoked.hash})`);
  await expectRefusal(
    'create_job',
    '0.10 USDC job by the agent key after the principal revoked the mandate',
    'MandateRevoked',
    9,
    () =>
      mandate.simulate(agent, 'create_job', (c) =>
        c.create_job({
          agent: agentAddr,
          seller: sellerAddr,
          amount: parseUnits('0.10', cfg.usdcDecimals),
          terms_hash: Buffer.from(hashCanonical({ probe: 'after-revoke' }), 'hex'),
          delivery_deadline: BigInt(nowSec() + 3600),
          review_window: 3600n,
        }),
      ),
  );

  const finalMandate = await mandate.getMandate(agentAddr);
  if (!finalMandate || !finalMandate.revoked) throw new Error('mandate is not marked revoked after revoke');
  if (await mandate.isActive(agentAddr)) throw new Error('mandate still reports active after revoke');
  const mandateBalance = await escrow.balanceOf(rt.contractId);
  if (mandateBalance !== 0n) throw new Error(`mandate contract still holds ${mandateBalance.toString()} units after revoke`);

  const buyerAfter = await escrow.balanceOf(principal.publicKey());
  const sellerAfter = await escrow.balanceOf(sellerAddr);
  const agentAfter = await escrow.balanceOf(agentAddr);
  const sweptValue = swept?.value ?? 0n;
  if (buyerBefore - buyerAfter !== amount - sweptValue) {
    throw new Error(`principal balance moved by ${(buyerBefore - buyerAfter).toString()} units, expected exactly the job amount ${amount.toString()} minus swept credits ${sweptValue.toString()}`);
  }
  if (agentAfter !== 0n) throw new Error(`agent key holds ${agentAfter.toString()} USDC units, expected 0`);
  log(`balances after: principal ${formatUnits(buyerAfter, cfg.usdcDecimals)} USDC (spent exactly ${formatUnits(amount, cfg.usdcDecimals)}), agent ${formatUnits(agentAfter, cfg.usdcDecimals)} USDC, seller ${formatUnits(sellerAfter, cfg.usdcDecimals)} USDC, mandate ${formatUnits(mandateBalance, cfg.usdcDecimals)} USDC`);

  // 5. Receipt, snapshot and activity ---------------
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
    mandate: {
      contractId: rt.contractId,
      principal: principal.publicKey(),
      agent: agentAddr,
      perJobCap: perJobCap.toString(),
      totalBudget: totalBudget.toString(),
      spent: finalMandate.spent.toString(),
      unspentReturned: revoked.value.toString(),
      expiresAt: finalMandate.expiresAt,
      setTx: set.hash,
      createTx: created.hash,
      acceptTx: accepted.hash,
      revokeTx: revoked.hash,
      refusals: refusals.map((r) => `${r.call}: ${r.attempt} -> ${r.expected} (#${String(r.code)})`),
    },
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
    totalBudget: finalMandate.totalBudget.toString(),
    spent: finalMandate.spent.toString(),
    unspentReturned: revoked.value.toString(),
    remaining: (finalMandate.totalBudget - finalMandate.spent).toString(),
    createdAt: finalMandate.createdAt,
    expiresAt: finalMandate.expiresAt,
    revoked: finalMandate.revoked,
    active: await mandate.isActive(agentAddr),
    token: chain.token,
    escrow: chain.escrow,
    jobId,
    refusals,
    txs: { set: set.hash, revoke: revoked.hash, create: created.hash, accept: accepted.hash, sweep: swept ? swept.hash : null },
    recordedAt: new Date().toISOString(),
  };
  snapshot.mandate = mandateInfo;
  snapshot.generatedAt = new Date().toISOString();
  writeFileSync(snapshotFile, `${JSON.stringify(snapshot, jsonReplacer, 2)}\n`);
  log(`snapshot written to ${path.relative(process.cwd(), snapshotFile)}`);
  log(`RESULT ${JSON.stringify({ jobId, mandate: mandateInfo })}`);
  const _unused: GlobalWithFetch = globalThis;
  void _unused;
}

void main().catch((error) => {
  if (error instanceof MandateError) {
    console.error(`[mandate] failed: ${error.message}`);
  } else {
    console.error(`[mandate] failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  }
  process.exit(1);
});
