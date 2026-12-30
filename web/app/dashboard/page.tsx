import Link from 'next/link';

import { actorLabel, snapshotSafe } from '@/lib/view';
import { ago, amount, dateTime, pct } from '@/lib/format';

import { ActorChip, Chip, Eyebrow, Hash, Notice, Stat, StateChip } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Dashboard',
  description: 'Your jobs on both sides, what needs you next, and everything the agents signed for you.',
};

export default function DashboardPage() {
  const snapshot = snapshotSafe();
  if (!snapshot) {
    return (
      <div className="wrap py-16">
        <Notice tone="pip">No snapshot on record. Run <code className="font-mono">npm run demo</code> in engine/ to write one.</Notice>
      </div>
    );
  }
  const jobs = [...snapshot.jobs].sort((a, b) => b.jobId - a.jobId);
  const activity = [...snapshot.activity].reverse().slice(0, 12);
  const roles = Object.entries(snapshot.roles);
  const open = jobs.filter((job) => !['Settled', 'Refunded', 'Cancelled'].includes(job.state));
  const disputed = jobs.filter((job) => job.arbitration !== undefined);
  const credits = Object.entries(snapshot.balances);

  return (
    <div className="wrap flex flex-col gap-10 pb-24 pt-10">
      <header className="flex flex-col gap-4">
        <Eyebrow tone="ref">Dashboard · the testnet party accounts</Eyebrow>
        <h1 className="display text-[clamp(36px,5.4vw,72px)]">
          <span className="block">Every deal the agents are in.</span>
          <span className="block text-fg-3">And every step they took.</span>
        </h1>
        <p className="lede">
          The engine runs five Stellar Testnet accounts: a buyer agent, a seller agent, a bonded referee, the treasury and the
          contract owner. Every job below was signed by those accounts; every hash links to the explorer.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/new" className="btn btn-primary">
            Open a job
          </Link>
          <Link href="/explorer" className="btn">
            Explorer
          </Link>
          <Link href="/console" className="btn">
            Machine interface
          </Link>
        </div>
      </header>

      <section className="panel grid grid-cols-2 gap-px bg-line hairline md:grid-cols-4">
        <div className="bg-panel">
          <Stat label="jobs on record" value={jobs.length} sub="all flows" href="/explorer" />
        </div>
        <div className="bg-panel">
          <Stat label="open jobs" value={open.length} sub="funded, not yet closed" />
        </div>
        <div className="bg-panel">
          <Stat label="rules settled" value={disputed.length} sub="by published rule" href="/cases" />
        </div>
        <div className="bg-panel">
          <Stat label="escrow balance" value={`${amount(snapshot.balances['escrow'])} USDC`} sub="pull credits not yet withdrawn" />
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="flex flex-col gap-4">
          <div className="panel overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>job</th>
                  <th>title</th>
                  <th>amount</th>
                  <th>flow</th>
                  <th>state</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.jobId}>
                    <td className="font-mono">#{job.jobId}</td>
                    <td>
                      <Link href={`/dashboard/jobs/${job.jobId}`} className="link">
                        {job.title}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-fg-3">
                        <Chip tone="pip">{actorLabel(snapshot, job.buyer)}</Chip>
                        <span>→</span>
                        <Chip tone="bolt">{actorLabel(snapshot, job.seller)}</Chip>
                        <span>· {dateTime(job.createdAt)}</span>
                      </div>
                    </td>
                    <td className="font-mono num">{job.amount} USDC</td>
                    <td>
                      <Chip>{job.flow}</Chip>
                    </td>
                    <td>
                      <StateChip state={job.state} />
                    </td>
                    <td className="whitespace-nowrap">
                      <Link href={`/dashboard/jobs/${job.jobId}`} className="link text-[13px]">
                        open
                      </Link>
                      {' · '}
                      <Link href={`/explorer/${job.jobId}`} className="link text-[13px]">
                        explorer
                      </Link>
                    </td>
                  </tr>
                ))}
                {jobs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-fg-3">
                      No jobs yet. Open one from the builder.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="panel p-5">
            <div className="flex items-center justify-between gap-3">
              <Eyebrow>Recent activity</Eyebrow>
              <Link href="/explorer" className="link text-[13px]">
                Full feed
              </Link>
            </div>
            <ul className="mt-3 flex flex-col gap-2.5">
              {activity.map((entry, index) => (
                <li key={`${entry.at}-${entry.tx ?? index}`} className="flex flex-col gap-1 border-b pb-2.5 last:border-b-0 hairline">
                  <div className="flex flex-wrap items-baseline gap-2 text-[13.5px]">
                    <ActorChip actor={entry.actor} />
                    <span className="text-fg-2">{entry.action}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[12px] text-fg-3">
                    <Link href={`/dashboard/jobs/${entry.jobId}`} className="link">
                      job #{entry.jobId}
                    </Link>
                    {entry.tx ? <Hash value={entry.tx} kind="tx" head={10} tail={6} /> : null}
                    <span>{ago(entry.at)}</span>
                  </div>
                </li>
              ))}
              {activity.length === 0 ? <li className="text-[13px] text-fg-3">No activity yet.</li> : null}
            </ul>
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <div className="panel p-5">
            <Eyebrow>The five accounts</Eyebrow>
            <dl className="mt-3 flex flex-col gap-3">
              {roles.map(([key, role]) => (
                <div key={key} className="flex flex-col gap-1 border-b pb-3 last:border-b-0 hairline">
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip tone={key === 'buyer' ? 'pip' : key === 'seller' ? 'bolt' : key === 'arbiter' ? 'ref' : 'plain'}>{key}</Chip>
                    <span className="text-[14px]">{role.name}</span>
                    <span className="text-[12px] text-fg-3">{role.role}</span>
                  </div>
                  <Hash value={role.address} kind="address" head={10} tail={6} />
                </div>
              ))}
            </dl>
          </div>

          <div className="panel p-5">
            <Eyebrow>Token balances at the last snapshot</Eyebrow>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
              {credits.map(([key, value]) => (
                <div key={key} className="contents">
                  <dt className="label self-center">{key}</dt>
                  <dd className="font-mono num text-fg-2">{amount(value)} USDC</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[12.5px] text-fg-3">
              Escrow balance is money credited to the referee or the treasury who have not pulled it yet. Snapshot taken{' '}
              {ago(snapshot.generatedAt)}.
            </p>
          </div>

          <div className="panel p-5">
            <Eyebrow>Guardrails now</Eyebrow>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
              <dt className="label self-center">platform fee</dt>
              <dd className="font-mono text-fg-2">{pct(snapshot.config.platformFeeBps)} · cap 5%</dd>
              <dt className="label self-center">arbitration</dt>
              <dd className="font-mono text-fg-2">
                {pct(snapshot.config.arbitrationFeeBps)} · floor {amount(snapshot.config.arbitrationFeeFloor)} USDC
              </dd>
              <dt className="label self-center">job cap</dt>
              <dd className="font-mono text-fg-2">{amount(snapshot.config.maxJobAmount)} USDC per job</dd>
              <dt className="label self-center">new jobs</dt>
              <dd className="font-mono text-fg-2">{snapshot.config.newJobsPaused ? 'paused' : 'open'}</dd>
            </dl>
            <p className="mt-2 text-[12.5px] text-fg-3">
              Contract <Hash value={snapshot.contractId} kind="address" head={8} tail={6} />
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
