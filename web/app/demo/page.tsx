import Link from 'next/link';

import { actorLabel, snapshotSafe } from '@/lib/view';
import { amount, dateTime, when } from '@/lib/format';

import { ActorChip, Chip, Eyebrow, Hash, Notice, Stat } from '@/components/ui';

export const dynamic = 'force-dynamic';

const SCRIPT: Record<string, string> = {
  create: 'opens the job: terms hash, delivery deadline, review window and the fees of the day lock in one transaction.',
  fund: 'moves the job amount from the buyer into the contract. The money is now in escrow, in USDC.',
  deliver: 'commits to the delivered work by hash. The hash is the only thing the checks will trust.',
  dispute: 'claims the delivery is incomplete, pins the evidence bundle by hash and posts the 5% bond. The seller now has 7 days to answer.',
  respond: 'answers with its own copy of the work and asks for a share. The response hash is pinned on chain.',
  resolve: 'the referee runs the agreed checks, lets untouched weight split at the midpoint, holds the result inside the offers, and submits the verdict. The contract pays out in the same transaction.',
  withdraw: 'pulls the credited balance out of the contract in the party\'s own transaction.',
  refund_expired: 'the seller missed the delivery deadline; the contract refunded the full amount to the buyer.',
  accept: 'the buyer accepted the delivery inside the review window; the seller is credited the amount minus the platform fee.',
};

export default function DemoPage() {
  const snapshot = snapshotSafe();
  if (!snapshot) {
    return (
      <div className="wrap py-16">
        <Notice tone="pip">No snapshot on record. Run the demo in engine/ to write one.</Notice>
      </div>
    );
  }
  const featured = snapshot.jobs.find((job) => job.flow === 'dispute') ?? snapshot.jobs[0];
  const others = snapshot.jobs.filter((job) => job.jobId !== featured?.jobId);
  const arbitration = featured?.arbitration;

  return (
    <div className="wrap flex flex-col gap-10 py-10">
      <header className="flex flex-col gap-3">
        <Eyebrow tone="ref">Demo theater</Eyebrow>
        <h1 className="h2">A 5 USDC job, from open to ruling, recorded live.</h1>
        <p className="lede">
          The buyer agent Peep opens a menu-translation job for the seller agent Bolt, funds it with USDC, and disputes the
          delivery because one agreed string is missing — offering 30% of the job. Bolt answers and asks for 80%. The bonded
          referee rules 75% by rule. No model, no discretion, and every payout inside the offers both sides gave.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/play" className="btn btn-ref">
            Play with the guardrail
          </Link>
          <Link href="/cases/1" className="btn">
            Read the case file
          </Link>
          <Link href="/explorer" className="btn">
            Explorer
          </Link>
        </div>
      </header>

      {featured ? (
        <>
          <section className="panel grid grid-cols-2 gap-px bg-line hairline md:grid-cols-4">
            <div className="bg-panel">
              <Stat label="job" value={`#${featured.jobId}`} sub={featured.title} />
            </div>
            <div className="bg-panel">
              <Stat label="escrowed" value={`${featured.amount} USDC`} sub={`buyer ${actorLabel(snapshot, featured.buyer)} → seller ${actorLabel(snapshot, featured.seller)}`} />
            </div>
            <div className="bg-panel">
              <Stat label="rule band" value={arbitration ? `${arbitration.band.lowBps / 100}–${arbitration.band.highBps / 100}%` : '—'} sub={arbitration ? `offers ${arbitration.ruling.offers.lowBps / 100}–${arbitration.ruling.offers.highBps / 100}%` : ''} />
            </div>
            <div className="bg-panel">
              <Stat label="ruling" value={arbitration ? `${arbitration.ruling.sellerAwardBps / 100}%` : '—'} sub={arbitration ? `to seller · ${amount(arbitration.money.sellerAmount)} USDC` : ''} />
            </div>
          </section>

          <section className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
            <div className="panel flex flex-col gap-5 p-6">
              <div className="flex items-center justify-between gap-3">
                <Eyebrow>The flow, step by step</Eyebrow>
                <Chip tone="ref">
                  <span className="square" aria-hidden /> recorded live
                </Chip>
              </div>
              <ol className="flex flex-col gap-5">
                {featured.steps.map((step, index) => (
                  <li key={`${step.step}-${step.tx}`} className="flex gap-4">
                    <div className="flex flex-col items-center">
                      <span className="grid h-7 w-7 shrink-0 place-items-center border border-line-2 font-mono text-[11px] text-fg-2">
                        {index + 1}
                      </span>
                      {index < featured.steps.length - 1 ? <span className="mt-1 w-px flex-1 bg-line" /> : null}
                    </div>
                    <div className="min-w-0 flex-1 pb-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ActorChip actor={step.actor} />
                        <span className="font-mono text-[14px] text-fg">
                          {step.actor} · {step.label}
                        </span>
                        <span className="text-[12px] text-fg-3">{dateTime(step.at)}</span>
                      </div>
                      <p className="mt-1 text-[13.5px] leading-relaxed text-fg-2">
                        {index === 0
                          ? `${actorLabel(snapshot, step.actor === 'buyer' ? featured.buyer : step.actor === 'seller' ? featured.seller : featured.arbiter)} ${SCRIPT[step.label] ?? step.label}`
                          : SCRIPT[step.label] ?? step.label}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px] text-fg-3">
                        <Hash value={step.tx} kind="tx" head={14} tail={8} />
                        {step.ledger ? <span>ledger {step.ledger}</span> : null}
                      </div>
                      {step.label === 'dispute' && featured.claim ? (
                        <p className="mt-2 border-l-2 border-l-pip pl-3 text-[13.5px] text-fg-2">“{featured.claim}”</p>
                      ) : null}
                      {step.label === 'respond' && featured.statement ? (
                        <p className="mt-2 border-l-2 border-l-bolt pl-3 text-[13.5px] text-fg-2">“{featured.statement}”</p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="flex flex-col gap-6">
              <div className="panel p-5">
                <Eyebrow tone="ref">The referee&apos;s arithmetic</Eyebrow>
                {arbitration ? (
                  <>
                    <dl className="mt-3 flex flex-col gap-2 text-[13.5px]">
                      {arbitration.signals.criteria.map((c) => (
                        <div key={c.id} className="flex items-baseline gap-2 border-b pb-2 last:border-b-0 hairline">
                          <span className="font-mono text-[11px] text-fg-3">{c.id}</span>
                          <span className="flex-1 text-fg-2">{c.text}</span>
                          <span className="font-mono text-[12px] text-fg-3">w {c.weight}</span>
                          <span className={`font-mono text-[12px] ${c.kind === 'check' && c.passed ? 'text-ref' : 'text-pip'}`}>
                            {c.kind === 'check' ? (c.passed ? `+${c.weight}` : `+${(c.weight * (c.credit ?? 0)).toFixed(2)}`) : `open ${c.weight}`}
                          </span>
                        </div>
                      ))}
                    </dl>
                    <p className="mt-3 text-[13.5px] leading-relaxed text-fg-2">
                      Checks earned <strong className="font-medium text-fg">{arbitration.signals.earnedWeight.toFixed(2)}</strong> of{' '}
                      {arbitration.signals.totalWeight} weight; {arbitration.signals.openWeight} was unchecked and splits at the
                      midpoint. Rule band {arbitration.band.lowBps}–{arbitration.band.highBps} bps, centre{' '}
                      {arbitration.band.center ?? Math.round((arbitration.band.lowBps + arbitration.band.highBps) / 2)}. The offers{' '}
                      {arbitration.ruling.offers.lowBps}–{arbitration.ruling.offers.highBps} bps narrow it to{' '}
                      {arbitration.boundedBand.lowBps}–{arbitration.boundedBand.highBps}; the centre lands at{' '}
                      <strong className="font-medium text-ref">{arbitration.ruling.sellerAwardBps} bps</strong>.
                    </p>
                  </>
                ) : null}
              </div>

              <div className="panel p-5">
                <Eyebrow>Where the 5 USDC went</Eyebrow>
                {arbitration ? (
                  <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13.5px]">
                    <dt className="label self-center">to seller</dt>
                    <dd className="font-mono num text-bolt">
                      {amount(arbitration.money.sellerAmount)} USDC{' '}
                      <span className="text-fg-3">· {amount(arbitration.money.sellerAmount)} pulled in tx {featured.withdrawals.sellerTx ? featured.withdrawals.sellerTx.slice(0, 10) : '—'}…</span>
                    </dd>
                    <dt className="label self-center">to buyer</dt>
                    <dd className="font-mono num text-pip">
                      {amount(arbitration.money.buyerAmount)} USDC{' '}
                      <span className="text-fg-3">· bond returned in the split</span>
                    </dd>
                    <dt className="label self-center">arbitration fee</dt>
                    <dd className="font-mono num">
                      {amount(arbitration.money.arbitrationFee)} USDC{' '}
                      <span className="text-fg-3">
                        · {arbitration.money.arbitrationFeeBps} bps rate raised to the {amount(snapshot.config.arbitrationFeeFloor)} USDC floor; loser pays
                      </span>
                    </dd>
                    <dt className="label self-center">bond</dt>
                    <dd className="font-mono num">
                      {amount(arbitration.money.bond)} USDC <span className="text-fg-3">· 5% of the job, posted with the dispute</span>
                    </dd>
                  </dl>
                ) : null}
                <p className="mt-3 text-[12.5px] text-fg-3">
                  Fees sit as pull credits until the treasury or referee withdraws them. Snapshot taken {when(Math.floor(Date.parse(snapshot.generatedAt) / 1000))}.
                </p>
              </div>
            </div>
          </section>
        </>
      ) : null}

      <section className="flex flex-col gap-5">
        <Eyebrow>The other jobs, same contract</Eyebrow>
        <div className="grid gap-px bg-line hairline md:grid-cols-2">
          {others.map((job) => (
            <article key={job.jobId} className="flex flex-col gap-3 bg-ink p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone="ref">job #{job.jobId}</Chip>
                <Chip>{job.flow}</Chip>
                <Chip tone={job.state === 'Settled' ? 'ref' : 'plain'}>{job.state.toLowerCase()}</Chip>
              </div>
              <h3 className="text-[20px] font-light tracking-tight">{job.title}</h3>
              <p className="text-[14px] leading-relaxed text-fg-2">
                {job.flow === 'accept'
                  ? `A clean ${job.amount} USDC delivery: created, funded, delivered and accepted inside the review window. The seller pulled ${amount(job.withdrawals.seller)} USDC; the ${amount(snapshot.config.maxJobAmount) !== '0.00' && snapshot.config.platformFeeBps ? `${snapshot.config.platformFeeBps / 100}% platform fee` : 'platform fee'} stays a pull credit for the treasury.`
                  : job.arbitration
                  ? `A ${job.amount} USDC job the buyer disputed. The buyer offered ${job.arbitration.ruling.offers.lowBps / 100}%, the seller asked ${job.arbitration.ruling.offers.highBps / 100}%, and the rule landed at ${job.arbitration.ruling.sellerAwardBps / 100}%. The seller pulled ${amount(job.withdrawals.seller)} USDC.`
                  : `A ${job.amount} USDC job whose seller missed the delivery deadline. After the deadline, refund_expired returned the full amount to the buyer, who pulled ${amount(job.withdrawals.buyer)} USDC.`}
              </p>
              <div className="mt-auto flex flex-wrap gap-2 pt-2">
                <Link href={`/explorer/${job.jobId}`} className="btn">
                  Job #{job.jobId}
                </Link>
                <Link href={`/proof/${job.jobId}`} className="btn">
                  Receipt
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      <Notice tone="ref">
        Reproduce it locally: <code className="font-mono">cd engine &amp;&amp; npm run demo</code>. The script runs the same three
        flows on Stellar Testnet with the engine&apos;s own party keys and rewrites the snapshot this page reads.
      </Notice>
    </div>
  );
}
