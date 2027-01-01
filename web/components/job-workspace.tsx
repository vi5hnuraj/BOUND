import Link from 'next/link';
import { notFound } from 'next/navigation';

import { dateTime, exact, heading, pct, prettyJson, when } from '@/lib/format';
import type { Receipt, Snapshot } from '@/lib/types';
import { actorLabel, getJobSafe, pastDeadline } from '@/lib/view';

import { BandVisual } from './home/visuals';
import { Icon } from './icons';
import { ReceiptCard } from './receipt-card';
import { Body, Panel, RawJson, StepItem, TablePanel } from './records';
import { Bubble, Chip, Hash, KeyValue, Notice, PageHero, PanelHead, Ring, Rows, Section, SectionHead, StateChip } from './ui';

/// Who paid whom, on the right of the opening card.
function DealCard({ job, snapshot }: { job: Receipt; snapshot: Snapshot }) {
  const award = job.arbitration?.ruling.sellerAwardBps;
  const { seller, buyer } = job.withdrawals;
  return (
    <div className="stage">
      <div className="stage-in p-[clamp(18px,2vw,26px)]">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[14px] text-fg-3">Put into escrow</p>
            <p className="mt-0.5 text-[clamp(32px,3.2vw,42px)] font-semibold leading-tight tracking-[-0.04em] num">
              {job.amount} <span className="text-[0.45em] font-medium tracking-normal text-fg-3">USDC</span>
            </p>
          </div>
          {award !== undefined ? (
            <Ring value={award / 10_000} size={82}>
              <span className="text-[16px]">{award / 100}%</span>
            </Ring>
          ) : (
            <StateChip state={job.state} />
          )}
        </div>
        <div className="my-5 flex items-center gap-3">
          <Chip tone="pip">buyer · {actorLabel(snapshot, job.buyer)}</Chip>
          <span className="h-px flex-1 bg-line-2" />
          <Icon name="arrow" className="h-4 w-4 text-fg-3" />
          <span className="h-px flex-1 bg-line-2" />
          <Chip tone="bolt">seller · {actorLabel(snapshot, job.seller)}</Chip>
        </div>
        <Rows className="border-t border-line">
          {seller ? (
            <KeyValue label="Seller withdrew">
              <span className="font-medium text-bolt">{exact(seller)} USDC</span>
            </KeyValue>
          ) : null}
          {buyer ? (
            <KeyValue label="Buyer withdrew">
              <span className="font-medium text-pip">{exact(buyer)} USDC</span>
            </KeyValue>
          ) : null}
          {job.arbitration ? <KeyValue label="Arbitration fee">{exact(job.arbitration.money.arbitrationFee)} USDC</KeyValue> : null}
          <KeyValue label="Opened">{dateTime(job.createdAt)}</KeyValue>
        </Rows>
      </div>
    </div>
  );
}

/// Full workspace for one job: the timeline of on-chain steps, the agreed
/// terms, the evidence, and (for a dispute) the ruling and its arithmetic. The
/// proof page opens with the receipt; the others close with it.
export async function JobWorkspace({ jobId, receiptFirst = false }: { jobId: number; receiptFirst?: boolean }) {
  const data = await getJobSafe(jobId);
  if (!data) notFound();
  const { receipt: job, snapshot } = data;
  const arbitration = job.arbitration;
  const offers = arbitration?.ruling.offers;

  return (
    <>
      <PageHero
        kicker={receiptFirst ? `Proof · job ${job.jobId}` : `Job ${job.jobId}`}
        title={heading(job.title)}
        meta={
          <>
            <StateChip state={job.state} />
            <Chip>{job.flow}</Chip>
          </>
        }
        actions={
          <>
            {arbitration ? (
              <>
                {receiptFirst ? null : (
                  <Link href={`/proof/${job.jobId}`} className="btn btn-ref">
                    Shareable receipt
                  </Link>
                )}
                <Link href={`/cases/${job.jobId}`} className="btn">
                  Dispute case file
                </Link>
              </>
            ) : null}
            <Link href="/explorer" className="btn">
              All jobs
            </Link>
          </>
        }
        aside={<DealCard job={job} snapshot={snapshot} />}
      >
        Every step below is a transaction on Stellar Testnet; the hashes are the pins the contract holds.
      </PageHero>

      <Body>
        {receiptFirst ? <ReceiptCard job={job} /> : null}
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_1.1fr]">
          <Panel className="lg:sticky lg:top-24">
            <PanelHead icon="activity" label="Timeline" title={`${job.steps.length} steps on chain`} />
            <ol className="thread">
              {job.steps.map((step, index) => (
                <StepItem key={`${step.step}-${step.tx}`} step={step} last={index === job.steps.length - 1} />
              ))}
            </ol>
          </Panel>

          <div className="flex min-w-0 flex-col gap-5">
            <Panel>
              <PanelHead icon="file" label="Agreed terms" title="What the seller had to deliver" />
              <p className="text-[15.5px] leading-relaxed text-fg-2">{job.terms.deliverableSpec}</p>
              <ul className="flex flex-col overflow-hidden rounded-2xl border border-line bg-ink-2">
                {job.terms.acceptanceCriteria.map((raw, index) => {
                  const criterion = raw as { id?: string; text?: string; weight?: number; check?: { type?: string } } | string;
                  const id = typeof criterion === 'string' ? `c${index + 1}` : (criterion.id ?? `c${index + 1}`);
                  const text = typeof criterion === 'string' ? criterion : (criterion.text ?? '');
                  const weight = typeof criterion === 'string' ? 1 : (criterion.weight ?? 1);
                  const check = typeof criterion === 'string' ? undefined : criterion.check?.type;
                  return (
                    <li key={id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3.5 last:border-b-0">
                      <span className="min-w-[60%] flex-1 text-[14.5px]">{text}</span>
                      <Chip tone={check ? 'ref' : 'plain'}>{check ?? 'no check'}</Chip>
                      <span className="text-[13.5px] text-fg-3 num">weight {weight}</span>
                    </li>
                  );
                })}
              </ul>
              <Rows>
                <KeyValue label="Terms hash">
                  <Hash value={job.termsHash} head={10} tail={6} />
                </KeyValue>
                <KeyValue label="Buyer">
                  <Hash value={job.buyer} kind="address" />
                </KeyValue>
                <KeyValue label="Seller">
                  <Hash value={job.seller} kind="address" />
                </KeyValue>
                <KeyValue label="Arbiter">
                  <Hash value={job.arbiter} kind="address" />
                </KeyValue>
                {job.deliveryDeadline ? <KeyValue label="Deadline">{when(job.deliveryDeadline)}</KeyValue> : null}
              </Rows>
            </Panel>

            {job.deliverable ? (
              <Panel>
                <PanelHead icon="truck" tone="bolt" title="Delivered work">
                  <Hash value={job.deliverable.hash} head={10} tail={6} />
                </PanelHead>
                <pre className="code max-h-72 overflow-auto">{job.deliverable.text}</pre>
              </Panel>
            ) : null}

            {job.claim ? (
              <Panel>
                <PanelHead icon="quote" tone="pip" title="Buyer's claim">
                  {offers ? <Chip tone="pip">offered {pct(offers.lowBps)}</Chip> : null}
                </PanelHead>
                <Bubble tone="pip">{job.claim}</Bubble>
                {job.disputeHash ? (
                  <p className="flex flex-wrap items-center gap-2 text-[14px] text-fg-3">
                    Dispute hash <Hash value={job.disputeHash} head={10} tail={6} />
                  </p>
                ) : null}
              </Panel>
            ) : null}

            {job.statement ? (
              <Panel>
                <PanelHead icon="quote" tone="bolt" title="Seller's answer">
                  {offers ? <Chip tone="bolt">asked {pct(offers.highBps)}</Chip> : null}
                </PanelHead>
                <Bubble tone="bolt">{job.statement}</Bubble>
                {job.responseHash ? (
                  <p className="flex flex-wrap items-center gap-2 text-[14px] text-fg-3">
                    Response hash <Hash value={job.responseHash} head={10} tail={6} />
                  </p>
                ) : null}
              </Panel>
            ) : null}

            {arbitration ? null : (
              <Panel>
                <PanelHead icon="check" title="What happened" />
                <p className="text-[15.5px] leading-relaxed text-fg-2">
                  {job.flow === 'accept'
                    ? 'The seller delivered, the buyer accepted inside the review window, and the contract credited the seller the amount minus the platform fee. Payment is pulled, not pushed: the seller withdraws it in its own transaction.'
                    : job.flow === 'refund'
                      ? 'The seller missed the delivery deadline. Anyone can close the job after that deadline, and the contract refunds the full amount to the buyer.'
                      : pastDeadline(job)
                        ? 'The buyer funded this job and the delivery deadline has passed with nothing delivered on record. Anyone can close it now, and the contract refunds the full amount to the buyer.'
                        : job.flow === 'open'
                          ? 'The buyer funded this job and it is waiting on the seller. The amount sits in the escrow contract; nothing can move it until the seller delivers and the buyer accepts, a dispute is opened, or the delivery deadline passes.'
                          : 'The buyer disputed this job. No ruling is on record yet.'}
                </p>
                <Rows>
                  {Object.entries(job.withdrawals).map(([key, value]) => (
                    <KeyValue key={key} label={`${key.startsWith('seller') ? 'Seller' : 'Buyer'} ${key.endsWith('Tx') ? 'transaction' : 'withdrew'}`}>
                      {/^\d+$/.test(value) ? `${exact(value)} USDC` : <Hash value={value} kind="tx" head={12} tail={6} />}
                    </KeyValue>
                  ))}
                </Rows>
              </Panel>
            )}
          </div>
        </div>
        {arbitration ? null : <RawJson title="Raw receipt JSON">{prettyJson(job)}</RawJson>}
      </Body>

      {arbitration ? (
        <Section className="flex flex-col gap-5">
          <div className="mb-5">
            <SectionHead title={`${arbitration.ruling.sellerAwardBps} bps to the seller,`} accent="by rule.">
              Checked criteria earned {arbitration.signals.earnedWeight.toFixed(2)} of {arbitration.signals.totalWeight} weight.
              Weight no check could decide split at the midpoint, then the parties&apos; offers held the result inside{' '}
              {arbitration.ruling.offers.lowBps}–{arbitration.ruling.offers.highBps} bps.
            </SectionHead>
          </div>

          <TablePanel minWidth={820} head={<PanelHead icon="list" title="What the checks measured" />}>
            <thead>
              <tr>
                <th>Criterion</th>
                <th>Check</th>
                <th>Weight</th>
                <th>Credit</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {arbitration.signals.criteria.map((c) => (
                <tr key={c.id}>
                  <td className="text-[14.5px]">{c.text}</td>
                  <td>
                    <Chip tone={c.kind === 'check' ? 'ref' : 'plain'}>{c.check ?? c.kind}</Chip>
                  </td>
                  <td className="num">{c.weight}</td>
                  <td className="num">
                    {c.kind === 'check' ? (
                      <span className={`font-medium ${c.passed ? 'text-ref' : 'text-pip'}`}>{c.passed ? 'met' : c.credit?.toFixed(2)}</span>
                    ) : (
                      <span className="text-fg-3">open</span>
                    )}
                  </td>
                  <td className="text-fg-2">{c.evidence}</td>
                </tr>
              ))}
            </tbody>
          </TablePanel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel>
              <PanelHead icon="sliders" title="Band and guardrail" />
              <div className="px-1">
                <BandVisual job={job} />
              </div>
              <Rows className="mt-auto">
                <KeyValue label="Rule band">
                  {arbitration.band.lowBps}–{arbitration.band.highBps} bps · centre{' '}
                  {arbitration.band.center ?? Math.round((arbitration.band.lowBps + arbitration.band.highBps) / 2)}
                </KeyValue>
                <KeyValue label="Bounded band">
                  {arbitration.boundedBand.lowBps}–{arbitration.boundedBand.highBps} bps
                </KeyValue>
                <KeyValue label="Clamped">{arbitration.clamped ? 'yes' : 'no, the centre was already inside'}</KeyValue>
                <KeyValue label="Copy checked">
                  {arbitration.signals.scoredCopy} · seller {arbitration.signals.sellerResponded ? 'responded' : 'did not respond'}
                </KeyValue>
                <KeyValue label="Artifacts">
                  {arbitration.signals.artifactsVerifiable}/{arbitration.signals.artifactsDeclared} verify against themselves
                </KeyValue>
              </Rows>
            </Panel>
            <Panel>
              <PanelHead icon="scale" title="Rationale, committed by hash">
                <Hash value={arbitration.ruling.rationaleHash} head={8} tail={6} />
              </PanelHead>
              <p className="text-[15.5px] leading-relaxed text-fg-2">{arbitration.ruling.rationale}</p>
              <ul className="mt-auto flex flex-col gap-3 border-t border-line pt-5 text-[14.5px] text-fg-2">
                {arbitration.notes.map((note) => (
                  <li key={note} className="flex items-start gap-3">
                    <Icon name="check" className="mt-1 h-4 w-4 shrink-0 text-ref" />
                    {note}
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
          {arbitration.flags.length > 0 ? (
            <Notice tone="pip">
              <ul className="flex flex-col gap-1">
                {arbitration.flags.map((flag) => (
                  <li key={flag}>{flag}</li>
                ))}
              </ul>
            </Notice>
          ) : null}
          {receiptFirst ? null : <ReceiptCard job={job} />}
          <RawJson title="Raw receipt JSON">{prettyJson(job)}</RawJson>
        </Section>
      ) : null}
    </>
  );
}
