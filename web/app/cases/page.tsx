import Link from 'next/link';

import { Icon } from '@/components/icons';
import { Body } from '@/components/records';
import { Reveal } from '@/components/reveal';
import { Bubble, Chip, Hash, KeyValue, NoSnapshot, PageHero, Ring, Rows, Section, SectionHead } from '@/components/ui';
import { dateTime, heading } from '@/lib/format';
import { snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Dispute cases',
  description: 'The recorded disputes: the terms, the evidence, the answer and the rule arithmetic.',
};

const CHECKING: [string, string][] = [
  ['Hash the terms', 'Hash the terms file with SHA-256 over canonical JSON. It must equal the job\'s termsHash.'],
  ['Hash the evidence', 'Hash the buyer\'s bundle the same way. It must equal the disputeHash pinned when the dispute opened.'],
  ['Hash the answer', 'Hash the seller\'s answer. It must equal the responseHash pinned in respond. If it never responded, the window had to run out first.'],
  ['Run the checks', 'Run every agreed check on the delivered bytes. Verified credit and open weight give the band; the parties\' offers narrow it; the centre is the ruling.'],
  ['Compare the digest', 'Recompute the verdict digest. It must equal the contract\'s verdict_digest for the same fields.'],
];

export default async function CasesPage() {
  const snapshot = await snapshotSafe();
  if (!snapshot) return <NoSnapshot />;
  const disputed = snapshot.jobs.filter((job) => job.flow === 'dispute');

  return (
    <>
      <PageHero kicker="Dispute cases" title="The dispute corpus:" accent="evidence in, ruling out.">
        Every dispute leaves three canonical files: the terms both sides agreed to, the buyer&apos;s evidence bundle, and the
        seller&apos;s answer. Their SHA-256 hashes are pinned on chain, so anyone can re-derive the ruling from these files alone.
      </PageHero>

      <Body>
        <div className="grid gap-5 lg:grid-cols-2">
          {disputed.map((job) => {
            const arbitration = job.arbitration;
            return (
              <article key={job.jobId} className="panel flex min-w-0 flex-col gap-5 p-[clamp(18px,2.2vw,28px)]">
                <div className="flex items-start justify-between gap-5">
                  <div className="flex min-w-0 flex-col gap-3">
                    <span className="flex flex-wrap items-center gap-2">
                      <Chip tone="ref">case #{job.jobId}</Chip>
                      <span className="text-[13px] text-fg-3">{dateTime(job.createdAt)}</span>
                    </span>
                    <h2 className="text-[clamp(20px,2vw,26px)] font-semibold leading-tight tracking-[-0.025em]">
                      <Link href={`/cases/${job.jobId}`} className="hover:text-ref">
                        {heading(job.title)}
                      </Link>
                    </h2>
                  </div>
                  {arbitration ? (
                    <Ring value={arbitration.ruling.sellerAwardBps / 10_000} size={78}>
                      <span className="text-[15px]">{arbitration.ruling.sellerAwardBps / 100}%</span>
                    </Ring>
                  ) : null}
                </div>
                <Bubble tone="pip">{job.claim}</Bubble>
                <Rows>
                  <KeyValue label="Dispute hash">
                    <Hash value={job.disputeHash ?? ''} head={12} tail={6} />
                  </KeyValue>
                  <KeyValue label="Response hash">
                    <Hash value={job.responseHash ?? ''} head={12} tail={6} />
                  </KeyValue>
                  <KeyValue label="Ruling">
                    {arbitration ? (
                      <>
                        <span className="font-medium text-ref">{arbitration.ruling.sellerAwardBps} bps</span>
                        <span className="text-fg-3">
                          {' '}
                          · band {arbitration.band.lowBps}–{arbitration.band.highBps} · offers {arbitration.ruling.offers.lowBps}–{arbitration.ruling.offers.highBps}
                        </span>
                      </>
                    ) : (
                      'pending'
                    )}
                  </KeyValue>
                </Rows>
                <Link href={`/cases/${job.jobId}`} className="btn btn-ref mt-auto self-start">
                  Open the case file
                </Link>
              </article>
            );
          })}
          {disputed.length === 0 ? <div className="panel p-6 text-fg-3">No disputes on record yet.</div> : null}
        </div>
      </Body>

      <Section className="flex flex-col gap-9">
        <SectionHead title="Check a case" accent="without trusting us." />
        <Reveal className="mesh md:grid-cols-2 lg:grid-cols-5">
          {CHECKING.map(([title, body], index) => (
            <div key={title} className="flex flex-col gap-3 p-6">
              <span className="flex items-center justify-between">
                <span className="font-mono text-[13px] text-ref">{String(index + 1).padStart(2, '0')}</span>
                <Icon name={index < 3 ? 'hash' : index === 3 ? 'list' : 'check'} className="h-[17px] w-[17px] text-fg-3" />
              </span>
              <h3 className="h3 !text-[18px]">{title}</h3>
              <p className="text-[14.5px] leading-relaxed text-fg-2">{body}</p>
            </div>
          ))}
        </Reveal>
      </Section>
    </>
  );
}
