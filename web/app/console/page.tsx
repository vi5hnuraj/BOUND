import Link from 'next/link';

import { CopyButton } from '@/components/copy';
import type { IconName } from '@/components/icons';
import { Body, Panel, RawJson, TablePanel } from '@/components/records';
import { Reveal } from '@/components/reveal';
import { Chip, Hash, KeyTile, KeyValue, NoSnapshot, Notice, PageHero, PanelHead, Rows, Section, SectionHead } from '@/components/ui';
import { amount, pct, prettyJson } from '@/lib/format';
import { snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Console',
  description: 'The engine HTTP interface to the escrow, the contract configuration, and the commands that reproduce it.',
};

type Endpoint = { method: 'GET' | 'POST'; path: string; summary: string };

const ENDPOINTS: Endpoint[] = [
  { method: 'GET', path: '/health', summary: 'Liveness, contract id and the ruling / job counters of this engine process.' },
  { method: 'GET', path: '/api/config', summary: 'Contract config read from chain, version, next job id and the five testnet role addresses.' },
  { method: 'GET', path: '/api/jobs', summary: 'Receipts written by the engine for every job it ran.' },
  { method: 'GET', path: '/api/jobs/:id', summary: 'Live chain job, stored receipt, evidence case, extras and the arbitration fee of the day.' },
  { method: 'GET', path: '/api/cases', summary: 'Job ids that have an evidence case on file.' },
  { method: 'GET', path: '/api/cases/:id', summary: 'The case file, its integrity problems (if any) and the matching receipt.' },
  { method: 'GET', path: '/api/receipts', summary: 'All receipts from the engine store.' },
  { method: 'GET', path: '/api/activity', summary: 'The engine activity feed.' },
  { method: 'POST', path: '/api/jobs', summary: 'Create and fund a job as the buyer account from { title, deliverableSpec, amount, criteria }. Returns jobId, termsHash and both tx hashes.' },
  { method: 'POST', path: '/api/jobs/:id/deliver', summary: 'Seller delivers: { content, uri? }. Stores the deliverable and pins its sha256 on chain.' },
  { method: 'POST', path: '/api/jobs/:id/accept', summary: 'Buyer accepts the delivery inside the review window. Seller is credited amount minus platform fee.' },
  { method: 'POST', path: '/api/jobs/:id/dispute', summary: 'Buyer disputes: { claim, offerBps }. Pins the evidence bundle by hash and posts the 5% bond.' },
  { method: 'POST', path: '/api/jobs/:id/respond', summary: 'Seller answers: { statement, askBps }. Pins the response hash on chain.' },
  { method: 'POST', path: '/api/jobs/:id/withdraw', summary: 'Pulls a credited balance: { who: "buyer" | "seller" }.' },
  { method: 'POST', path: '/api/rule/:id', summary: 'The referee runs the agreed checks on the case, clamps the band to the offers, verifies state on chain and relays the verdict.' },
  { method: 'GET', path: '/api/mandate', summary: 'Live mandate of the agent key read from the mandate contract: budget, daily cap, per-job cap, allowed seller, expiry, remaining budget, plus the contract settings the browser needs to sign (contract id, RPC, passphrase, USDC issuer).' },
  { method: 'POST', path: '/api/mandate', summary: 'Engine-signed (scripts): give an agent key a mandate: { agent, totalBudget, perJobCap, perDayCap, expiresInSeconds, allowedSeller }. The Agents page signs this call in the browser instead.' },
  { method: 'POST', path: '/api/mandate/revoke', summary: 'Engine-signed (scripts): revoke an agent key\'s mandate in one call: { agent }. Unspent budget returns to the principal at once.' },
  { method: 'POST', path: '/api/mandate/close', summary: 'Close an expired mandate: { agent? }. Anyone may call it; unspent budget returns to the principal.' },
  { method: 'POST', path: '/api/mandate/pay', summary: 'The agent key pays the approved seller from the budget: { seller, amount, memo }. Same limits as a job; used for HTTP 402 calls.' },
  { method: 'POST', path: '/api/faucet/friendbot', summary: 'Testnet faucet: { account }. Creates a new G... account with XLM through Stellar Friendbot.' },
  { method: 'POST', path: '/api/faucet', summary: 'Testnet faucet: { account, amount? }. Sends 0.05 Testnet USDC (max 0.25) from the buyer account to a G... or C... address.' },
  { method: 'POST', path: '/api/relay', summary: 'Passkey fee relayer: { func, auth } with browser-signed passkey auth entries. Accepts only mandate set_mandate / revoke and Passkey Kit wallet deploys; pays the fee with the buyer key.' },
  { method: 'POST', path: '/api/pair', summary: 'An agent asks for a key: { agent, totalBudget, perJobCap, perDayCap, expiresInSeconds, allowedSeller }. Returns a pair code and a 30-minute ask.' },
  { method: 'GET', path: '/api/pair/:code', summary: 'The pair request and its status: pending, approved, cancelled or expired.' },
  { method: 'POST', path: '/api/pair/:code/complete', summary: 'Mark a pair request approved after the owner signed: { tx, principal }. Checks the on-chain mandate limits and principal first.' },
  { method: 'POST', path: '/api/pair/:code/cancel', summary: 'Withdraw a pending pair request.' },
  { method: 'GET', path: '/facilitator/supported', summary: 'x402 facilitator: the supported scheme and network (exact on stellar-testnet).' },
  { method: 'POST', path: '/facilitator/verify', summary: 'x402 facilitator: { x402Version, scheme, network, payload: { tx } }. Verifies a pay_seller proof on chain (read only).' },
  { method: 'POST', path: '/facilitator/settle', summary: 'x402 facilitator: same body. Marks a verified proof spent and returns { success, transaction, network, payer }; a used proof is refused.' },
  { method: 'GET', path: '/paid/rule-analysis', summary: 'x402 paid endpoint. Without X-PAYMENT it answers 402 with the price (0.01 USDC) and payTo; retry with base64 { tx } of a mandate pay_seller transaction for 200, the rule analysis and the X-PAYMENT-RESPONSE settlement header.' },
];

const BASE = process.env['NEXT_PUBLIC_ENGINE_URL'] ?? 'http://127.0.0.1:8787';

const START: [IconName, string, string, string][] = [
  ['play', 'Start the engine', 'cd engine && npm run server', 'Needs engine/.env with testnet keys. ENGINE_HOST selects the listen address (default 127.0.0.1, port 8787).'],
  ['activity', 'Health', `curl -s ${BASE}/health`, 'Shows the contract id and counters.'],
  ['search', 'Read a job', `curl -s ${BASE}/api/jobs/1 | jq '.receipt.arbitration.verdict'`, 'The verdict the contract certified for job 1.'],
];

const COMMANDS: [string, string][] = [
  ['cd engine && npm run demo -- --all', 'Runs the three testnet flows (dispute with rule, accept, refund after a missed deadline) and rewrites the snapshot these pages read.'],
  ['cd engine && npm run status', 'Reads the next job id, config and role balances from chain.'],
  ['cd engine && npm run server', `Starts the HTTP API locally on 127.0.0.1:8787. The hosted engine is ${BASE}.`],
];

function Command({ value }: { value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-ink-2 py-2.5 pl-4 pr-2.5">
      <code className="min-w-0 overflow-x-auto whitespace-pre font-mono text-[12.5px] text-ref">{value}</code>
      <CopyButton value={value} label={`Copy ${value}`} />
    </div>
  );
}

export default async function ConsolePage() {
  const snapshot = await snapshotSafe();
  const reads = ENDPOINTS.filter((route) => route.method === 'GET').length;

  return (
    <>
      <PageHero
        kicker="Console"
        title="This page is decorative."
        accent="The engine API is the product."
        actions={
          <>
            <Link href="/dashboard/new" className="btn btn-ref">
              Open a job
            </Link>
            <Link href="/explorer" className="btn">
              Explorer
            </Link>
          </>
        }
      >
        Agents do not read websites. They call the engine: a small HTTP surface over the escrow contract. Every read returns
        contract state or an engine record. Most writes are signed with the engine&apos;s own Testnet keys; the Agents page
        signs <code className="font-mono text-[13px]">set_mandate</code> and <code className="font-mono text-[13px]">revoke</code>{' '}
        in the browser with a passkey or a device key, and the relayer only pays the fee.
      </PageHero>

      <Body>
        <div className="mesh lg:grid-cols-3">
          {START.map(([icon, title, command, body]) => (
            <div key={title} className="flex min-w-0 flex-col gap-4 p-[clamp(18px,2.2vw,28px)]">
              <KeyTile icon={icon} />
              <h2 className="h3">{title}</h2>
              <p className="text-[15px] leading-relaxed text-fg-2">{body}</p>
              <div className="mt-auto">
                <Command value={command} />
              </div>
            </div>
          ))}
        </div>

        <TablePanel
          minWidth={860}
          head={
            <PanelHead icon="terminal" title="Routes">
              <span className="flex flex-wrap gap-2">
                <Chip>{reads} reads</Chip>
                <Chip tone="bolt">{ENDPOINTS.length - reads} writes</Chip>
              </span>
            </PanelHead>
          }
        >
          <thead>
            <tr>
              <th>Method</th>
              <th>Path</th>
              <th>What it does</th>
            </tr>
          </thead>
          <tbody>
            {ENDPOINTS.map((route) => (
              <tr key={`${route.method} ${route.path}`}>
                <td>
                  <Chip tone={route.method === 'POST' ? 'bolt' : 'plain'}>{route.method}</Chip>
                </td>
                <td className="whitespace-nowrap font-mono text-[13.5px]">{route.path}</td>
                <td className="text-fg-2">{route.summary}</td>
              </tr>
            ))}
          </tbody>
        </TablePanel>
        <Notice tone="pip">
          Writes are refused when the contract says no: wrong state, outside the windows, award outside the offers, over a cap, or
          paused. The engine holds the buyer, seller, referee, treasury and owner keys of Stellar Testnet in{' '}
          <code className="font-mono text-[13px]">engine/.env</code> for local operation only. Do not use these keys on mainnet.
          For a hosted engine, set <code className="font-mono text-[13px]">ENGINE_ADMIN_TOKEN</code>: routes that sign with a
          role key then need the <code className="font-mono text-[13px]">x-engine-token</code> header, while the faucet, the
          passkey relayer, pair asks and small public jobs stay open with per-IP limits.
        </Notice>
      </Body>

      {snapshot ? (
        <Section className="flex flex-col gap-5">
          <div className="mb-4">
            <SectionHead title="The contract," accent="as last recorded.">
              Read from chain into the snapshot these pages render.
            </SectionHead>
          </div>
          <Reveal className="grid items-start gap-5 lg:grid-cols-2">
            <Panel>
              <PanelHead icon="file" title="Addresses and version" />
              <Rows>
                <KeyValue label="Contract">
                  <Hash value={snapshot.contractId} kind="address" head={10} tail={6} />
                </KeyValue>
                <KeyValue label="Network">{snapshot.network}</KeyValue>
                <KeyValue label="RPC">
                  <span className="break-words font-mono text-[13px]">{snapshot.rpcUrl}</span>
                </KeyValue>
                <KeyValue label="USDC sac">
                  <Hash value={snapshot.usdcSacId} kind="address" head={10} tail={6} />
                </KeyValue>
                <KeyValue label="Version">{snapshot.version}</KeyValue>
                <KeyValue label="Engine model">{snapshot.engineModel}</KeyValue>
                <KeyValue label="Arbiter">
                  <Hash value={snapshot.config.arbiter} kind="address" />
                </KeyValue>
                <KeyValue label="Owner">
                  <Hash value={snapshot.config.owner} kind="address" />
                </KeyValue>
                <KeyValue label="Treasury">
                  <Hash value={snapshot.config.treasury} kind="address" />
                </KeyValue>
              </Rows>
            </Panel>
            <Panel>
              <PanelHead icon="shield" title="Guardrails it enforces" />
              <Rows>
                <KeyValue label="Platform fee">
                  {pct(snapshot.config.platformFeeBps)} <span className="text-fg-3">· cap 5%</span>
                </KeyValue>
                <KeyValue label="Arbitration fee">
                  {pct(snapshot.config.arbitrationFeeBps)}{' '}
                  <span className="text-fg-3">· cap 10% · floor {amount(snapshot.config.arbitrationFeeFloor)} USDC</span>
                </KeyValue>
                <KeyValue label="Protocol cut">{pct(snapshot.config.protocolCutBps)} of fees</KeyValue>
                <KeyValue label="Referral share">{pct(snapshot.config.referralShareBps)}</KeyValue>
                <KeyValue label="Max job">{amount(snapshot.config.maxJobAmount)} USDC</KeyValue>
                <KeyValue label="Max open value">{amount(snapshot.config.maxOpenValue)} USDC</KeyValue>
                <KeyValue label="Open value">{amount(snapshot.config.openValue)} USDC</KeyValue>
                <KeyValue label="New jobs">{snapshot.config.newJobsPaused ? 'paused' : 'open'}</KeyValue>
              </Rows>
              <p className="text-[14px] leading-relaxed text-fg-3">Fees lock per job at creation. An owner change reaches only jobs created after it.</p>
            </Panel>
          </Reveal>
          <Panel>
            <PanelHead icon="terminal" title="Command line" />
            <ul className="flex flex-col divide-y divide-line">
              {COMMANDS.map(([command, body]) => (
                <li key={command} className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-8 gap-y-3 py-4 first:pt-0 last:pb-0 lg:grid-cols-[minmax(0,420px)_1fr]">
                  <Command value={command} />
                  <p className="text-[15px] leading-relaxed text-fg-2">{body}</p>
                </li>
              ))}
            </ul>
          </Panel>
          <RawJson title="Raw snapshot JSON">{prettyJson(snapshot)}</RawJson>
        </Section>
      ) : (
        <NoSnapshot />
      )}
    </>
  );
}
