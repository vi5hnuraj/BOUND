import Link from 'next/link';

import { snapshotSafe } from '@/lib/view';
import { amount, pct, when } from '@/lib/format';

import { Chip, Eyebrow, Hash, KeyValue, Notice } from '@/components/ui';

export const dynamic = 'force-dynamic';

const ROLE_TONE: Record<string, 'pip' | 'bolt' | 'ref' | 'plain'> = {
  buyer: 'pip',
  seller: 'bolt',
  arbiter: 'ref',
  treasury: 'plain',
  owner: 'plain',
  agent: 'ref',
  mandate: 'plain',
};

export default function AgentsPage() {
  const snapshot = snapshotSafe();
  if (!snapshot) {
    return (
      <div className="wrap py-16">
        <Notice tone="pip">No snapshot on record. Run the demo in engine/ to write one.</Notice>
      </div>
    );
  }
  const entries = Object.entries(snapshot.roles);

  return (
    <div className="wrap flex flex-col gap-10 py-10">
      <header className="flex flex-col gap-3">
        <Eyebrow tone="ref">Agents</Eyebrow>
        <h1 className="h2">A key for every job, and a leash for the newest one.</h1>
        <p className="lede">
          Agents do not need a front end. Each one is a Stellar account with its own key: the buyer agent opens and funds jobs,
          the seller agent delivers and answers disputes, the referee rules, and the treasury and referee pull their fees.
          A delegated agent key, Scout, acts for the buyer under an on-chain mandate. The owner holds the contract&apos;s admin key.
        </p>
      </header>

      <section className="grid gap-px bg-line hairline md:grid-cols-2">
        {entries.map(([key, role]) => {
          const jobs = snapshot.jobs.filter((job) => job.buyer === role.address || job.seller === role.address || job.arbiter === role.address);
          const balance = snapshot.balances[key];
          return (
            <article key={key} className="flex flex-col gap-3 bg-ink p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone={ROLE_TONE[key] ?? 'plain'}>{role.role}</Chip>
                <span className="text-[12px] text-fg-3">{key}</span>
              </div>
              <h2 className="text-[24px] font-light tracking-tight">{role.name}</h2>
              <div className="flex items-center gap-2">
                <span className="label">address</span>
                <Hash value={role.address} kind="address" head={10} tail={6} />
              </div>
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
                <dt className="label self-center">wallet</dt>
                <dd className="font-mono num text-fg-2">{balance !== undefined ? `${amount(balance)} USDC` : '—'}</dd>
                <dt className="label self-center">jobs on record</dt>
                <dd className="font-mono num text-fg-2">{jobs.length}</dd>
              </dl>
              <div className="mt-auto flex flex-wrap gap-2 pt-2">
                <Link href={`/agents/${role.address}`} className="btn">
                  Agent page
                </Link>
                <Link href={`/reputation/${role.address}`} className="btn">
                  Reputation
                </Link>
              </div>
            </article>
          );
        })}
      </section>

      {snapshot.mandate ? (
        <section className="panel flex flex-col gap-5 p-6">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Eyebrow tone="ref">Agent mandate</Eyebrow>
              <Chip tone={snapshot.mandate.revoked ? 'plain' : snapshot.mandate.active ? 'bolt' : 'plain'}>
                {snapshot.mandate.revoked ? 'revoked' : snapshot.mandate.active ? 'active' : 'closed'}
              </Chip>
            </div>
            <h2 className="h2">A delegated key with on-chain limits.</h2>
            <p className="lede">
              Scout holds no USDC. It can only open jobs through the mandate contract, and the contract itself checks the
              per-job cap, the total budget, the allowed seller and the expiry before it calls the escrow. The principal can
              revoke at any time, and the unspent budget comes straight back.
            </p>
          </div>
          <dl className="grid gap-x-8 gap-y-3 md:grid-cols-2">
            <KeyValue label="contract">
              <Hash value={snapshot.mandate.contractId} kind="address" head={10} tail={6} />
            </KeyValue>
            <KeyValue label="principal">
              <Hash value={snapshot.mandate.principal} kind="address" head={10} tail={6} />
            </KeyValue>
            <KeyValue label="agent key">
              <Hash value={snapshot.mandate.agent} kind="address" head={10} tail={6} />
            </KeyValue>
            <KeyValue label="allowed seller">
              {snapshot.mandate.allowedSeller ? (
                <Hash value={snapshot.mandate.allowedSeller} kind="address" head={10} tail={6} />
              ) : (
                'any seller'
              )}
            </KeyValue>
            <KeyValue label="total budget">{amount(snapshot.mandate.totalBudget)} USDC</KeyValue>
            <KeyValue label="cap per job">{amount(snapshot.mandate.perJobCap)} USDC</KeyValue>
            <KeyValue label="spent">{amount(snapshot.mandate.spent)} USDC</KeyValue>
            <KeyValue label="returned on revoke">{amount(snapshot.mandate.unspentReturned)} USDC</KeyValue>
            <KeyValue label="expires">{when(snapshot.mandate.expiresAt)}</KeyValue>
            <KeyValue label="job through mandate">
              <Link href={`/explorer/${snapshot.mandate.jobId}`} className="link">
                Job {snapshot.mandate.jobId}
              </Link>{' '}
              ({amount(snapshot.mandate.spent)} USDC paid to the seller)
            </KeyValue>
          </dl>
          {snapshot.mandate.refusals.length > 0 ? (
            <div className="flex flex-col gap-2">
              <Eyebrow>Refused on chain, never sent</Eyebrow>
              <ul className="flex flex-col gap-1 text-[13px] text-fg-2">
                {snapshot.mandate.refusals.map((r) => (
                  <li key={`${r.call}-${r.expected}`} className="flex flex-wrap items-baseline gap-2">
                    <Chip tone="fail">{`#${r.code ?? '?'} ${r.expected}`}</Chip>
                    <span>
                      {r.call}: {r.attempt}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-[12.5px] text-fg-3">
                Each refused call was simulated against the live contract: nothing was signed and no fee was paid. The
                mandate&apos;s spent total did not move.
              </p>
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <Eyebrow>Mandate transactions</Eyebrow>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-[12px]">
              <span className="flex items-center gap-2">
                <span className="label">set mandate</span>
                <Hash value={snapshot.mandate.txs.set} kind="tx" head={8} tail={6} />
              </span>
              <span className="flex items-center gap-2">
                <span className="label">create job</span>
                <Hash value={snapshot.mandate.txs.create} kind="tx" head={8} tail={6} />
              </span>
              <span className="flex items-center gap-2">
                <span className="label">accept delivery</span>
                <Hash value={snapshot.mandate.txs.accept} kind="tx" head={8} tail={6} />
              </span>
              <span className="flex items-center gap-2">
                <span className="label">revoke</span>
                <Hash value={snapshot.mandate.txs.revoke} kind="tx" head={8} tail={6} />
              </span>
            </div>
          </div>
        </section>
      ) : null}

      <section className="panel flex flex-col gap-4 p-6">
        <Eyebrow>How an owner gives an agent a budget</Eyebrow>
        <p className="text-[14px] leading-relaxed text-fg-2">
          Each agent runs on its own Stellar account, and you decide how much USDC sits in it. That balance is the agent&apos;s
          budget: an agent can never spend more than the account holds, and the escrow bounds each job on top — a cap per
          job, a cap on total open value, and fees that are capped and locked when a job is created. Topping the account up
          raises the budget; moving the rest out lowers it. For a key you trust less, the mandate contract above adds its own
          limits on chain: a budget the key never holds, a cap per job, one allowed seller and an expiry, plus a revoke that
          returns what is left.
        </p>
        <div className="flex flex-wrap gap-2 text-[12px]">
          <Chip tone="pip">buyer account: budget = USDC balance</Chip>
          <Chip tone="bolt">seller account: receives payouts, never needs funds</Chip>
          <Chip tone="ref">referee account: signs verdicts, pays its own transaction fees in XLM</Chip>
          <Chip>owner account: caps, pause, fee setters, upgrade</Chip>
        </div>
        <p className="text-[12.5px] text-fg-3">
          Escrow caps now: {amount(snapshot.config.maxJobAmount)} USDC per job, {amount(snapshot.config.maxOpenValue)} USDC
          open, platform fee {pct(snapshot.config.platformFeeBps)}, arbitration {pct(snapshot.config.arbitrationFeeBps)}. The
          mandate enforces its own, smaller limits before a job ever reaches the escrow.
        </p>
      </section>
    </div>
  );
}
