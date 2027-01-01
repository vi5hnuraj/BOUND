import Link from 'next/link';

import { Body, Panel, StepItem } from '@/components/records';
import { Reveal } from '@/components/reveal';
import { Bubble, Chip, KeyValue, NoSnapshot, Notice, PageHero, PanelHead, Rows, Section, SectionHead, Stat, StateChip } from '@/components/ui';
import { amount, exact, pct, when } from '@/lib/format';
import type { Receipt, Snapshot, Step } from '@/lib/types';
import { actorLabel, pastDeadline, snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Recorded live run',
  description: 'One 5 USDC job on Stellar Testnet, from open to ruling, step by step with its transaction hashes.',
};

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

/// One step as a sentence. Lines that already name their subject only need a capital.
function narrate(step: Step, job: Receipt, snapshot: Snapshot): string {
  const line = SCRIPT[step.label] ?? step.label;
  if (line.startsWith('the ')) return `T${line.slice(1)}`;
  const address = step.actor === 'buyer' ? job.buyer : step.actor === 'seller' ? job.seller : job.arbiter;
  return `${actorLabel(snapshot, address)} ${line}`;
}

/// What happened in a job, told from its own record.
function outcome(job: Receipt, snapshot: Snapshot): string {
  if (job.arbitration) {
    const { offers, sellerAwardBps } = job.arbitration.ruling;
    return `A ${job.amount} USDC job the buyer disputed. The buyer offered ${offers.lowBps / 100}%, the seller asked ${offers.highBps / 100}%, and the rule landed at ${sellerAwardBps / 100}%. The seller pulled ${exact(job.withdrawals['seller'])} USDC.`;
  }
  if (job.flow === 'refund') {
    return `A ${job.amount} USDC job whose seller missed the delivery deadline. After the deadline, refund_expired returned the full amount to the buyer, who pulled ${exact(job.withdrawals['buyer'])} USDC.`;
  }
  if (job.flow === 'open') {
    return `A ${job.amount} USDC job the buyer opened and funded. The amount is held by the escrow contract${pastDeadline(job) ? '. Nothing was delivered by the deadline on record, so the buyer can get all of it back' : ', waiting on the seller to deliver'}.`;
  }
  const delegated = snapshot.mandate?.jobId === job.jobId ? ` The delegated key ${actorLabel(snapshot, snapshot.mandate.agent)} opened and accepted it through the mandate contract.` : '';
  return `A clean ${job.amount} USDC delivery, accepted inside the review window.${delegated} The seller pulled ${exact(job.withdrawals['seller'])} USDC; the ${pct(snapshot.config.platformFeeBps)} platform fee stays a pull credit for the treasury.`;
}

export default async function DemoPage() {
  const snapshot = await snapshotSafe();
  if (!snapshot) return <NoSnapshot />;
  const featured = snapshot.jobs.find((job) => job.flow === 'dispute') ?? snapshot.jobs[0];
  const others = snapshot.jobs.filter((job) => job.jobId !== featured?.jobId);
  const arbitration = featured?.arbitration;

  return (
    <>
      <PageHero
        kicker="Demo theater"
        title="A 5 USDC job, from open to ruling,"
        accent="recorded live."
        actions={
          <>
            <Link href="/play" className="btn btn-ref">
              Play with the guardrail
            </Link>
            <Link href="/cases/1" className="btn">
              Read the case file
            </Link>
          </>
        }
      >
        The buyer agent Peep opens a menu-translation job for the seller agent Bolt, funds it with USDC, and disputes the
        delivery because one agreed string is missing, offering 30% of the job. Bolt answers and asks for 80%. The bonded
        referee rules 75% by rule.
      </PageHero>

      {featured ? (
        <Body>
          <div className="mesh grid-cols-2 lg:grid-cols-4">
            <Stat label="Escrowed" value={featured.amount} sub={`USDC, ${actorLabel(snapshot, featured.buyer)} to ${actorLabel(snapshot, featured.seller)}`} />
            <Stat
              label="Offers"
              value={arbitration ? `${arbitration.ruling.offers.lowBps / 100}–${arbitration.ruling.offers.highBps / 100}%` : '—'}
              sub="what both sides would settle for"
            />
            <Stat
              label="Rule band"
              value={arbitration ? `${arbitration.band.lowBps / 100}–${arbitration.band.highBps / 100}%` : '—'}
              sub="what the checks alone gave"
            />
            <Stat
              label="Ruling"
              tone="ref"
              value={arbitration ? `${arbitration.ruling.sellerAwardBps / 100}%` : '—'}
              sub={arbitration ? `to the seller, ${exact(arbitration.money.sellerAmount)} USDC` : ''}
            />
          </div>

          <div className="grid items-start gap-5 lg:grid-cols-[1.3fr_1fr]">
            <Panel>
              <PanelHead icon="play" title="The flow, step by step">
                <Chip tone="ref">
                  <span className="square" aria-hidden /> recorded live
                </Chip>
              </PanelHead>
              <ol className="thread">
                {featured.steps.map((step, index) => (
                  <StepItem key={`${step.step}-${step.tx}`} step={step} last={index === featured.steps.length - 1}>
                    <p className="mt-2.5 text-[15px] leading-relaxed text-fg-2">
                      {narrate(step, featured, snapshot)}
                    </p>
                    {step.label === 'dispute' && featured.claim ? (
                      <Bubble tone="pip" className="mt-3">
                        “{featured.claim}”
                      </Bubble>
                    ) : null}
                    {step.label === 'respond' && featured.statement ? (
                      <Bubble tone="bolt" className="mt-3">
                        “{featured.statement}”
                      </Bubble>
                    ) : null}
                  </StepItem>
                ))}
              </ol>
            </Panel>

            {arbitration ? (
              <div className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-24">
                <Panel>
                  <PanelHead icon="scale" title={<>The referee&apos;s arithmetic</>} />
                  <ul className="flex flex-col divide-y divide-line">
                    {arbitration.signals.criteria.map((c) => (
                      <li key={c.id} className="flex items-baseline justify-between gap-4 py-3 text-[14.5px] first:pt-0">
                        <span className="text-fg-2">{c.text}</span>
                        <span className={`shrink-0 font-medium num ${c.kind === 'check' && c.passed ? 'text-ref' : 'text-pip'}`}>
                          {c.kind === 'check' ? `+${c.passed ? c.weight : (c.weight * (c.credit ?? 0)).toFixed(0)}` : 'open'}
                          <span className="text-fg-3"> / {c.weight}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[14.5px] leading-relaxed text-fg-2">
                    Checks earned <strong className="font-medium text-fg">{arbitration.signals.earnedWeight.toFixed(2)}</strong> of{' '}
                    {arbitration.signals.totalWeight} weight; {arbitration.signals.openWeight} was unchecked and splits at the
                    midpoint. Rule band {arbitration.band.lowBps}–{arbitration.band.highBps} bps, centre{' '}
                    {arbitration.band.center ?? Math.round((arbitration.band.lowBps + arbitration.band.highBps) / 2)}. The offers{' '}
                    {arbitration.ruling.offers.lowBps}–{arbitration.ruling.offers.highBps} bps narrow it to{' '}
                    {arbitration.boundedBand.lowBps}–{arbitration.boundedBand.highBps}; the centre lands at{' '}
                    <strong className="font-medium text-ref">{arbitration.ruling.sellerAwardBps} bps</strong>.
                  </p>
                </Panel>

                <Panel>
                  <PanelHead icon="coins" title={`Where the ${Number(featured.amount)} USDC went`} />
                  <Rows>
                    <KeyValue label="To the seller">
                      <span className="font-medium text-bolt">{exact(arbitration.money.sellerAmount)} USDC</span>
                      {featured.withdrawals['sellerTx'] ? <span className="text-fg-3"> · pulled in tx {featured.withdrawals['sellerTx'].slice(0, 10)}…</span> : null}
                    </KeyValue>
                    <KeyValue label="To the buyer">
                      <span className="font-medium text-pip">{exact(arbitration.money.buyerAmount)} USDC</span>
                      <span className="text-fg-3"> · bond returned in the split</span>
                    </KeyValue>
                    <KeyValue label="Arbitration fee">
                      <span className="font-medium">{amount(arbitration.money.arbitrationFee)} USDC</span>
                      <span className="text-fg-3">
                        {' '}
                        · {arbitration.money.arbitrationFeeBps} bps rate raised to the {amount(snapshot.config.arbitrationFeeFloor)} USDC floor; loser pays
                      </span>
                    </KeyValue>
                    <KeyValue label="Bond">
                      <span className="font-medium">{amount(arbitration.money.bond)} USDC</span>
                      <span className="text-fg-3"> · 5% of the job, posted with the dispute</span>
                    </KeyValue>
                  </Rows>
                  <p className="text-[13.5px] leading-relaxed text-fg-3">
                    Fees sit as pull credits until the treasury or referee withdraws them. Snapshot taken {when(Math.floor(Date.parse(snapshot.generatedAt) / 1000))}.
                  </p>
                </Panel>
              </div>
            ) : null}
          </div>
        </Body>
      ) : null}

      <Section className="flex flex-col gap-9">
        <SectionHead title="The other jobs," accent="same contract." />
        <div className="grid gap-5 md:grid-cols-2">
          {others.map((job, index) => (
            <Reveal as="article" key={job.jobId} delay={(index % 2) * 90} className="panel flex flex-col gap-4 p-[clamp(18px,2.2vw,28px)]">
              <div className="flex flex-wrap items-center gap-2">
                <Chip>job #{job.jobId}</Chip>
                <Chip>{job.flow}</Chip>
                <StateChip state={job.state} />
              </div>
              <h3 className="h3">{job.title}</h3>
              <p className="text-[15px] leading-relaxed text-fg-2">{outcome(job, snapshot)}</p>
              <div className="mt-auto flex flex-wrap gap-3 pt-2">
                <Link href={`/explorer/${job.jobId}`} className="btn btn-sm">
                  Job #{job.jobId}
                </Link>
                <Link href={`/proof/${job.jobId}`} className="btn btn-sm">
                  Receipt
                </Link>
              </div>
            </Reveal>
          ))}
        </div>
        <Notice tone="ref">
          Reproduce it locally: <code className="font-mono text-[13.5px] text-fg">cd engine &amp;&amp; npm run demo -- --all</code>. The
          script runs the flows on Stellar Testnet with the engine&apos;s own party keys and rewrites the snapshot this page reads.
        </Notice>
      </Section>
    </>
  );
}
