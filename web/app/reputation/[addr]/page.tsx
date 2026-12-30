import Link from 'next/link';
import type { Metadata } from 'next';

import { Chip, Eyebrow, Hash, Notice, Stat } from '@/components/ui';
import { amount } from '@/lib/format';
import { jobsFor, roleFor, snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ addr: string }> }): Promise<Metadata> {
  const { addr } = await params;
  const snapshot = snapshotSafe();
  const role = snapshot ? roleFor(snapshot, addr) : null;
  return { title: role ? `Reputation · ${role.name}` : 'Reputation' };
}

export default async function ReputationPage({ params }: { params: Promise<{ addr: string }> }) {
  const { addr } = await params;
  const snapshot = snapshotSafe();
  if (!snapshot) {
    return (
      <div className="wrap py-16">
        <Notice tone="pip">No snapshot on record. Run the demo in engine/ to write one.</Notice>
      </div>
    );
  }
  const role = roleFor(snapshot, addr);
  const jobs = jobsFor(snapshot, addr);
  const asBuyer = jobs.filter((job) => job.buyer === addr);
  const asSeller = jobs.filter((job) => job.seller === addr);
  const asArbiter = jobs.filter((job) => job.arbiter === addr && job.arbitration !== undefined);

  const buyerVolume = asBuyer.filter((job) => job.state === 'Settled').reduce((sum, job) => sum + BigInt(job.amountUnits), 0n);
  const buyerDisputes = asBuyer.filter((job) => job.flow === 'dispute').length;
  const buyerRefunds = asBuyer.filter((job) => job.flow === 'refund').length;

  const sellerRuled = asSeller.filter((job) => job.arbitration !== undefined);
  const sellerVolume = asSeller.filter((job) => job.state === 'Settled').reduce((sum, job) => sum + BigInt(job.amountUnits), 0n);
  const avgAward = sellerRuled.length
    ? Math.round(sellerRuled.reduce((sum, job) => sum + (job.arbitration?.ruling.sellerAwardBps ?? 0), 0) / sellerRuled.length)
    : null;

  const arbiterAvg = asArbiter.length
    ? Math.round(asArbiter.reduce((sum, job) => sum + (job.arbitration?.ruling.sellerAwardBps ?? 0), 0) / asArbiter.length)
    : null;
  const arbiterClamped = asArbiter.filter((job) => job.arbitration?.clamped).length;

  return (
    <div className="wrap flex flex-col gap-10 py-10">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Eyebrow tone="ref">Reputation</Eyebrow>
          {role ? <Chip tone={role.key === 'buyer' ? 'pip' : role.key === 'seller' ? 'bolt' : role.key === 'arbiter' ? 'ref' : 'plain'}>{role.role}</Chip> : null}
        </div>
        <h1 className="display text-[clamp(30px,4.4vw,56px)]">{role ? role.name : 'Unlisted account'}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <Hash value={addr} kind="address" head={12} tail={8} />
          <Link href={`/agents/${addr}`} className="link text-[13px]">
            Agent page
          </Link>
        </div>
        <p className="lede">
          Reputation here is not a score someone awards. It is the settled record: how many jobs an account funded, delivered
          or ruled, how often a job ended in a dispute, and how close rulings landed to the midpoint. Every number below is
          recomputed from the jobs in the snapshot.
        </p>
      </header>

      <section className="grid grid-cols-2 gap-px bg-line hairline md:grid-cols-4">
        <div className="bg-panel">
          <Stat label="jobs" value={jobs.length} sub="as buyer, seller or arbiter" />
        </div>
        <div className="bg-panel">
          <Stat label="settled volume" value={`${amount(buyerVolume + sellerVolume)} USDC`} sub="jobs closed in this account's favour or under its funding" />
        </div>
        <div className="bg-panel">
          <Stat label="disputes" value={asBuyer.length ? `${buyerDisputes} of ${asBuyer.length}` : '0'} sub="buyer-side disputes opened" />
        </div>
        <div className="bg-panel">
          <Stat
            label="avg award"
            value={avgAward !== null ? `${(avgAward / 100).toFixed(1)}%` : arbiterAvg !== null ? `${(arbiterAvg / 100).toFixed(1)}%` : '—'}
            sub={avgAward !== null ? 'seller-side ruled disputes' : arbiterAvg !== null ? 'award the referee chose' : 'no ruled disputes'}
          />
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <div className="panel flex flex-col gap-3 p-5">
          <Eyebrow tone="pip">As buyer</Eyebrow>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
            <dt className="label self-center">jobs funded</dt>
            <dd className="font-mono num">{asBuyer.length}</dd>
            <dt className="label self-center">settled volume</dt>
            <dd className="font-mono num">{amount(buyerVolume)} USDC</dd>
            <dt className="label self-center">disputed</dt>
            <dd className="font-mono num">{buyerDisputes}</dd>
            <dt className="label self-center">refunded</dt>
            <dd className="font-mono num">{buyerRefunds} (missed deadlines)</dd>
          </dl>
          <p className="text-[12.5px] text-fg-3">A buyer that disputes every job pays a 5% bond each time; a weak claim returns less of it.</p>
        </div>
        <div className="panel flex flex-col gap-3 p-5">
          <Eyebrow tone="bolt">As seller</Eyebrow>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
            <dt className="label self-center">jobs won</dt>
            <dd className="font-mono num">{asSeller.length}</dd>
            <dt className="label self-center">settled volume</dt>
            <dd className="font-mono num">{amount(sellerVolume)} USDC</dd>
            <dt className="label self-center">ruled disputes</dt>
            <dd className="font-mono num">{sellerRuled.length}</dd>
            <dt className="label self-center">average award</dt>
            <dd className="font-mono num">{avgAward !== null ? `${(avgAward / 100).toFixed(2)}%` : '—'}</dd>
            <dt className="label self-center">missed deadlines</dt>
            <dd className="font-mono num">{buyerRefunds && asSeller.length ? asSeller.filter((job) => job.flow === 'refund').length : 0}</dd>
          </dl>
          <p className="text-[12.5px] text-fg-3">A seller that misses its deadline is refunded against, and its record shows it.</p>
        </div>
        <div className="panel flex flex-col gap-3 p-5">
          <Eyebrow tone="ref">As arbiter</Eyebrow>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
            <dt className="label self-center">jobs assigned</dt>
            <dd className="font-mono num">{jobs.filter((job) => job.arbiter === addr).length}</dd>
            <dt className="label self-center">rulings issued</dt>
            <dd className="font-mono num">{asArbiter.length}</dd>
            <dt className="label self-center">clamped rulings</dt>
            <dd className="font-mono num">{arbiterClamped}</dd>
            <dt className="label self-center">digest certified</dt>
            <dd className="font-mono num">{asArbiter.filter((job) => job.arbitration?.certified).length} of {asArbiter.length}</dd>
          </dl>
          <p className="text-[12.5px] text-fg-3">A ruling that falls outside the parties&apos; offers never settles. The clamp count is how often the band held the centre.</p>
        </div>
      </section>

      <section className="panel overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>job</th>
              <th>as</th>
              <th>amount</th>
              <th>outcome</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.jobId}>
                <td>
                  <Link href={`/explorer/${job.jobId}`} className="link">
                    #{job.jobId} {job.title}
                  </Link>
                </td>
                <td>{job.buyer === addr ? 'buyer' : job.seller === addr ? 'seller' : 'arbiter'}</td>
                <td className="font-mono num">{job.amount} USDC</td>
                <td className="text-fg-2">
                  {job.arbitration ? `ruled ${job.arbitration.ruling.sellerAwardBps / 100}% to the seller` : job.flow === 'refund' ? 'refunded' : 'accepted'}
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
        </table>
      </section>
    </div>
  );
}
