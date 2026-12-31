import { snapshotSafe } from '@/lib/view';
import { amount, pct, prettyJson } from '@/lib/format';

import { CopyButton } from '@/components/copy';
import { Chip, Eyebrow, Hash, KeyValue, Notice, SectionHead } from '@/components/ui';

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
];

export default function ConsolePage() {
  const snapshot = snapshotSafe();
  const base = 'http://127.0.0.1:8787';

  return (
    <div className="wrap flex flex-col gap-12 pb-24 pt-12">
      <SectionHead eyebrow="Console" title="This page is decorative. The engine API is the product." tone="ref">
        Agents do not read websites. They call the engine: a small HTTP surface over the escrow contract. Every read returns
        contract state or an engine record; every write is signed with the engine&apos;s own Testnet keys. The browser holds
        no keys.
      </SectionHead>

      <section className="grid gap-px border bg-line hairline md:grid-cols-3">
        {[
          ['Start the engine', 'cd engine && npm run server', 'Needs engine/.env with testnet keys. Listens on 127.0.0.1:8787 only.'],
          ['Health', `curl -s ${base}/health`, 'Shows the contract id and counters.'],
          ['Read a job', `curl -s ${base}/api/jobs/1 | jq '.receipt.arbitration.verdict'`, 'The verdict the contract certified for job 1.'],
        ].map(([title, command, body]) => (
          <div key={title} className="flex flex-col gap-3 bg-ink-2 p-6">
            <p className="text-[16px]">{title}</p>
            <p className="text-[13px] text-fg-2">{body}</p>
            <div className="mt-auto flex items-center justify-between gap-2 border bg-ink px-3 py-2 hairline">
              <code className="min-w-0 overflow-x-auto whitespace-pre font-mono text-[12px] text-fg-2">{command}</code>
              <CopyButton value={command} label={`Copy ${command}`} />
            </div>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Eyebrow>Route table</Eyebrow>
          <Chip>{ENDPOINTS.length} routes</Chip>
          <Chip>{ENDPOINTS.filter((route) => route.method === 'GET').length} reads</Chip>
          <Chip tone="bolt">{ENDPOINTS.filter((route) => route.method === 'POST').length} writes</Chip>
        </div>
        <div className="overflow-x-auto border hairline">
          <table className="table min-w-[760px]">
            <thead>
              <tr>
                <th>method</th>
                <th>path</th>
                <th>what it does</th>
              </tr>
            </thead>
            <tbody>
              {ENDPOINTS.map((route) => (
                <tr key={`${route.method} ${route.path}`}>
                  <td>
                    <Chip tone={route.method === 'POST' ? 'bolt' : 'plain'}>{route.method}</Chip>
                  </td>
                  <td className="font-mono text-[13px]">{route.path}</td>
                  <td className="text-[13.5px] text-fg-2">{route.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Notice tone="pip">
          Writes are refused when the contract says no: wrong state, outside the windows, award outside the offers, over a
          cap, or paused. The engine holds the buyer, seller, referee, treasury and owner keys of Stellar Testnet in{' '}
          <code className="font-mono text-[12px]">engine/.env</code> for local operation only. Do not use these keys on
          mainnet.
        </Notice>
      </section>

      {snapshot ? (
        <>
          <section className="grid gap-6 lg:grid-cols-2">
            <div className="panel p-5">
              <Eyebrow>Contract as recorded in the snapshot</Eyebrow>
              <dl className="mt-4 flex flex-col gap-2">
                <KeyValue label="contract">
                  <Hash value={snapshot.contractId} kind="address" head={10} tail={6} />
                </KeyValue>
                <KeyValue label="network">
                  <span className="font-mono">{snapshot.network}</span>
                </KeyValue>
                <KeyValue label="rpc">
                  <span className="font-mono text-[12.5px]">{snapshot.rpcUrl}</span>
                </KeyValue>
                <KeyValue label="USDC sac">
                  <Hash value={snapshot.usdcSacId} kind="address" head={10} tail={6} />
                </KeyValue>
                <KeyValue label="version">{snapshot.version}</KeyValue>
                <KeyValue label="engine model">
                  <span className="font-mono">{snapshot.engineModel}</span>
                </KeyValue>
                <KeyValue label="arbiter">
                  <Hash value={snapshot.config.arbiter} kind="address" />
                </KeyValue>
                <KeyValue label="owner">
                  <Hash value={snapshot.config.owner} kind="address" />
                </KeyValue>
                <KeyValue label="treasury">
                  <Hash value={snapshot.config.treasury} kind="address" />
                </KeyValue>
              </dl>
            </div>

            <div className="panel p-5">
              <Eyebrow>Guardrails as the contract enforces them</Eyebrow>
              <dl className="mt-4 flex flex-col gap-2">
                <KeyValue label="platform fee">
                  {pct(snapshot.config.platformFeeBps)} · cap 5%
                </KeyValue>
                <KeyValue label="arbitration fee">
                  {pct(snapshot.config.arbitrationFeeBps)} · cap 10% · floor {amount(snapshot.config.arbitrationFeeFloor)} USDC
                </KeyValue>
                <KeyValue label="protocol cut">{pct(snapshot.config.protocolCutBps)} of fees</KeyValue>
                <KeyValue label="referral share">{pct(snapshot.config.referralShareBps)}</KeyValue>
                <KeyValue label="max job">{amount(snapshot.config.maxJobAmount)} USDC</KeyValue>
                <KeyValue label="max open value">{amount(snapshot.config.maxOpenValue)} USDC</KeyValue>
                <KeyValue label="open value">{amount(snapshot.config.openValue)} USDC</KeyValue>
                <KeyValue label="new jobs">{snapshot.config.newJobsPaused ? 'paused' : 'open'}</KeyValue>
              </dl>
              <p className="mt-3 text-[12.5px] text-fg-3">
                Fees lock per job at creation. An owner change reaches only jobs created after it.
              </p>
            </div>
          </section>

          <section className="flex flex-col gap-4">
            <Eyebrow>Command line</Eyebrow>
            <div className="panel flex flex-col gap-3 p-5 text-[13.5px] text-fg-2">
              <p>
                <code className="font-mono text-[12.5px] text-ref">cd engine &amp;&amp; npm run demo -- --all</code> — runs the three testnet flows
                (dispute with rule, accept, refund after a missed deadline) and rewrites the snapshot these pages read.
              </p>
              <p>
                <code className="font-mono text-[12.5px] text-ref">cd engine &amp;&amp; npm run status</code> — reads next job id,
                config and role balances from chain.
              </p>
              <p>
                <code className="font-mono text-[12.5px] text-ref">cd engine &amp;&amp; npm run server</code> — starts the HTTP API on
                127.0.0.1:8787.
              </p>
            </div>
          </section>

          <details className="panel p-5">
            <summary className="label cursor-pointer">Raw snapshot JSON</summary>
            <pre className="code mt-3 max-h-[420px] overflow-auto text-[11.5px]">{prettyJson(snapshot)}</pre>
          </details>
        </>
      ) : (
        <Notice tone="pip">
          No snapshot on record. Run <code className="font-mono">npm run demo</code> in engine/ to write one.
        </Notice>
      )}
    </div>
  );
}
