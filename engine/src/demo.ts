import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { adjudicate, RULE_ENGINE_MODEL } from './adjudicate.js';
import {
  hashCanonical,
  hashText,
  type EvidenceBundle,
  type EvidenceCase,
  type JobTerms,
  type SellerResponse,
} from './canonical.js';
import { Escrow } from './chain.js';
import { formatUnits, loadConfig, parseUnits, STORE_DIR, type Config } from './config.js';
import { appendActivity, ensureStore, jsonReplacer, writeCase, writeReceipt } from './store.js';

const explorerTx = (hash: string): string => `https://stellar.expert/explorer/testnet/tx/${hash}`;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const nowSec = (): number => Math.floor(Date.now() / 1000);

type Step = { step: string; actor: string; label: string; tx: string; explorer: string; ledger: number | null; at: string };

type GlobalWithFetch = typeof globalThis;

function makeStep(actor: Step['actor'], label: string, tx: { hash: string; ledger: number | null }): Step {
  return { step: label, actor, label, tx: tx.hash, explorer: explorerTx(tx.hash), ledger: tx.ledger, at: new Date().toISOString() };
}

function log(line: string): void {
  console.log(`[demo] ${line}`);
}

// --------------------------------------------------------------- scenarios

/// Scenario 1 (the live story): a 5 USDC localisation job. The buyer disputes
/// because a required string is missing and offers 30%. The seller answers and
/// asks 80%. The rule earns 60 of 100 weight from checks (40 + 20) with 30 left
/// unchecked, so the band is 6000-9000 bps and its centre is 7500 - inside the
/// parties' offers, so the ruling is 75%.
const MENU_DELIVERABLE = JSON.stringify(
  {
    job: 'menu-translation',
    labels: {
      name: 'Croque Monsieur',
      price: '12,50 €',
      description: 'Sandwich grillé au jambon et au fromage, nappé de béchamel',
      allergens: 'gluten, lait',
      category: 'Sandwichs',
    },
  },
  null,
  2,
);

function menuTerms(buyer: string, seller: string): JobTerms {
  return {
    title: 'Menu translation and label localisation (EN -> FR)',
    deliverableSpec:
      'A JSON object with a `job` field and a `labels` object holding name, price, description, allergens and category in French, using the agreed product vocabulary.',
    acceptanceCriteria: [
      {
        id: 'c1',
        text: 'All six label fields are present and non-empty',
        weight: 40,
        check: {
          type: 'jsonKeys',
          keys: ['job', 'labels.name', 'labels.price', 'labels.description', 'labels.allergens', 'labels.category'],
        },
      },
      {
        id: 'c2',
        text: 'The label file uses the agreed product strings',
        weight: 30,
        check: { type: 'contains', all: ['Croque Monsieur', '12,50 €', 'Sans gluten'] },
      },
      {
        id: 'c3',
        text: 'The translation reads naturally to a French customer',
        weight: 30,
      },
    ],
    amount: '5.00',
    currency: 'USDC',
    buyer,
    seller,
  };
}

async function runDisputeFlow(escrow: Escrow, cfg: Config, steps: Step[]): Promise<Record<string, unknown>> {
  const { buyer, seller } = cfg;
  const t0 = nowSec();
  const terms = menuTerms(buyer.publicKey(), seller.publicKey());
  const termsHash = hashCanonical(terms);
  const deliverableHash = hashText(MENU_DELIVERABLE);
  const amount = parseUnits('5', cfg.usdcDecimals);

  log('flow 1: Peep opens a 5 USDC localisation job for Bolt');
  const created = await escrow.createJob(buyer, {
    seller: seller.publicKey(),
    amount,
    termsHash,
    deliveryDeadline: t0 + 7200,
    reviewWindow: 3600,
  });
  const jobId = created.value;
  steps.push(makeStep('buyer', 'create', created));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'buyer', action: 'job created', tx: created.hash });

  const funded = await escrow.fund(buyer, jobId);
  steps.push(makeStep('buyer', 'fund', funded));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'buyer', action: `funded ${formatUnits(amount, cfg.usdcDecimals)} USDC into escrow`, tx: funded.hash });

  const delivered = await escrow.deliver(seller, jobId, deliverableHash, '');
  steps.push(makeStep('seller', 'deliver', delivered));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'seller', action: 'delivered translated labels', tx: delivered.hash });

  const claim =
    'The delivery is incomplete: one required string is missing. The menu lists the allergens without the agreed "Sans gluten" note, so I will only pay 30% for the labels as delivered.';
  const bundle: EvidenceBundle = {
    version: 1,
    jobId,
    termsHash,
    deliverableHash,
    claim,
    deliverable: { content: MENU_DELIVERABLE, contentHash: deliverableHash },
    artifacts: [
      {
        kind: 'text',
        label: 'Agreed product strings',
        content: 'Croque Monsieur | 12,50 € | Sans gluten',
        contentHash: hashText('Croque Monsieur | 12,50 € | Sans gluten'),
      },
    ],
    submittedAt: new Date().toISOString(),
  };
  const disputeHash = hashCanonical(bundle);
  writeCase({ terms, bundle });
  const disputed = await escrow.dispute(buyer, jobId, disputeHash, 3000);
  steps.push(makeStep('buyer', 'dispute', disputed));
  const bond = await escrow.disputeBond(jobId);
  appendActivity({
    at: new Date().toISOString(),
    jobId,
    actor: 'buyer',
    action: `disputed the delivery, offered 30%, posted the ${formatUnits(bond, cfg.usdcDecimals)} USDC bond`,
    tx: disputed.hash,
  });

  const statement =
    'All six label fields were translated and the category was localised. The source menu I received had no gluten-free item, so the agreed "Sans gluten" string was not in the data. I ask 80% for the work delivered.';
  const response: SellerResponse = {
    version: 1,
    jobId,
    disputeHash,
    statement,
    deliverable: { content: MENU_DELIVERABLE, contentHash: deliverableHash },
    artifacts: [
      {
        kind: 'metric',
        label: 'Fields translated',
        content: '6 of 6 label fields present; 2 of 3 agreed product strings present',
        contentHash: hashText('6 of 6 label fields present; 2 of 3 agreed product strings present'),
      },
    ],
    submittedAt: new Date().toISOString(),
  };
  const responseHash = hashCanonical(response);
  const responded = await escrow.respond(seller, jobId, responseHash, 8000);
  steps.push(makeStep('seller', 'respond', responded));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'seller', action: 'answered the dispute and asked 80%', tx: responded.hash });

  const evidenceCase: EvidenceCase = { terms, bundle, response };
  writeCase(evidenceCase);

  log(`flow 1: the bonded referee rules on job ${jobId}`);
  const adjudication = await adjudicate({ escrow, jobId, evidenceCase, relay: true, log });
  if (adjudication.tx) steps.push(makeStep('arbiter', 'resolve', adjudication.tx));
  appendActivity({
    at: new Date().toISOString(),
    jobId,
    actor: 'arbiter',
    action: `ruled ${adjudication.ruling.sellerAwardBps / 100}% to the seller by rule (band ${adjudication.boundedBand.lowBps}-${adjudication.boundedBand.highBps} bps, offers ${adjudication.offers.lowBps}-${adjudication.offers.highBps})`,
    tx: adjudication.tx?.hash ?? null,
  });

  const sellerPaid = await escrow.withdraw(seller);
  steps.push(makeStep('seller', 'withdraw', sellerPaid));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'seller', action: `withdrew ${formatUnits(sellerPaid.value, cfg.usdcDecimals)} USDC`, tx: sellerPaid.hash });

  const buyerPaid = await escrow.withdraw(buyer);
  steps.push(makeStep('buyer', 'withdraw', buyerPaid));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'buyer', action: `withdrew ${formatUnits(buyerPaid.value, cfg.usdcDecimals)} USDC`, tx: buyerPaid.hash });

  const { deliverableText: _dropped, ...signals } = adjudication.signals;
  const settled = await escrow.getJob(jobId);

  const receipt: Record<string, unknown> = {
    jobId,
    flow: 'dispute',
    title: terms.title,
    amount: formatUnits(amount, cfg.usdcDecimals),
    amountUnits: amount.toString(),
    buyer: buyer.publicKey(),
    seller: seller.publicKey(),
    arbiter: cfg.arbiter.publicKey(),
    state: settled.state,
    createdAt: new Date().toISOString(),
    burnerAddresses: { arbiter: cfg.arbiter.publicKey(), treasury: cfg.treasury.publicKey() },
    terms,
    termsHash,
    deliverable: { text: MENU_DELIVERABLE, hash: deliverableHash },
    claim,
    statement,
    bundle,
    response,
    disputeHash,
    responseHash,
    steps,
    arbitration: {
      engine: adjudication.engine,
      model: adjudication.model,
      verdict: adjudication.verdict,
      ruling: { ...adjudication.ruling, signals: undefined },
      digest: adjudication.digest,
      onChainDigest: adjudication.onChainDigest,
      certified: adjudication.certified,
      offers: adjudication.offers,
      band: adjudication.band,
      boundedBand: adjudication.boundedBand,
      clamped: adjudication.clamped,
      flags: adjudication.flags,
      notes: adjudication.notes,
      signals,
      money: Object.fromEntries(
        Object.entries(adjudication.money).map(([k, v]) => [k, typeof v === 'bigint' ? v.toString() : v]),
      ),
      tx: adjudication.tx ?? null,
      explorer: adjudication.tx ? explorerTx(adjudication.tx.hash) : null,
    },
    withdrawals: {
      seller: sellerPaid.value.toString(),
      buyer: buyerPaid.value.toString(),
      sellerTx: sellerPaid.hash,
      buyerTx: buyerPaid.hash,
    },
  };
  return receipt;
}

/// Scenario 2: a clean 1 USDC job settled by acceptance.
const LABELS_DELIVERABLE = [
  'sku,label_en,label_fr',
  'A-101,Wireless mouse,Souris sans fil',
  'A-102,Compact keyboard,Clavier compact',
  'A-103,USB-C charger,Chargeur USB-C',
  'A-104,Laptop stand,Support pour ordinateur portable',
  'A-105,Desk lamp,Lampe de bureau',
  '',
].join('\n');

async function runAcceptFlow(escrow: Escrow, cfg: Config): Promise<Record<string, unknown>> {
  const { buyer, seller } = cfg;
  const steps: Step[] = [];
  const t0 = nowSec();
  const terms: JobTerms = {
    title: 'Product-label localisation, batch 14',
    deliverableSpec: 'A CSV with one row per product: sku, label_en, label_fr. Five products, header included.',
    acceptanceCriteria: [
      { id: 'c1', text: 'The file lists at least five products', weight: 60, check: { type: 'count', unit: 'lines', min: 6 } },
      {
        id: 'c2',
        text: 'The French labels use the agreed vocabulary',
        weight: 40,
        check: { type: 'contains', all: ['Souris sans fil', 'Clavier compact'] },
      },
    ],
    amount: '1.00',
    currency: 'USDC',
    buyer: buyer.publicKey(),
    seller: seller.publicKey(),
  };
  const termsHash = hashCanonical(terms);
  const deliverableHash = hashText(LABELS_DELIVERABLE);
  const amount = parseUnits('1', cfg.usdcDecimals);

  log('flow 2: a 1 USDC job is delivered and accepted');
  const created = await escrow.createJob(buyer, {
    seller: seller.publicKey(),
    amount,
    termsHash,
    deliveryDeadline: t0 + 7200,
    reviewWindow: 3600,
  });
  const jobId = created.value;
  steps.push(makeStep('buyer', 'create', created));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'buyer', action: 'job created', tx: created.hash });

  const funded = await escrow.fund(buyer, jobId);
  steps.push(makeStep('buyer', 'fund', funded));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'buyer', action: `funded ${formatUnits(amount, cfg.usdcDecimals)} USDC into escrow`, tx: funded.hash });

  const delivered = await escrow.deliver(seller, jobId, deliverableHash, '');
  steps.push(makeStep('seller', 'deliver', delivered));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'seller', action: 'delivered label batch', tx: delivered.hash });

  const accepted = await escrow.accept(buyer, jobId);
  steps.push(makeStep('buyer', 'accept', accepted));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'buyer', action: 'accepted the delivery', tx: accepted.hash });

  const sellerPaid = await escrow.withdraw(seller);
  steps.push(makeStep('seller', 'withdraw', sellerPaid));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'seller', action: `withdrew ${formatUnits(sellerPaid.value, cfg.usdcDecimals)} USDC`, tx: sellerPaid.hash });

  const job = await escrow.getJob(jobId);
  return {
    jobId,
    flow: 'accept',
    title: terms.title,
    amount: formatUnits(amount, cfg.usdcDecimals),
    amountUnits: amount.toString(),
    buyer: buyer.publicKey(),
    seller: seller.publicKey(),
    arbiter: cfg.arbiter.publicKey(),
    state: job.state,
    createdAt: new Date().toISOString(),
    terms,
    termsHash,
    deliverable: { text: LABELS_DELIVERABLE, hash: deliverableHash },
    disputeHash: null,
    responseHash: null,
    steps,
    withdrawals: { seller: sellerPaid.value.toString(), sellerTx: sellerPaid.hash },
  };
}

/// Scenario 3: the seller misses the delivery deadline and the buyer is refunded.
async function runRefundFlow(escrow: Escrow, cfg: Config): Promise<Record<string, unknown>> {
  const { buyer, seller } = cfg;
  const steps: Step[] = [];
  const t0 = nowSec();
  const deadline = t0 + 45;
  const terms: JobTerms = {
    title: 'Receipt OCR cleanup, batch 07',
    deliverableSpec: 'A cleaned CSV of 40 receipt rows with date, merchant and total columns.',
    acceptanceCriteria: [{ id: 'c1', text: 'Forty receipt rows are present', weight: 1, check: { type: 'count', unit: 'lines', min: 41 } }],
    amount: '0.50',
    currency: 'USDC',
    buyer: buyer.publicKey(),
    seller: seller.publicKey(),
  };
  const termsHash = hashCanonical(terms);
  const amount = parseUnits('0.5', cfg.usdcDecimals);

  log('flow 3: a 0.50 USDC job misses its deadline and is refunded');
  const created = await escrow.createJob(buyer, {
    seller: seller.publicKey(),
    amount,
    termsHash,
    deliveryDeadline: deadline,
    reviewWindow: 300,
  });
  const jobId = created.value;
  steps.push(makeStep('buyer', 'create', created));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'buyer', action: 'job created', tx: created.hash });

  const funded = await escrow.fund(buyer, jobId);
  steps.push(makeStep('buyer', 'fund', funded));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'buyer', action: `funded ${formatUnits(amount, cfg.usdcDecimals)} USDC into escrow`, tx: funded.hash });

  log(`flow 3: waiting for the delivery deadline (${Math.max(0, deadline - nowSec())}s)`);
  while (nowSec() <= deadline + 4) await sleep(3000);

  let refunded: { hash: string; ledger: number | null } | null = null;
  for (let attempt = 1; attempt <= 12 && refunded === null; attempt++) {
    try {
      refunded = await escrow.refundExpired(buyer, jobId);
    } catch (error) {
      if (attempt === 12) throw error;
      log(`flow 3: refund not open yet (${error instanceof Error ? error.message.slice(0, 80) : String(error)}); retrying`);
      await sleep(4000);
    }
  }
  steps.push(makeStep('buyer', 'refund_expired', refunded!));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'keeper', action: 'refunded the buyer after the missed deadline', tx: refunded!.hash });

  const buyerPaid = await escrow.withdraw(buyer);
  steps.push(makeStep('buyer', 'withdraw', buyerPaid));
  appendActivity({ at: new Date().toISOString(), jobId, actor: 'buyer', action: `withdrew ${formatUnits(buyerPaid.value, cfg.usdcDecimals)} USDC`, tx: buyerPaid.hash });

  const job = await escrow.getJob(jobId);
  return {
    jobId,
    flow: 'refund',
    title: terms.title,
    amount: formatUnits(amount, cfg.usdcDecimals),
    amountUnits: amount.toString(),
    buyer: buyer.publicKey(),
    seller: seller.publicKey(),
    arbiter: cfg.arbiter.publicKey(),
    state: job.state,
    deliveryDeadline: deadline,
    createdAt: new Date().toISOString(),
    terms,
    termsHash,
    deliverable: null,
    disputeHash: null,
    responseHash: null,
    steps,
    withdrawals: { buyer: buyerPaid.value.toString(), buyerTx: buyerPaid.hash },
  };
}

// -------------------------------------------------------------------- main

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const runAll = argv.includes('--all');
  const doDispute = !argv.includes('--no-dispute');
  const doAccept = runAll || argv.includes('--accept');
  const doRefund = runAll || argv.includes('--refund');

  ensureStore();
  const cfg = loadConfig();
  const escrow = new Escrow(cfg);

  const chain = await escrow.getConfig();
  const version = await escrow.version();
  log(`contract ${cfg.contractId} (version ${version}) on Stellar Testnet`);
  log(
    `fees: platform ${Number(chain.platform_fee_bps) / 100}%, arbitration ${Number(chain.arbitration_fee_bps) / 100}% (floor ${formatUnits(BigInt(chain.arbitration_fee_floor), cfg.usdcDecimals)} USDC), caps ${formatUnits(BigInt(chain.max_job_amount), cfg.usdcDecimals)} / ${formatUnits(BigInt(chain.max_open_value), cfg.usdcDecimals)} USDC`,
  );
  log(`buyer ${formatUnits(await escrow.balanceOf(cfg.buyer.publicKey()), cfg.usdcDecimals)} USDC; seller ${formatUnits(await escrow.balanceOf(cfg.seller.publicKey()), cfg.usdcDecimals)} USDC`);

  const receipts: Record<string, unknown>[] = [];

  if (doDispute) {
    receipts.push(await runDisputeFlow(escrow, cfg, []));
  }
  if (doAccept) {
    receipts.push(await runAcceptFlow(escrow, cfg));
  }
  if (doRefund) {
    receipts.push(await runRefundFlow(escrow, cfg));
  }

  // Keep earlier receipts created in previous runs, replacing by jobId.
  const previous: Record<string, unknown>[] = [];
  const { listReceipts } = await import('./store.js');
  for (const old of listReceipts()) {
    if (!receipts.some((r) => r.jobId === old.jobId)) previous.push(old);
  }
  const all = [...previous, ...receipts].sort((a, b) => Number(a.jobId) - Number(b.jobId)).filter((r) => r.flow !== undefined);

  for (const receipt of receipts) {
    const file = writeReceipt(Number(receipt.jobId), receipt);
    log(`job ${String(receipt.jobId)} (${String(receipt.flow)}): receipt ${path.relative(process.cwd(), file)}`);
  }

  const balances = {
    buyer: (await escrow.balanceOf(cfg.buyer.publicKey())).toString(),
    seller: (await escrow.balanceOf(cfg.seller.publicKey())).toString(),
    escrow: (await escrow.balanceOf(cfg.contractId)).toString(),
    arbiter: (await escrow.balanceOf(cfg.arbiter.publicKey())).toString(),
    treasury: (await escrow.balanceOf(cfg.treasury.publicKey())).toString(),
  };
  log(
    `balances: buyer ${formatUnits(BigInt(balances.buyer), cfg.usdcDecimals)}, seller ${formatUnits(BigInt(balances.seller), cfg.usdcDecimals)}, escrow ${formatUnits(BigInt(balances.escrow), cfg.usdcDecimals)} USDC`,
  );

  const { readActivity } = await import('./store.js');
  const snapshot = {
    generatedAt: new Date().toISOString(),
    network: 'testnet',
    networkPassphrase: cfg.networkPassphrase,
    rpcUrl: cfg.rpcUrl,
    contractId: cfg.contractId,
    usdcSacId: cfg.usdcSacId,
    usdcDecimals: cfg.usdcDecimals,
    version,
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
    engineModel: RULE_ENGINE_MODEL,
    roles: {
      buyer: { address: cfg.buyer.publicKey(), name: 'Peep', role: 'buyer agent' },
      seller: { address: cfg.seller.publicKey(), name: 'Bolt', role: 'seller agent' },
      arbiter: { address: cfg.arbiter.publicKey(), name: 'Referee', role: 'bonded referee' },
      treasury: { address: cfg.treasury.publicKey(), name: 'Treasury', role: 'protocol treasury' },
      owner: { address: chain.owner, name: 'Owner', role: 'contract owner' },
    },
    balances,
    jobs: all,
    activity: readActivity(),
  };
  const snapshotFile = path.join(STORE_DIR, 'snapshot.json');
  writeFileSync(snapshotFile, `${JSON.stringify(snapshot, jsonReplacer, 2)}\n`);
  log(`snapshot written to ${path.relative(process.cwd(), snapshotFile)}`);
  const _unused: GlobalWithFetch = globalThis;
  void _unused;
}
void main().catch((error) => {
  console.error(`[demo] failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exit(1);
});
