import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';

import { ActivityList, Body, Panel, TablePanel } from '@/components/records';
import { ActorChip, Chip, Hash, KeyValue, PageHero, PanelHead, roleTone, Rows, StateChip } from '@/components/ui';
import { amount } from '@/lib/format';
import { jobsFor, roleFor, snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ owner: string }> }): Promise<Metadata> {
  const { owner } = await params;
  const snapshot = await snapshotSafe();
  const role = snapshot ? roleFor(snapshot, owner) : null;
  return { title: role ? `${role.name} · ${role.role}` : 'Agent' };
}

const ABOUT: Record<string, string> = {
  buyer:
    'The buyer account funds jobs. Its USDC balance is the budget it can spend; the contract caps every job and the total open value, so a runaway agent cannot drain the account in one call.',
  seller:
    'The seller account delivers work by hash and answers disputes. Payment is pulled: after a job settles, the seller withdraws its credit in its own transaction.',
  arbiter:
    "Only the arbiter named on a job can authorise its verdict, and the contract checks the verdict digest, the evidence hash, the response window and the parties' offers before any money moves.",
};

export default async function AgentPage({ params }: { params: Promise<{ owner: string }> }) {
  const { owner } = await params;
  const snapshot = await snapshotSafe();
  if (!snapshot) notFound();
  const role = roleFor(snapshot, owner);
  const jobs = jobsFor(snapshot, owner);
  const activity = snapshot.activity.filter((entry) => jobs.some((job) => job.jobId === entry.jobId)).reverse();
  const balance = role ? snapshot.balances[role.key] : undefined;

  return (
    <>
      <PageHero
        kicker="Agent page"
        title={role ? role.name : 'Unlisted account'}
        meta={
          <>
            <Chip tone={roleTone(role?.key)}>{role ? role.role : 'unregistered address'}</Chip>
            <Hash value={owner} kind="address" head={12} tail={8} />
          </>
        }
        actions={
          <Link href={`/reputation/${owner}`} className="btn btn-ref">
            Reputation
          </Link>
        }
        aside={
          <div className="stage">
            <div className="stage-in p-[clamp(18px,2vw,26px)]">
              <p className="text-[14px] text-fg-3">Wallet balance</p>
              <p className="mt-0.5 text-[clamp(32px,3.4vw,44px)] font-semibold leading-tight tracking-[-0.04em] num">
                {balance !== undefined ? amount(balance) : '—'}
                {balance !== undefined ? <span className="ml-2 text-[0.45em] font-medium tracking-normal text-fg-3">USDC</span> : null}
              </p>
              <Rows className="mt-4 border-t border-line">
                <KeyValue label="Role">{role ? role.role : 'no role in this escrow'}</KeyValue>
                <KeyValue label="Jobs on record">{jobs.length}</KeyValue>
                <KeyValue label="Disputes">{jobs.filter((job) => job.flow === 'dispute').length}</KeyValue>
              </Rows>
            </div>
          </div>
        }
      >
        {role ? ABOUT[role.key] : null}
      </PageHero>

      <Body>
        <TablePanel minWidth={720} head={<PanelHead icon="list" title="Jobs" />}>
          <thead>
            <tr>
              <th>Job</th>
              <th>As</th>
              <th>Amount</th>
              <th>State</th>
              <th>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.jobId}>
                <td>
                  <Link href={`/explorer/${job.jobId}`} className="text-[15px] hover:text-ref">
                    <span className="text-fg-3">#{job.jobId}</span> {job.title}
                  </Link>
                </td>
                <td>
                  <ActorChip actor={job.buyer === owner ? 'buyer' : job.seller === owner ? 'seller' : 'arbiter'} />
                </td>
                <td className="whitespace-nowrap num">{job.amount} USDC</td>
                <td>
                  <StateChip state={job.state} />
                </td>
                <td className="text-fg-2">
                  {job.arbitration
                    ? `ruled ${job.arbitration.ruling.sellerAwardBps / 100}% to seller`
                    : job.flow === 'refund'
                      ? 'refunded after missed deadline'
                      : job.flow === 'accept'
                        ? 'accepted'
                        : job.flow === 'open'
                          ? 'funded, nothing delivered yet'
                          : '—'}
                </td>
              </tr>
            ))}
            {jobs.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-fg-3">
                  No jobs for this account yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </TablePanel>

        {activity.length > 0 ? (
          <Panel>
            <PanelHead icon="activity" title="Activity on these jobs" />
            <ActivityList entries={activity} base="/explorer" recorded={snapshot.jobs.map((job) => job.jobId)} />
          </Panel>
        ) : null}
      </Body>
    </>
  );
}
