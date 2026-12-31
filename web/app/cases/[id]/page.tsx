import Link from 'next/link';
import type { Metadata } from 'next';

import { ReceiptCard } from '@/components/receipt-card';
import { Chip, Eyebrow, Hash, KeyValue, Notice } from '@/components/ui';
import { amount, prettyJson } from '@/lib/format';
import { getCase, getJob } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: `Case #${id}` };
}

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const jobId = Number(id);
  const data = Number.isInteger(jobId) && jobId > 0 ? getJob(jobId) : null;
  const evidenceCase = data ? getCase(jobId) : null;
  if (!data || !evidenceCase) {
    return (
      <div className="wrap py-16">
        <Notice tone="pip">No dispute case on record for job #{id}.</Notice>
        <Link href="/cases" className="btn mt-4">
          All cases
        </Link>
      </div>
    );
  }
  const { receipt: job } = data;
  const arbitration = job.arbitration;
  const { terms, bundle, response } = evidenceCase;

  return (
    <div className="wrap flex flex-col gap-10 py-10">
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Eyebrow tone="ref">Case file · job {job.jobId}</Eyebrow>
          <Chip>{job.flow}</Chip>
          <Chip tone="pip">buyer offer {arbitration ? `${arbitration.ruling.offers.lowBps} bps` : '—'}</Chip>
          <Chip tone="bolt">seller ask {arbitration ? `${arbitration.ruling.offers.highBps} bps` : '—'}</Chip>
        </div>
        <h1 className="display text-[clamp(30px,4.4vw,56px)]">{terms.title}</h1>
        <div className="flex flex-wrap gap-2">
          <Link href={`/explorer/${job.jobId}`} className="btn">
            Job workspace
          </Link>
          <Link href={`/proof/${job.jobId}`} className="btn btn-ref">
            Shareable receipt
          </Link>
        </div>
      </header>

      <section className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <div className="panel p-5">
          <Eyebrow>Terms (canonical JSON)</Eyebrow>
          <div className="mt-3 flex items-center gap-2">
            <span className="label">termsHash</span>
            <Hash value={job.termsHash} head={12} tail={6} />
            {bundle.termsHash === job.termsHash ? <Chip tone="ref">matches bundle pin</Chip> : <Chip tone="fail">bundle names another hash</Chip>}
          </div>
          <pre className="code mt-3 max-h-[360px] overflow-auto text-[11.5px]">{prettyJson(terms)}</pre>
        </div>
        <div className="panel p-5">
          <Eyebrow>Buyer&apos;s evidence bundle</Eyebrow>
          <div className="mt-3 flex items-center gap-2">
            <span className="label">disputeHash</span>
            <Hash value={job.disputeHash ?? bundle.termsHash} head={12} tail={6} />
          </div>
          <p className="mt-3 text-[14px] leading-relaxed text-fg-2">
            <span className="label mr-2">claim</span>
            {bundle.claim}
          </p>
          <dl className="mt-3 flex flex-col gap-2">
            <KeyValue label="submitted">{bundle.submittedAt}</KeyValue>
            <KeyValue label="deliverable hash">
              <Hash value={bundle.deliverableHash} head={12} tail={6} />
            </KeyValue>
            <KeyValue label="artifacts">
              {bundle.artifacts.length === 0
                ? 'none declared'
                : bundle.artifacts.map((a) => `${a.label}${a.contentHash ? ' (hashed)' : ''}`).join(', ')}
            </KeyValue>
          </dl>
          {bundle.deliverable.content ? (
            <pre className="code mt-3 max-h-[220px] overflow-auto text-[11.5px]">{bundle.deliverable.content}</pre>
          ) : null}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <div className="panel p-5">
          <Eyebrow tone="bolt">Seller&apos;s answer</Eyebrow>
          {response ? (
            <>
              <div className="mt-3 flex items-center gap-2">
                <span className="label">responseHash</span>
                <Hash value={job.responseHash ?? ''} head={12} tail={6} />
              </div>
              <p className="mt-3 text-[14px] leading-relaxed text-fg-2">
                <span className="label mr-2">statement</span>
                {response.statement}
              </p>
              <dl className="mt-3 flex flex-col gap-2">
                <KeyValue label="submitted">{response.submittedAt}</KeyValue>
                <KeyValue label="answers dispute">
                  <Hash value={response.disputeHash} head={12} tail={6} />
                </KeyValue>
                <KeyValue label="artifacts">
                  {response.artifacts.length === 0
                    ? 'none declared'
                    : response.artifacts.map((a) => `${a.label}${a.contentHash ? ' (hashed)' : ''}`).join(', ')}
                </KeyValue>
              </dl>
            </>
          ) : (
            <p className="mt-3 text-[14px] text-fg-2">The seller did not respond; the response window ran out before the ruling.</p>
          )}
        </div>
        <div className="panel p-5">
          <Eyebrow tone="ref">Rule analysis</Eyebrow>
          {arbitration ? (
            <>
              <div className="mt-3 flex flex-col gap-2">
                {arbitration.signals.criteria.map((c) => (
                  <div key={c.id} className="panel-sunk px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-fg-3">{c.id}</span>
                      <span className="flex-1 text-[13.5px] text-fg-2">{c.text}</span>
                      <Chip tone={c.kind === 'check' ? 'ref' : 'plain'}>{c.check ?? c.kind}</Chip>
                      <span className="font-mono text-[12px] text-fg-3">w {c.weight}</span>
                      <span className={`font-mono text-[12px] ${c.passed ? 'text-ref' : 'text-pip'}`}>
                        {c.kind === 'check' ? (c.passed ? 'met' : c.credit?.toFixed(2)) : 'open'}
                      </span>
                    </div>
                    <p className="mt-1 text-[12.5px] text-fg-3">{c.evidence}</p>
                  </div>
                ))}
              </div>
              <dl className="mt-4 flex flex-col gap-2">
                <KeyValue label="band">
                  {arbitration.band.lowBps}–{arbitration.band.highBps} bps (centre {arbitration.band.center ?? Math.round((arbitration.band.lowBps + arbitration.band.highBps) / 2)})
                </KeyValue>
                <KeyValue label="offers">
                  {arbitration.ruling.offers.lowBps}–{arbitration.ruling.offers.highBps} bps
                </KeyValue>
                <KeyValue label="bounded band">
                  {arbitration.boundedBand.lowBps}–{arbitration.boundedBand.highBps} bps · ruling {arbitration.ruling.sellerAwardBps} bps
                  {arbitration.clamped ? ' (clamped)' : ''}
                </KeyValue>
                <KeyValue label="digest">
                  <Hash value={arbitration.digest} kind="plain" head={12} tail={6} />{' '}
                  <span className={arbitration.certified ? 'text-ref' : 'text-fail'}>
                    {arbitration.certified ? '== contract verdict_digest' : '!= contract verdict_digest'}
                  </span>
                </KeyValue>
              </dl>
              <p className="mt-3 text-[13.5px] leading-relaxed text-fg-2">{arbitration.ruling.rationale}</p>
              {arbitration.flags.length > 0 ? (
                <div className="mt-3">
                  <Notice tone="pip">
                    <ul className="flex list-disc flex-col gap-1 pl-4">
                      {arbitration.flags.map((flag) => (
                        <li key={flag}>{flag}</li>
                      ))}
                    </ul>
                  </Notice>
                </div>
              ) : null}
            </>
          ) : (
            <p className="mt-3 text-[14px] text-fg-2">No ruling on record for this job.</p>
          )}
        </div>
      </section>

      {arbitration ? (
        <section className="grid gap-6 lg:grid-cols-[1fr_1fr]">
          <div className="flex flex-col gap-4">
            <Eyebrow>The money</Eyebrow>
            <ReceiptCard job={job} />
          </div>
          <div className="panel p-5">
            <Eyebrow>Settlement preview, as the contract computes it</Eyebrow>
            <dl className="mt-3 flex flex-col gap-2">
              <KeyValue label="escrowed">{amount(arbitration.money.amount)} USDC</KeyValue>
              <KeyValue label="dispute bond">{amount(arbitration.money.bond)} USDC</KeyValue>
              <KeyValue label="arbitration fee">
                {amount(arbitration.money.arbitrationFee)} USDC ({arbitration.money.arbitrationFeeBps} bps, floor applied)
              </KeyValue>
              <KeyValue label="to seller">{amount(arbitration.money.sellerAmount)} USDC</KeyValue>
              <KeyValue label="to buyer">{amount(arbitration.money.buyerAmount)} USDC</KeyValue>
              <KeyValue label="bond to seller">{amount(arbitration.money.bondToSeller)} USDC</KeyValue>
              <KeyValue label="notes">
                <ul className="flex list-disc flex-col gap-1 pl-4">
                  {arbitration.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </KeyValue>
            </dl>
          </div>
        </section>
      ) : null}

      <details className="panel p-5">
        <summary className="label cursor-pointer">Raw case JSON</summary>
        <pre className="code mt-3 max-h-[420px] overflow-auto text-[11.5px]">{prettyJson(evidenceCase)}</pre>
      </details>
    </div>
  );
}
