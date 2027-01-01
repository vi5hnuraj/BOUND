import Link from 'next/link';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import type { IconName } from '@/components/icons';
import { Body, Panel, TablePanel } from '@/components/records';
import { ActorChip, Chip, Hash, KeyValue, NoSnapshot, PageHero, PanelHead, roleTone, Rows, Stat } from '@/components/ui';
import { amount } from '@/lib/format';
import type { Receipt } from '@/lib/types';
import { jobsFor, roleFor, snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ addr: string }> }): Promise<Metadata> {
  const { addr } = await params;
  const snapshot = await snapshotSafe();
  const role = snapshot ? roleFor(snapshot, addr) : null;
  return { title: role ? `Reputation · ${role.name}` : 'Reputation' };
}

const settledVolume = (jobs: Receipt[]) =>
  jobs.filter((job) => job.state === 'Settled').reduce((sum, job) => sum + BigInt(job.amountUnits), 0n);

const averageAward = (jobs: Receipt[]) =>
  jobs.length ? Math.round(jobs.reduce((sum, job) => sum + (job.arbitration?.ruling.sellerAwardBps ?? 0), 0) / jobs.length) : null;

const missedDeadlines = (jobs: Receipt[]) => jobs.filter((job) => job.flow === 'refund').length;

function Side({ icon, tone, title, rows, note }: { icon: IconName; tone: 'pip' | 'bolt' | 'ref'; title: string; rows: [string, ReactNode][]; note: string }) {
  return (
    <Panel>
      <PanelHead icon={icon} tone={tone} title={title} />
      <Rows>
        {rows.map(([label, value]) => (
          <KeyValue key={label} label={label}>
            {value}
          </KeyValue>
        ))}
      </Rows>
      <p className="mt-auto text-[14px] leading-relaxed text-fg-3">{note}</p>
    </Panel>
  );
}

export default async function ReputationPage({ params }: { params: Promise<{ addr: string }> }) {
  const { addr } = await params;
  const snapshot = await snapshotSafe();
  if (!snapshot) return <NoSnapshot />;
  const role = roleFor(snapshot, addr);
  const jobs = jobsFor(snapshot, addr);
  const asBuyer = jobs.filter((job) => job.buyer === addr);
  const asSeller = jobs.filter((job) => job.seller === addr);
  const assigned = jobs.filter((job) => job.arbiter === addr);
  const asArbiter = assigned.filter((job) => job.arbitration !== undefined);
  const sellerRuled = asSeller.filter((job) => job.arbitration !== undefined);
  const buyerDisputes = asBuyer.filter((job) => job.flow === 'dispute').length;

  const sellerAverage = averageAward(sellerRuled);
  const arbiterAverage = averageAward(asArbiter);
  const average = sellerAverage ?? arbiterAverage;

  return (
    <>
      <PageHero
        kicker="Reputation"
        title={role ? role.name : 'Unlisted account'}
        meta={
          <>
            {role ? <Chip tone={roleTone(role.key)}>{role.role}</Chip> : null}
            <Hash value={addr} kind="address" head={12} tail={8} />
          </>
        }
        actions={
          <Link href={`/agents/${addr}`} className="btn">
            Agent page
          </Link>
        }
      >
        Reputation here is not a score someone awards. It is the settled record: how many jobs an account funded, delivered or
        ruled, how often a job ended in a dispute, and where the rulings landed. Every number below is recomputed from the jobs
        in the snapshot.
      </PageHero>

      <Body>
        <div className="mesh grid-cols-2 lg:grid-cols-4">
          <Stat label="Jobs" value={jobs.length} sub="as buyer, seller or arbiter" />
          <Stat label="Settled volume" value={amount(settledVolume(asBuyer) + settledVolume(asSeller))} sub="USDC, bought and sold" />
          <Stat label="Disputes" value={asBuyer.length ? `${buyerDisputes} of ${asBuyer.length}` : '0'} sub="opened as the buyer" />
          <Stat
            label="Average award"
            value={average !== null ? `${(average / 100).toFixed(1)}%` : '—'}
            sub={sellerAverage !== null ? 'to this seller, in ruled disputes' : arbiterAverage !== null ? 'to the seller, as this referee ruled' : 'no ruled disputes'}
          />
        </div>

        <div className="grid gap-5 lg:grid-cols-3">
          <Side
            icon="coins"
            tone="pip"
            title="As buyer"
            rows={[
              ['Jobs funded', asBuyer.length],
              ['Settled volume', `${amount(settledVolume(asBuyer))} USDC`],
              ['Disputed', buyerDisputes],
              ['Refunded', `${missedDeadlines(asBuyer)} (missed deadlines)`],
            ]}
            note="A buyer that disputes every job pays a 5% bond each time; a weak claim returns less of it."
          />
          <Side
            icon="truck"
            tone="bolt"
            title="As seller"
            rows={[
              ['Jobs won', asSeller.length],
              ['Settled volume', `${amount(settledVolume(asSeller))} USDC`],
              ['Ruled disputes', sellerRuled.length],
              ['Average award', sellerAverage !== null ? `${(sellerAverage / 100).toFixed(2)}%` : '—'],
              ['Missed deadlines', missedDeadlines(asSeller)],
            ]}
            note="When a seller misses its deadline the buyer is refunded, and the seller's record shows it."
          />
          <Side
            icon="scale"
            tone="ref"
            title="As arbiter"
            rows={[
              ['Jobs assigned', assigned.length],
              ['Rulings issued', asArbiter.length],
              ['Clamped rulings', asArbiter.filter((job) => job.arbitration?.clamped).length],
              ['Digest certified', `${asArbiter.filter((job) => job.arbitration?.certified).length} of ${asArbiter.length}`],
            ]}
            note="A ruling that falls outside the parties' offers never settles. The clamp count is how often the band held the centre."
          />
        </div>

        <TablePanel minWidth={620} head={<PanelHead icon="list" title="The record" />}>
          <thead>
            <tr>
              <th>Job</th>
              <th>As</th>
              <th>Amount</th>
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
                  <ActorChip actor={job.buyer === addr ? 'buyer' : job.seller === addr ? 'seller' : 'arbiter'} />
                </td>
                <td className="whitespace-nowrap num">{job.amount} USDC</td>
                <td className="text-fg-2">
                  {job.arbitration ? `ruled ${job.arbitration.ruling.sellerAwardBps / 100}% to the seller` : job.flow === 'refund' ? 'refunded' : job.flow === 'open' ? 'open' : 'accepted'}
                </td>
              </tr>
            ))}
            {jobs.length === 0 ? (
              <tr>
                <td colSpan={4} className="text-fg-3">
                  No jobs on record for this account.
                </td>
              </tr>
            ) : null}
          </tbody>
        </TablePanel>
      </Body>
    </>
  );
}
