import Link from 'next/link';

import { snapshotSafe } from '@/lib/view';
import { dateTime } from '@/lib/format';

import { Chip, Eyebrow, Hash, Notice } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default function CasesPage() {
  const snapshot = snapshotSafe();
  if (!snapshot) {
    return (
      <div className="wrap py-16">
        <Notice tone="pip">No snapshot on record. Run the demo in engine/ to write one.</Notice>
      </div>
    );
  }
  const disputed = snapshot.jobs.filter((job) => job.flow === 'dispute');

  return (
    <div className="wrap flex flex-col gap-10 py-10">
      <header className="flex flex-col gap-3">
        <Eyebrow tone="ref">Dispute cases</Eyebrow>
        <h1 className="h2">The dispute corpus: evidence in, ruling out.</h1>
        <p className="lede">
          Every dispute leaves three canonical files — the terms both sides agreed to, the buyer&apos;s evidence bundle, and
          the seller&apos;s answer. Their SHA-256 hashes are pinned on chain, so anyone can re-derive the ruling from these
          files alone.
        </p>
      </header>

      <section className="grid gap-px bg-line hairline md:grid-cols-2">
        {disputed.map((job) => {
          const arbitration = job.arbitration;
          return (
            <article key={job.jobId} className="flex flex-col gap-4 bg-ink p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone="ref">case #{job.jobId}</Chip>
                <Chip>{job.flow}</Chip>
              </div>
              <h2 className="text-[22px] font-light tracking-tight">
                <Link href={`/cases/${job.jobId}`} className="hover:text-ref">
                  {job.title}
                </Link>
              </h2>
              <p className="text-[14px] leading-relaxed text-fg-2">{job.claim}</p>
              <dl className="flex flex-col gap-1.5 text-[12.5px]">
                <div className="flex items-center gap-2">
                  <dt className="label w-28">disputeHash</dt>
                  <dd>
                    <Hash value={job.disputeHash ?? ''} head={12} tail={6} />
                  </dd>
                </div>
                <div className="flex items-center gap-2">
                  <dt className="label w-28">responseHash</dt>
                  <dd>
                    <Hash value={job.responseHash ?? ''} head={12} tail={6} />
                  </dd>
                </div>
                <div className="flex items-center gap-2">
                  <dt className="label w-28">ruling</dt>
                  <dd className="text-ref">
                    {arbitration ? `${arbitration.ruling.sellerAwardBps} bps · band ${arbitration.band.lowBps}–${arbitration.band.highBps} · offers ${arbitration.ruling.offers.lowBps}–${arbitration.ruling.offers.highBps}` : 'pending'}
                  </dd>
                </div>
              </dl>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-2">
                <span className="text-[12px] text-fg-3">{dateTime(job.createdAt)}</span>
                <Link href={`/cases/${job.jobId}`} className="btn btn-ref">
                  Open the case file
                </Link>
              </div>
            </article>
          );
        })}
        {disputed.length === 0 ? (
          <div className="bg-ink p-6 text-fg-3">No disputes on record yet.</div>
        ) : null}
      </section>

      <section className="panel p-5">
        <Eyebrow>How a case is checked</Eyebrow>
        <ol className="mt-3 flex flex-col gap-2 text-[14px] text-fg-2">
          <li>1. Hash the terms file with SHA-256 over canonical JSON. It must equal the job&apos;s termsHash.</li>
          <li>2. Hash the buyer&apos;s bundle the same way. It must equal the disputeHash pinned when the dispute opened.</li>
          <li>3. Hash the seller&apos;s answer. It must equal the responseHash pinned in respond. If it never responded, the window had to run out first.</li>
          <li>4. Run every agreed check on the delivered bytes. Verified credit and open weight give the band; the parties&apos; offers narrow it; the centre is the ruling.</li>
          <li>5. Recompute the verdict digest. It must equal the contract&apos;s verdict_digest for the same fields.</li>
        </ol>
      </section>
    </div>
  );
}
