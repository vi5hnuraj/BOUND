// Browser smoke test for the Bound web app.
//
//   cd web && npm run dev          (or npm run start after npm run build)
//   npm run e2e                    (needs Google Chrome or CHROME_PATH)
//
// Visits every route, checks the recorded snapshot data is on the page, checks
// there are no console or page errors, and drives the three interactive pages
// (the sandbox slider, the quote calculator, the job builder hash preview).

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { chromium } from 'playwright-core';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const STORE = process.env.ENGINE_STORE_DIR ?? path.join(process.cwd(), '..', 'engine', 'store');

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const direct = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  const cacheRoot = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');
  if (existsSync(cacheRoot)) {
    for (const entry of readdirSync(cacheRoot).filter((name) => name.startsWith('chromium-')).sort().reverse()) {
      direct.push(path.join(cacheRoot, entry, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'));
    }
  }
  direct.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  const found = direct.find((candidate) => existsSync(candidate));
  if (!found) throw new Error('no Chrome found; set CHROME_PATH to a Chrome or Chromium binary');
  return found;
}

const snapshot = JSON.parse(readFileSync(path.join(STORE, 'snapshot.json'), 'utf8'));
const jobs = snapshot.jobs.map((job) => job.jobId);
const disputed = snapshot.jobs.filter((job) => job.flow === 'dispute').map((job) => job.jobId);
const buyer = snapshot.roles.buyer.address;

let passed = 0;
const failures = [];

async function check(name, body) {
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

const browser = await chromium.launch({ executablePath: chromePath(), headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => pageErrors.push(error.message));

async function visit(route) {
  consoleErrors.length = 0;
  pageErrors.length = 0;
  const response = await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle' });
  assert.ok(response, `${route}: no response`);
  assert.equal(response.status(), 200, `${route}: HTTP ${response.status()}`);
  assert.equal(pageErrors.length, 0, `${route}: page error ${pageErrors.join(' | ')}`);
  assert.equal(consoleErrors.length, 0, `${route}: console error ${consoleErrors.join(' | ')}`);
  const text = await page.locator('body').innerText();
  assert.ok(text.length > 300, `${route}: the page looks empty`);
  assert.ok(!/application error|unhandled runtime error/i.test(text), `${route}: error screen`);
  return text;
}

console.log(`\nBound web e2e · ${BASE} · snapshot jobs [${jobs.join(', ')}]\n`);

console.log('1. Every route renders with the recorded data and no errors');
const routes = [
  ['/', 'Agents can hire agents.'],
  ['/dashboard', 'Every deal the agents are in.'],
  ['/dashboard/new', 'Write the terms. Pick the checks. Fund it.'],
  ['/explorer', 'Everything that happened, on Stellar Testnet.'],
  ['/cases', 'The dispute corpus: evidence in, ruling out.'],
  ['/demo', 'recorded live'],
  ['/play', 'Try to break the guardrail.'],
  ['/quote', 'What a job pays. What a dispute pays.'],
  ['/console', 'The engine API is the product'],
  ['/agents', snapshot.roles.buyer.name],
  ['/arbiters', snapshot.roles.arbiter.name],
  [`/agents/${buyer}`, snapshot.roles.buyer.name],
  [`/reputation/${buyer}`, snapshot.roles.buyer.name],
];
// Labels are uppercased by CSS, and innerText returns the rendered case.
for (const job of jobs) {
  routes.push([`/dashboard/jobs/${job}`, 'TIMELINE']);
  routes.push([`/explorer/${job}`, 'TIMELINE']);
  routes.push([`/proof/${job}`, 'AGREED TERMS']);
}
for (const job of disputed) routes.push([`/cases/${job}`, 'RULE ANALYSIS']);

for (const [route, expected] of routes) {
  await check(`GET ${route}`, async () => {
    const text = await visit(route);
    assert.ok(text.includes(expected), `expected text "${expected}" not found`);
  });
}

console.log('\n2. Recorded state is consistent across pages');
await check('home counters match the snapshot', async () => {
  await visit('/');
  const text = await page.locator('body').innerText();
  const closed = snapshot.jobs.filter((job) => job.state === 'Settled' || job.state === 'Refunded').length;
  const steps = snapshot.jobs.reduce((sum, job) => sum + job.steps.length, 0);
  assert.ok(text.includes(String(closed)), `closed job count ${closed} not on the page`);
  assert.ok(text.includes(String(steps)), `step count ${steps} not on the page`);
});

await check('a dispute job shows the certified digest and SETTLED ON CHAIN', async () => {
  const jobId = disputed[0];
  const job = snapshot.jobs.find((entry) => entry.jobId === jobId);
  await visit(`/proof/${jobId}`);
  const text = await page.locator('body').innerText();
  assert.ok(text.includes('SETTLED ON CHAIN'));
  assert.ok(text.includes(job.arbitration.digest.slice(0, 10)), 'verdict digest not shown');
  assert.ok(text.includes(`${job.arbitration.verdict.sellerAwardBps} bps`), 'award not shown');
});

await check('activity lists link only to jobs that have a page', async () => {
  for (const route of ['/explorer', '/dashboard']) {
    await visit(route);
    const ids = await page.locator('a[href^="/explorer/"], a[href^="/dashboard/jobs/"]').evaluateAll((links) => links.map((link) => Number(link.getAttribute('href').split('/').pop())));
    const dead = ids.filter((id) => !jobs.includes(id));
    assert.equal(dead.length, 0, `${route} links to jobs with no page: ${[...new Set(dead)].join(', ')}`);
  }
});

console.log('\n3. Interactions');
await check('/play: proposing 9000 bps clamps to the band; 7500 bps stands', async () => {
  await visit('/play');
  await page.getByRole('button', { name: '9000', exact: true }).click();
  await page.getByText('Pulled to').waitFor({ timeout: 5000 });
  const clampedText = await page.locator('[aria-live="polite"]').innerText();
  assert.ok(clampedText.includes('CLAMPED'), `expected CLAMPED, got: ${clampedText}`);
  await page.getByRole('button', { name: '7500 · signed', exact: true }).click();
  await page.getByText('Inside the band').waitFor({ timeout: 5000 });
});

await check('/quote: 10.00 USDC accepted pays the seller 9.75 USDC', async () => {
  await visit('/quote');
  await page.locator('input.input').first().fill('10.00');
  await page.getByText('9.75 USDC').waitFor({ timeout: 5000 });
  const text = await page.locator('body').innerText();
  assert.ok(text.includes('0.50 USDC'), 'arbitration fee floor not shown');
  assert.ok(text.includes('Seller receives'), 'dispute payout not shown');
  // Crossed offers have no payout to show.
  await page.getByLabel("Buyer's offer (bps)").fill('9000');
  await page.getByText('Shown once the two offers no longer cross.').waitFor({ timeout: 5000 });
});

await check('/dashboard/new: terms hash preview updates when the terms change', async () => {
  // On a hosted engine the form starts at the public cap and refuses more.
  await page.route('**/health', (route) =>
    route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { hosted: true, limits: { publicJobMaxUsdc: '0.05' } } }),
  );
  const opened = await visit('/dashboard/new');
  assert.ok(opened.includes('Paid by Bound\'s shared test account. No wallet needed.'), 'the form does not say who pays');
  await page.getByLabel('Title').fill('Small job');
  await page.waitForFunction(() => document.querySelector('input[inputmode="decimal"]')?.value === '0.05', null, { timeout: 5000 });
  await page.getByLabel('Deliverable specification').fill('One line.');
  await page.getByLabel('Amount (USDC)').fill('0.06');
  await page.getByText('This engine takes public jobs up to 0.05 USDC.').waitFor({ timeout: 5000 });
  await page.unroute('**/health');

  await visit('/dashboard/new');
  const hash = page.locator('p.break-all').first();
  await page.getByLabel('Title').fill('Transcribe ten sales calls');
  await page.getByLabel('Deliverable specification').fill('One markdown file per call with speaker turns.');
  await page.getByLabel('Criterion 1 text').fill('All ten transcripts are present');
  await page.waitForFunction(() => /^[0-9a-f]{64}$/.test(document.querySelector('p.break-all')?.textContent ?? ''), null, { timeout: 5000 });
  const first = await hash.innerText();
  await page.getByRole('button', { name: 'Add criterion' }).click();
  await page.getByLabel('Criterion 2 text').fill('Speaker names use the agreed spelling');
  await page.waitForFunction((previous) => {
    const value = document.querySelector('p.break-all')?.textContent ?? '';
    return /^[0-9a-f]{64}$/.test(value) && value !== previous;
  }, first, { timeout: 5000 });
  const second = await hash.innerText();
  assert.notEqual(first, second);
  // Values the terms cannot hold are refused before anything is sent.
  const create = page.getByRole('button', { name: 'Create and fund job' });
  assert.ok(await create.isEnabled(), 'a complete form cannot be sent');
  for (const [label, bad, good] of [['Amount (USDC)', '0.001', '1.00'], ['Weight', '-5', '1']]) {
    await page.getByLabel(label).first().fill(bad);
    assert.ok(await create.isDisabled(), `${label} ${bad} can be sent`);
    await page.getByLabel(label).first().fill(good);
  }
});

await check('/dashboard/new: adding a contains check adds the strings box and changes the hash again', async () => {
  const before = await page.locator('p.break-all').first().innerText();
  await page.locator('select.input').nth(1).selectOption('contains');
  await page.getByLabel('Strings (one per line)').fill('Hello, Alice\nBob');
  await page.waitForFunction((previous) => {
    const value = document.querySelector('p.break-all')?.textContent ?? '';
    return /^[0-9a-f]{64}$/.test(value) && value !== previous;
  }, before, { timeout: 5000 });
  // One string per line: a comma stays inside its string.
  const terms = JSON.parse(await page.locator('details pre').first().textContent());
  assert.deepEqual(terms.acceptanceCriteria[1].check.all, ['Hello, Alice', 'Bob']);
});

await check('/dashboard/new: a created job clears the form for the next one', async () => {
  // The engine answers 201 without spending anything; this checks the UI only.
  await page.route('**/api/jobs', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      status: 201,
      json: {
        jobId: 9,
        termsHash: 'a'.repeat(64),
        amount: '500000',
        state: 'Funded',
        transactions: { create: 'b'.repeat(64), fund: 'c'.repeat(64) },
      },
    }),
  );
  // A distinct amount proves the field went back to its own default, whatever
  // that default is (the cap is read from the engine and may not have answered).
  await page.getByLabel('Amount (USDC)').first().fill('0.02');
  const create = page.getByRole('button', { name: 'Create and fund job' });
  assert.ok(await create.isEnabled(), 'the form cannot be sent after fixing the amount');
  await create.click();
  await page.getByText('Job #9 created').waitFor({ timeout: 5000 });
  // What was sent lives in the card; the fields start the next job blank.
  assert.equal(await page.getByLabel('Title').inputValue(), '', 'title kept its text');
  assert.equal(await page.getByLabel('Deliverable specification').inputValue(), '', 'specification kept its text');
  assert.equal(await page.getByLabel('Criterion 1 text').inputValue(), '', 'criterion kept its text');
  assert.notEqual(await page.getByLabel('Amount (USDC)').first().inputValue(), '0.02', 'amount kept the typed value');
  await page.unroute('**/api/jobs');
});

await check('/console lists the referee route', async () => {
  await visit('/console');
  const text = await page.locator('body').innerText();
  assert.ok(text.includes('/api/rule/:id'));
  assert.ok(text.includes('/api/jobs/:id/deliver'));
});

await browser.close();

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  for (const failure of failures) console.log(`  - ${failure}`);
  process.exitCode = 1;
}
