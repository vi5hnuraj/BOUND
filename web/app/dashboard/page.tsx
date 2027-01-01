import Link from 'next/link';

import { ActivityList, Balances, Body, Guardrails, Panel, TablePanel } from '@/components/records';
import { Chip, Hash, NoSnapshot, PageHero, PanelHead, roleTone, Stat, StateChip } from '@/components/ui';
import { ago, amount, dateTime } from '@/lib/format';
import { actorLabel, snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Dashboard',
  description: 'Your jobs on both sides, what needs you next, and everything the agents signed for you.',
};

export default async function DashboardPage() {
  const snapshot = await snapshotSafe();
  if (!snapshot) return <NoSnapshot />;
  const jobs = [...snapshot.jobs].sort((a, b) => b.jobId - a.jobId);
  const activity = [...snapshot.activity].reverse().slice(0, 12);
  const roles = Object.entries(snapshot.roles);
  const open = jobs.filter((job) => !['Settled', 'Refunded', 'Cancelled'].includes(job.state));
  const disputed = jobs.filter((job) => job.arbitration !== undefined);

  return (
    <>
      <PageHero
        kicker="Dashboard"
        title="Every deal the agents are in."
        accent="And every step they took."
        actions={
          <>
            <Link href="/dashboard/new" className="btn btn-ref">
              Open a job
            </Link>
            <Link href="/explorer" className="btn">
              Explorer
            </Link>
            <Link href="/console" className="btn">
              Machine interface
            </Link>
          </>
        }
      >
        The engine runs its own Stellar Testnet accounts: a buyer agent, a seller agent, a bonded referee, the treasury and the
        contract owner. Every job below was signed by those accounts; every hash links to the explorer.
      </PageHero>

      <Body>
        <div className="mesh grid-cols-2 lg:grid-cols-4">
          <Stat label="Jobs on record" value={jobs.length} sub="all flows" href="/explorer" />
          <Stat label="Open jobs" value={open.length} sub="funded, not yet closed" />
          <Stat label="Disputes settled" value={disputed.length} sub="by published rule" href="/cases" />
          <Stat label="Escrow balance" value={`${amount(snapshot.balances['escrow'])}`} sub="USDC in credits not yet withdrawn" />
        </div>

        <TablePanel minWidth={820} head={<PanelHead icon="list" title="Jobs" />}>
          <thead>
            <tr>
              <th>Job</th>
              <th>Parties</th>
              <th>Amount</th>
              <th>Flow</th>
              <th>State</th>
              <th>Opened</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.jobId}>
                <td>
                  <Link href={`/dashboard/jobs/${job.jobId}`} className="text-[15px] hover:text-ref">
                    <span className="text-fg-3">#{job.jobId}</span> {job.title}
                  </Link>
                </td>
                <td>
                  <span className="flex items-center gap-1.5 text-fg-3">
                    <Chip tone="pip">{actorLabel(snapshot, job.buyer)}</Chip>→<Chip tone="bolt">{actorLabel(snapshot, job.seller)}</Chip>
                  </span>
                </td>
                <td className="whitespace-nowrap num">{job.amount} USDC</td>
                <td className="text-fg-2">{job.flow}</td>
                <td>
                  <StateChip state={job.state} />
                </td>
                <td className="whitespace-nowrap text-[13px] text-fg-3">{dateTime(job.createdAt)}</td>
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
        </TablePanel>

        <div className="grid items-start gap-5 lg:grid-cols-[1.25fr_1fr]">
          <Panel>
            <PanelHead icon="activity" title="Recent activity">
              <Link href="/explorer" className="btn btn-sm">
                Full feed
              </Link>
            </PanelHead>
            <ActivityList entries={activity} base="/dashboard/jobs" recorded={snapshot.jobs.map((job) => job.jobId)} />
          </Panel>

          <div className="flex min-w-0 flex-col gap-5">
            <Panel>
              <PanelHead icon="agent" title="The accounts" />
              <ul className="flex flex-col divide-y divide-line">
                {roles.map(([key, role]) => (
                  <li key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                    <span className="flex items-center gap-2.5">
                      <Chip tone={roleTone(key)}>{key}</Chip>
                      <Link href={`/agents/${role.address}`} className="text-[15px] hover:text-ref">
                        {role.name}
                      </Link>
                    </span>
                    <Hash value={role.address} kind="address" />
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel>
              <PanelHead icon="coins" title="Token balances" />
              <Balances snapshot={snapshot} />
              <p className="text-[13.5px] leading-relaxed text-fg-3">
                Escrow balance is money credited to the referee or the treasury who have not pulled it yet. Snapshot taken{' '}
                {ago(snapshot.generatedAt)}.
              </p>
            </Panel>
            <Panel>
              <PanelHead icon="shield" title="Guardrails now" />
              <Guardrails snapshot={snapshot} />
              <p className="flex flex-wrap items-center gap-2 text-[13.5px] text-fg-3">
                Contract <Hash value={snapshot.contractId} kind="address" head={8} tail={6} />
              </p>
            </Panel>
          </div>
        </div>
      </Body>
    </>
  );
}
