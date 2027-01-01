import Link from 'next/link';
import type { Metadata } from 'next';

import { BandVisual } from '@/components/home/visuals';
import { Icon } from '@/components/icons';
import { ReceiptCard } from '@/components/receipt-card';
import { Body, Panel } from '@/components/records';
import { SegTabs, type TabItem } from '@/components/tabs';
import { Bubble, Chip, Hash, KeyValue, Notice, PageHero, PanelHead, Ring, Rows, Section, SectionHead } from '@/components/ui';
import { heading, prettyJson } from '@/lib/format';
import { getCase, getJob } from '@/lib/store';
import type { EvidenceBundle } from '@/lib/types';
import { actorLabel } from '@/lib/view';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: `Case #${id}` };
}

const artifactList = (artifacts: EvidenceBundle['artifacts']) =>
  artifacts.length === 0 ? 'none declared' : artifacts.map((a) => `${a.label}${a.contentHash ? ' (hashed)' : ''}`).join(', ');

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const jobId = Number(id);
  const data = Number.isInteger(jobId) && jobId > 0 ? await getJob(jobId) : null;
  const evidenceCase = data ? getCase(jobId) : null;
  if (!data || !evidenceCase) {
    return (
      <PageHero
        kicker="Case file"
        title="No dispute case"
        accent={`for job #${id}.`}
        actions={
          <Link href="/cases" className="btn btn-ref">
            All cases
          </Link>
        }
      >
        Only disputed jobs leave a case file. This one has none on record.
      </PageHero>
    );
  }
  const { receipt: job, snapshot } = data;
  const arbitration = job.arbitration;
  const { terms, bundle, response } = evidenceCase;

  const files: TabItem[] = [
    { id: 'terms', label: 'Terms', icon: 'file', panel: <pre className="code h-[420px] overflow-auto !rounded-none !border-0">{prettyJson(terms)}</pre> },
    { id: 'evidence', label: "Buyer's bundle", icon: 'quote', panel: <pre className="code h-[420px] overflow-auto !rounded-none !border-0">{prettyJson(bundle)}</pre> },
  ];
  if (response) {
    files.push({ id: 'answer', label: "Seller's answer", icon: 'truck', panel: <pre className="code h-[420px] overflow-auto !rounded-none !border-0">{prettyJson(response)}</pre> });
  }

  return (
    <>
      <PageHero
        kicker={`Case file · job ${job.jobId}`}
        title={heading(terms.title)}
        actions={
          <>
            <Link href={`/proof/${job.jobId}`} className="btn btn-ref">
              Shareable receipt
            </Link>
            <Link href={`/explorer/${job.jobId}`} className="btn">
              Job workspace
            </Link>
          </>
        }
        aside={
          arbitration ? (
            <div className="stage">
              <div className="stage-in flex flex-col items-center gap-6 p-[clamp(20px,2.4vw,32px)]">
                <Ring value={arbitration.ruling.sellerAwardBps / 10_000} size={168}>
                  <span className="grad text-[38px] font-semibold tracking-[-0.04em]">{arbitration.ruling.sellerAwardBps / 100}%</span>
                </Ring>
                <div className="grid w-full grid-cols-2 gap-3 text-center">
                  <div className="rounded-2xl border border-pip-dim bg-panel px-3 py-3.5">
                    <p className="text-[13px] text-fg-3">{actorLabel(snapshot, job.buyer)} offered</p>
                    <p className="mt-0.5 text-[20px] font-semibold tracking-[-0.02em] text-pip num">{arbitration.ruling.offers.lowBps} bps</p>
                  </div>
                  <div className="rounded-2xl border border-bolt-dim bg-panel px-3 py-3.5">
                    <p className="text-[13px] text-fg-3">{actorLabel(snapshot, job.seller)} asked</p>
                    <p className="mt-0.5 text-[20px] font-semibold tracking-[-0.02em] text-bolt num">{arbitration.ruling.offers.highBps} bps</p>
                  </div>
                </div>
              </div>
            </div>
          ) : undefined
        }
      >
        The claim, the answer and the checks behind this ruling. Every file here hashes to a pin the contract holds.
      </PageHero>

      <Body>
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel>
            <PanelHead icon="quote" tone="pip" title="The buyer's claim">
              <Chip tone="pip">{actorLabel(snapshot, job.buyer)}</Chip>
            </PanelHead>
            <Bubble tone="pip">{bundle.claim}</Bubble>
            <Rows className="mt-auto">
              <KeyValue label="Dispute hash">
                <Hash value={job.disputeHash ?? ''} head={12} tail={6} />
              </KeyValue>
              <KeyValue label="Deliverable hash">
                <Hash value={bundle.deliverableHash} head={12} tail={6} />
              </KeyValue>
              <KeyValue label="Artifacts">{artifactList(bundle.artifacts)}</KeyValue>
              <KeyValue label="Submitted">{bundle.submittedAt}</KeyValue>
            </Rows>
          </Panel>
          <Panel>
            <PanelHead icon="quote" tone="bolt" title="The seller's answer">
              <Chip tone="bolt">{actorLabel(snapshot, job.seller)}</Chip>
            </PanelHead>
            {response ? (
              <>
                <Bubble tone="bolt">{response.statement}</Bubble>
                <Rows className="mt-auto">
                  <KeyValue label="Response hash">
                    <Hash value={job.responseHash ?? ''} head={12} tail={6} />
                  </KeyValue>
                  <KeyValue label="Answers dispute">
                    <Hash value={response.disputeHash} head={12} tail={6} />
                  </KeyValue>
                  <KeyValue label="Artifacts">{artifactList(response.artifacts)}</KeyValue>
                  <KeyValue label="Submitted">{response.submittedAt}</KeyValue>
                </Rows>
              </>
            ) : (
              <p className="text-[15px] text-fg-2">The seller did not respond; the response window ran out before the ruling.</p>
            )}
          </Panel>
        </div>

        <Panel>
          <PanelHead icon="scale" label="Rule analysis" title="How the checks became a ruling" />
          {arbitration ? (
            <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[1.1fr_1fr]">
              <ul className="flex flex-col divide-y divide-line">
                {arbitration.signals.criteria.map((c) => (
                  <li key={c.id} className="flex items-start gap-4 py-4 first:pt-0">
                    <span className={`node mt-0.5 ${c.passed ? 'node-ref' : ''}`}>
                      {c.passed ? <Icon name="check" className="h-3 w-3" /> : <span className={`h-[2px] w-2.5 rounded ${c.kind === 'check' ? 'bg-pip' : 'bg-fg-3'}`} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px]">{c.text}</p>
                      <p className="mt-1 text-[13.5px] text-fg-3">{c.evidence}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <Chip tone={c.kind === 'check' ? 'ref' : 'plain'}>{c.check ?? c.kind}</Chip>
                      <span className="text-[13px] text-fg-3 num">
                        <span className={c.passed ? 'text-ref' : 'text-pip'}>{c.kind === 'check' ? (c.passed ? 'met' : c.credit?.toFixed(2)) : 'open'}</span> · weight{' '}
                        {c.weight}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="flex min-w-0 flex-col gap-6">
                <BandVisual job={job} />
                <Rows>
                  <KeyValue label="Band">
                    {arbitration.band.lowBps}–{arbitration.band.highBps} bps, centre{' '}
                    {arbitration.band.center ?? Math.round((arbitration.band.lowBps + arbitration.band.highBps) / 2)}
                  </KeyValue>
                  <KeyValue label="Bounded band">
                    {arbitration.boundedBand.lowBps}–{arbitration.boundedBand.highBps} bps · ruling {arbitration.ruling.sellerAwardBps} bps
                    {arbitration.clamped ? ' (clamped)' : ''}
                  </KeyValue>
                  <KeyValue label="Verdict digest">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Hash value={arbitration.digest} head={12} tail={6} />
                      <span className={`text-[13.5px] ${arbitration.certified ? 'text-ref' : 'text-fail'}`}>
                        {arbitration.certified ? 'matches the contract' : 'does not match the contract'}
                      </span>
                    </span>
                  </KeyValue>
                </Rows>
              </div>
              <p className="border-t border-line pt-6 text-[15.5px] leading-relaxed text-fg-2 lg:col-span-2">{arbitration.ruling.rationale}</p>
            </div>
          ) : (
            <p className="text-[15px] text-fg-2">No ruling on record for this job.</p>
          )}
        </Panel>
        {arbitration && arbitration.flags.length > 0 ? (
          <Notice tone="pip">
            <ul className="flex flex-col gap-1">
              {arbitration.flags.map((flag) => (
                <li key={flag}>{flag}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
      </Body>

      {arbitration ? (
        <Section className="flex flex-col gap-9">
          <SectionHead title="The money," accent="as the contract paid it." />
          <ReceiptCard job={job} />
        </Section>
      ) : null}

      <Section className="flex flex-col gap-9">
        <SectionHead title="The files" accent="behind the hashes.">
          Hash any of these as canonical JSON with SHA-256 and you get the pin on chain. The terms hash is{' '}
          <Hash value={job.termsHash} head={12} tail={6} />
          {bundle.termsHash === job.termsHash ? ', and the evidence bundle names the same one.' : '. The evidence bundle names a different one.'}
        </SectionHead>
        <SegTabs items={files} label="Case files" align="start" framed />
      </Section>
    </>
  );
}
