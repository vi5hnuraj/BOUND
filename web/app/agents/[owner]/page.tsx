import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';

import { ActorChip, Chip, Eyebrow, Hash, KeyValue, StateChip } from '@/components/ui';
import { ago, amount, dateTime } from '@/lib/format';
import { jobsFor, roleFor, snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ owner: string }> }): Promise<Metadata> {
  const { owner } = await params;
  const snapshot = snapshotSafe();
  const role = snapshot ? roleFor(snapshot, owner) : null;
  return { title: role ? `${role.name} · ${role.role}` : 'Agent' };
}

export default async function AgentPage({ params }: { params: Promise<{ owner: string }> }) {
  const { owner } = await params;
  const snapshot = snapshotSafe();
  if (!snapshot) notFound();
  const role = roleFor(snapshot, owner);
  const jobs = jobsFor(snapshot, owner);
  const activity = snapshot.activity.filter((entry) => jobs.some((job) => job.jobId === entry.jobId));
  const balance = role ? snapshot.balances[role.key] : undefined;

  return (
    <div className="wrap flex flex-col gap-10 py-10">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Eyebrow tone="ref">Agent page</Eyebrow>
          {role ? <Chip tone={role.key === 'buyer' ? 'pip' : role.key === 'seller' ? 'bolt' : role.key === 'arbiter' ? 'ref' : 'plain'}>{role.role}</Chip> : <Chip>unregistered address</Chip>}
        </div>
        <h1 className="display text-[clamp(30px,4.4vw,56px)]">{role ? role.name : 'Unlisted account'}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <Hash value={owner} kind="address" head={12} tail={8} />
          <Link href={`/reputation/${owner}`} className="link text-[13px]">
            Reputation
          </Link>
        </div>
      </header>

      <section className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <div className="panel p-5">
          <Eyebrow>Standing</Eyebrow>
          <dl className="mt-3 flex flex-col gap-2">
            <KeyValue label="address">
              <span className="font-mono text-[12px] break-all">{owner}</span>
            </KeyValue>
            <KeyValue label="wallet balance">{balance !== undefined ? `${amount(balance)} USDC` : 'not in the snapshot'}</KeyValue>
            <KeyValue label="role">{role ? role.role : 'no role in this escrow'}</KeyValue>
            <KeyValue label="jobs on record">{jobs.length}</KeyValue>
          </dl>
          {role?.key === 'buyer' ? (
            <p className="mt-4 text-[13px] leading-relaxed text-fg-2">
              The buyer account funds jobs. Its USDC balance is the budget it can spend; the contract caps every job and the
              total open value, so a runaway agent cannot drain the account in one call.
            </p>
          ) : null}
          {role?.key === 'seller' ? (
            <p className="mt-4 text-[13px] leading-relaxed text-fg-2">
              The seller account delivers work by hash and answers disputes. Payment is pulled: after a job settles, the
              seller withdraws its credit in its own transaction.
            </p>
          ) : null}
          {role?.key === 'arbiter' ? (
            <p className="mt-4 text-[13px] leading-relaxed text-fg-2">
              Only the arbiter named on a job can authorise its verdict, and the contract checks the verdict digest, the
              evidence hash, the response window and the parties&apos; offers before any money moves.
            </p>
          ) : null}
        </div>

        <div className="panel overflow-x-auto">
          <div className="p-5 pb-0">
            <Eyebrow>Jobs</Eyebrow>
          </div>
          <table className="table mt-3">
            <thead>
              <tr>
                <th>job</th>
                <th>as</th>
                <th>amount</th>
                <th>state</th>
                <th>outcome</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => {
                const as = job.buyer === owner ? 'buyer' : job.seller === owner ? 'seller' : 'arbiter';
                return (
                  <tr key={job.jobId}>
                    <td>
                      <Link href={`/explorer/${job.jobId}`} className="link">
                        #{job.jobId} {job.title}
                      </Link>
                    </td>
                    <td>
                      <ActorChip actor={as} />
                    </td>
                    <td className="font-mono num">{job.amount} USDC</td>
                    <td>
                      <StateChip state={job.state} />
                    </td>
                    <td className="text-[13px] text-fg-2">
                      {job.arbitration
                        ? `ruled ${job.arbitration.ruling.sellerAwardBps / 100}% to seller`
                        : job.flow === 'refund'
                          ? 'refunded after missed deadline'
                          : job.flow === 'accept'
                            ? 'accepted'
                            : '—'}
                    </td>
                  </tr>
                );
              })}
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-fg-3">
                    No jobs for this account yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      {activity.length > 0 ? (
        <section className="panel p-5">
          <Eyebrow>Activity</Eyebrow>
          <ul className="mt-3 flex flex-col gap-2.5">
            {[...activity].reverse().map((entry, index) => (
              <li key={`${entry.at}-${entry.tx ?? index}`} className="flex flex-col gap-1 border-b pb-2.5 text-[13.5px] last:border-b-0 hairline">
                <div className="flex flex-wrap items-baseline gap-2">
                  <ActorChip actor={entry.actor} />
                  <span className="text-fg-2">{entry.action}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[12px] text-fg-3">
                  <Link href={`/explorer/${entry.jobId}`} className="link">
                    job #{entry.jobId}
                  </Link>
                  {entry.tx ? <Hash value={entry.tx} kind="tx" head={10} tail={6} /> : null}
                  <span>{ago(entry.at)}</span>
                  <span>{dateTime(entry.at)}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
