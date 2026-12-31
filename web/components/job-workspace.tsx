import Link from 'next/link';
import { notFound } from 'next/navigation';

import { actorLabel, getJobSafe } from '@/lib/view';
import { amount, dateTime, pct, prettyJson, shortHash, txUrl, when } from '@/lib/format';

import { ReceiptCard } from './receipt-card';
import { ActorChip, Chip, Eyebrow, Hash, KeyValue, Notice, StateChip } from './ui';

/// Full workspace for one job: the timeline of on-chain steps, the agreed
/// terms, the evidence, and (for a dispute) the ruling and its arithmetic.
export function JobWorkspace({ jobId }: { jobId: number }) {
  const data = getJobSafe(jobId);
  if (!data) notFound();
  const { receipt: job, snapshot } = data;
  const arbitration = job.arbitration;

  return (
    <div className="wrap flex flex-col gap-10 py-10">
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Eyebrow tone="ref">Job {job.jobId}</Eyebrow>
          <StateChip state={job.state} />
          <Chip>{job.flow}</Chip>
          <Chip tone="pip">buyer {actorLabel(snapshot, job.buyer)}</Chip>
          <Chip tone="bolt">seller {actorLabel(snapshot, job.seller)}</Chip>
        </div>
        <h1 className="display text-[clamp(30px,4.4vw,56px)]">{job.title}</h1>
        <p className="lede">
          {job.amount} USDC job, opened {dateTime(job.createdAt)}. Every step below is a transaction on Stellar Testnet; the
          hashes are the pins the contract holds.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/explorer" className="btn">
            All jobs
          </Link>
          {arbitration ? (
            <>
              <Link href={`/proof/${job.jobId}`} className="btn btn-ref">
                Shareable receipt
              </Link>
              <Link href={`/cases/${job.jobId}`} className="btn">
                Dispute case file
              </Link>
            </>
          ) : null}
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
        <section className="panel flex flex-col gap-4 p-5">
          <Eyebrow>Timeline</Eyebrow>
          <ol className="flex flex-col">
            {job.steps.map((step, index) => (
              <li key={`${step.step}-${step.tx}`} className="flex gap-4 border-b py-3 last:border-b-0 hairline">
                <span className="mt-0.5 w-6 shrink-0 font-mono text-[11px] text-fg-3">{String(index + 1).padStart(2, '0')}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <ActorChip actor={step.actor} />
                    <span className="font-mono text-[13px] text-fg">{step.label}</span>
                    <span className="text-[12px] text-fg-3">{when(Math.floor(Date.parse(step.at) / 1000))}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-[12px] text-fg-3">
                    <Hash value={step.tx} kind="tx" head={12} tail={6} />
                    {step.ledger ? <span>ledger {step.ledger}</span> : null}
                    <a href={txUrl(step.tx)} target="_blank" rel="noreferrer" className="link text-[12px]">
                      explorer
                    </a>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="flex flex-col gap-6">
          <div className="panel p-5">
            <Eyebrow>Agreed terms</Eyebrow>
            <p className="mt-3 text-[14px] leading-relaxed text-fg-2">{job.terms.deliverableSpec}</p>
            <div className="mt-4 flex flex-col gap-2">
              {job.terms.acceptanceCriteria.map((raw, index) => {
                const criterion = raw as { id?: string; text?: string; weight?: number; check?: { type?: string } } | string;
                const id = typeof criterion === 'string' ? `c${index + 1}` : (criterion.id ?? `c${index + 1}`);
                const text = typeof criterion === 'string' ? criterion : (criterion.text ?? '');
                const weight = typeof criterion === 'string' ? 1 : (criterion.weight ?? 1);
                const check = typeof criterion === 'string' ? undefined : criterion.check?.type;
                return (
                  <div key={id} className="panel-sunk flex items-start gap-3 px-3 py-2">
                    <span className="font-mono text-[11px] text-fg-3">{id}</span>
                    <span className="flex-1 text-[13.5px] text-fg-2">{text}</span>
                    <Chip tone={check ? 'ref' : 'plain'}>{check ?? 'no check'}</Chip>
                    <span className="font-mono text-[12px] text-fg-3">w {weight}</span>
                  </div>
                );
              })}
            </div>
            <dl className="mt-4 flex flex-col gap-2">
              <KeyValue label="termsHash">
                <Hash value={job.termsHash} kind="plain" head={10} tail={6} />
              </KeyValue>
              <KeyValue label="arbiter">
                <Hash value={job.arbiter} kind="address" />
              </KeyValue>
              <KeyValue label="buyer">
                <Hash value={job.buyer} kind="address" />
              </KeyValue>
              <KeyValue label="seller">
                <Hash value={job.seller} kind="address" />
              </KeyValue>
              {job.deliveryDeadline ? <KeyValue label="deadline">{when(job.deliveryDeadline)}</KeyValue> : null}
            </dl>
          </div>

          {job.deliverable ? (
            <div className="panel p-5">
              <Eyebrow>Delivered work</Eyebrow>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Chip tone="bolt">deliverableHash</Chip>
                <Hash value={job.deliverable.hash} head={10} tail={6} />
              </div>
              <pre className="code mt-3 max-h-72 overflow-auto text-[12px]">{job.deliverable.text}</pre>
            </div>
          ) : null}

          {job.claim ? (
            <div className="panel border-l-2 border-l-pip p-5">
              <Eyebrow tone="pip">Buyer&apos;s claim{job.arbitration ? ` · offered ${pct(job.arbitration.ruling.offers.lowBps)}` : null}</Eyebrow>
              <p className="mt-3 text-[14px] leading-relaxed text-fg-2">{job.claim}</p>
              {job.disputeHash ? (
                <div className="mt-3 flex items-center gap-2">
                  <span className="label">disputeHash</span>
                  <Hash value={job.disputeHash} head={10} tail={6} />
                </div>
              ) : null}
            </div>
          ) : null}

          {job.statement ? (
            <div className="panel border-l-2 border-l-bolt p-5">
              <Eyebrow tone="bolt">Seller&apos;s answer{job.arbitration ? ` · asked ${pct(job.arbitration.ruling.offers.highBps)}` : null}</Eyebrow>
              <p className="mt-3 text-[14px] leading-relaxed text-fg-2">{job.statement}</p>
              {job.responseHash ? (
                <div className="mt-3 flex items-center gap-2">
                  <span className="label">responseHash</span>
                  <Hash value={job.responseHash} head={10} tail={6} />
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>

      {arbitration ? (
        <section className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <Eyebrow tone="ref">The ruling</Eyebrow>
            <h2 className="h2">
              {arbitration.ruling.sellerAwardBps} bps to the seller, by rule
            </h2>
            <p className="lede">
              Checked criteria earned {arbitration.signals.earnedWeight.toFixed(2)} of {arbitration.signals.totalWeight} weight.
              Weight no check could decide split at the midpoint, then the parties&apos; offers held the result inside{' '}
              {arbitration.ruling.offers.lowBps}–{arbitration.ruling.offers.highBps} bps.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
            <div className="panel overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>criterion</th>
                    <th>check</th>
                    <th>weight</th>
                    <th>credit</th>
                    <th>what was measured</th>
                  </tr>
                </thead>
                <tbody>
                  {arbitration.signals.criteria.map((c) => (
                    <tr key={c.id}>
                      <td className="align-top">
                        <span className="font-mono text-[11px] text-fg-3">{c.id}</span>
                        <div className="text-[13.5px]">{c.text}</div>
                      </td>
                      <td className="align-top">
                        <Chip tone={c.kind === 'check' ? 'ref' : 'plain'}>{c.check ?? c.kind}</Chip>
                      </td>
                      <td className="align-top font-mono num">{c.weight}</td>
                      <td className="align-top font-mono num">
                        {c.kind === 'check' ? (
                          <span className={c.passed ? 'text-ref' : 'text-pip'}>
                            {c.passed ? 'met' : c.credit?.toFixed(2)}
                          </span>
                        ) : (
                          <span className="text-fg-3">open</span>
                        )}
                      </td>
                      <td className="align-top text-[13px] text-fg-2">{c.evidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col gap-4">
              <div className="panel p-5">
                <Eyebrow>Band and guardrail</Eyebrow>
                <dl className="mt-3 flex flex-col gap-2">
                  <KeyValue label="rule band">
                    {arbitration.band.lowBps}–{arbitration.band.highBps} bps · centre {arbitration.band.center ?? Math.round((arbitration.band.lowBps + arbitration.band.highBps) / 2)}
                  </KeyValue>
                  <KeyValue label="offers">
                    buyer {arbitration.ruling.offers.lowBps} · seller {arbitration.ruling.offers.highBps} bps
                  </KeyValue>
                  <KeyValue label="bounded band">
                    {arbitration.boundedBand.lowBps}–{arbitration.boundedBand.highBps} bps
                  </KeyValue>
                  <KeyValue label="clamped">{arbitration.clamped ? 'yes' : 'no · the centre was already inside'}</KeyValue>
                  <KeyValue label="copy checked">
                    {arbitration.signals.scoredCopy} · seller responded {String(arbitration.signals.sellerResponded)}
                  </KeyValue>
                  <KeyValue label="artifacts">
                    {arbitration.signals.artifactsVerifiable}/{arbitration.signals.artifactsDeclared} verify against themselves
                  </KeyValue>
                </dl>
              </div>
              <div className="panel p-5">
                <Eyebrow>Rationale (committed by hash)</Eyebrow>
                <p className="mt-3 text-[13.5px] leading-relaxed text-fg-2">{arbitration.ruling.rationale}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="label">rationaleHash</span>
                  <Hash value={arbitration.ruling.rationaleHash} head={10} tail={6} />
                </div>
              </div>
              {arbitration.flags.length > 0 ? (
                <Notice tone="pip">
                  <ul className="flex list-disc flex-col gap-1 pl-4">
                    {arbitration.flags.map((flag) => (
                      <li key={flag}>{flag}</li>
                    ))}
                  </ul>
                </Notice>
              ) : null}
              <Notice tone="ref">
                <ul className="flex list-disc flex-col gap-1 pl-4">
                  {arbitration.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </Notice>
            </div>
          </div>

          <ReceiptCard job={job} />

          <details className="panel p-5">
            <summary className="label cursor-pointer">Raw receipt JSON</summary>
            <pre className="code mt-3 max-h-[420px] overflow-auto text-[11.5px]">{prettyJson(job)}</pre>
          </details>
        </section>
      ) : (
        <section className="grid gap-6 lg:grid-cols-2">
          <div className="panel p-5">
            <Eyebrow>What happened</Eyebrow>
            <p className="mt-3 text-[14px] leading-relaxed text-fg-2">
              {job.flow === 'accept'
                ? 'The seller delivered, the buyer accepted inside the review window, and the contract credited the seller the amount minus the platform fee. Payment is pulled, not pushed: the seller withdraws it in its own transaction.'
                : 'The seller missed the delivery deadline. Anyone can close the job after that deadline, and the contract refunds the full amount to the buyer.'}
            </p>
            <dl className="mt-4 flex flex-col gap-2">
              {Object.entries(job.withdrawals).map(([key, value]) => (
                <KeyValue key={key} label={key}>
                  <span className="font-mono">{/^\d+$/.test(value) ? `${amount(value)} USDC` : shortHash(value, 12, 6)}</span>
                </KeyValue>
              ))}
            </dl>
          </div>
          <div className="panel p-5">
            <Eyebrow>Receipt file</Eyebrow>
            <pre className="code mt-3 max-h-72 overflow-auto text-[11.5px]">{prettyJson(job)}</pre>
          </div>
        </section>
      )}
    </div>
  );
}
