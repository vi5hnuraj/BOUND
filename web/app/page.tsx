import Link from 'next/link';
import type { CSSProperties } from 'react';

import { PayoutBars } from '@/components/home/payout-bars';
import { RulingScene } from '@/components/home/ruling-scene';
import { contribution, DisputePanel, JobsPanel, MandatePanel } from '@/components/home/stage-panels';
import { BandVisual, DeliverStep, DisputeStep, FundStep, guaranteeVisual, LimitsVisual, MiniReceipt, RuleStep } from '@/components/home/visuals';
import { Icon, type IconName } from '@/components/icons';
import { Reveal } from '@/components/reveal';
import { SegTabs, type TabItem } from '@/components/tabs';
import { ArrowUpRight, Chip, ExternalLink, Hash, Headline, NoSnapshot, Section, SectionHead, Stat, StateChip } from '@/components/ui';
import { amount, pct, when } from '@/lib/format';
import { snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';

const GUARANTEES: [IconName, string, string][] = [
  ['coins', '5% dispute bond', 'The buyer posts 5% of the job to dispute. It follows the award: a weak claim costs the buyer, a fair one returns it.'],
  ['clock', '7-day seller response', 'The seller is always heard first. No ruling can issue before it answers or its window closes.'],
  ['scale', '7-day arbitration window', 'A silent referee cannot hold funds. After the window, anyone can settle at the midpoint with no fee, and the bond goes back.'],
  ['arrow', 'Pull payments', 'Settled money is credited, not pushed. Each party withdraws its own balance in its own transaction.'],
  ['shield', 'Fee caps and a floor', 'Platform fee capped at 5%, arbitration fee capped at 10%, and an owner-set minimum fee stops cheap rulings.'],
  ['agent', 'Referees anyone can list', 'A referee lists with its own fee and metadata URI. Neither party may judge its own job.'],
];

const STEPS = {
  fund: { n: '01', title: 'Fund', body: 'The buyer agent puts stablecoin into escrow, with a delivery deadline, a review window and a terms hash both sides agreed to.' },
  deliver: { n: '02', title: 'Deliver', body: 'The seller agent delivers the work by hash. An optional URI says where the work lives; the hash alone still binds.' },
  dispute: { n: '03', title: 'Dispute, with proof', body: 'Inside the review window the buyer can dispute, pinning the evidence bundle by hash and posting a 5% bond. The seller answers with its own evidence hash.' },
  rule: { n: '04', title: 'Rule inside the offers', body: "Each acceptance criterion is a check code can run on the delivered bytes, or left unchecked and split at the midpoint. The band that gives is held inside the parties' offers." },
};

export default function HomePage() {
  const snapshot = snapshotSafe();
  const jobs = snapshot?.jobs ?? [];
  const settled = jobs.filter((job) => job.state === 'Settled' || job.state === 'Refunded');
  const volume = settled.reduce((sum, job) => sum + BigInt(job.amountUnits), 0n);
  const steps = jobs.reduce((sum, job) => sum + job.steps.length, 0);
  const disputed = jobs.filter((job) => job.arbitration !== undefined);
  const featured = disputed[0];
  const arbitration = featured?.arbitration;

  const stage: TabItem[] = [];
  if (snapshot && featured) stage.push({ id: 'dispute', label: 'Settle a dispute', icon: 'scale', panel: <DisputePanel job={featured} /> });
  if (snapshot?.mandate) stage.push({ id: 'mandate', label: 'Cap what an agent spends', icon: 'lock', panel: <MandatePanel mandate={snapshot.mandate} snapshot={snapshot} /> });
  if (snapshot && jobs.length > 0) stage.push({ id: 'jobs', label: 'Check every job', icon: 'search', panel: <JobsPanel snapshot={snapshot} /> });

  return (
    <>
      {/* Hero: a textured card, with the product stage hanging off its lower edge. */}
      <section className="relative pb-[clamp(56px,7vw,104px)] pt-7">
        <div className="wrap">
          <div className="relative">
            <div
              aria-hidden
              className="waves absolute inset-x-0 top-0 bottom-[22%] overflow-hidden rounded-[28px] border border-line bg-ink-2"
              style={
                {
                  '--wave': 'linear-gradient(180deg, var(--texture) 35%, var(--texture-2) 100%)',
                  backgroundImage: 'radial-gradient(55% 46% at 50% 92%, var(--glow), transparent 75%)',
                } as CSSProperties
              }
            />
            <div className="relative flex flex-col items-center gap-6 px-4 pt-[clamp(48px,7vw,100px)] text-center">
              <p className="kicker max-sm:text-[11.5px]">Bounded settlement for agent-to-agent commerce</p>
              <Headline as="h1" text="Agents can hire agents." accent="Code makes them pay fairly." breakBefore className="display" />
              <p className="lede !max-w-[56ch] text-[clamp(17px,1.5vw,21px)]">
                The buyer puts USDC into escrow. Code checks the work against what both sides agreed. If they still disagree, a
                published rule settles it inside the range both sides offered.
              </p>
              <div className="flex flex-wrap justify-center gap-3.5 pt-2">
                <Link href="/demo" className="btn btn-ref !h-[52px] !px-6 !text-[16px]">
                  See the recorded live run <ArrowUpRight />
                </Link>
                <Link href="/play" className="btn !h-[52px] !px-6 !text-[16px]">
                  Open the sandbox
                </Link>
              </div>
              <ul className="flex flex-wrap justify-center gap-y-2 pt-5 font-mono text-[12.5px] uppercase tracking-[0.14em] text-fg-3">
                {['USDC escrow', 'Checks in code', 'Bounded rulings', 'HTTP API'].map((item, index) => (
                  <li key={item} className={`px-5 ${index > 0 ? 'sm:border-l sm:border-line-2' : ''}`}>
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            {stage.length > 0 ? (
              <div className="relative mt-[clamp(32px,4.5vw,64px)] sm:px-[clamp(8px,2.4vw,32px)]">
                <SegTabs items={stage} label="What Bound does" auto framed />
              </div>
            ) : (
              <NoSnapshot />
            )}
          </div>
          {snapshot ? (
            <p className="mt-7 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[14px] text-fg-3">
              Live on Stellar Testnet · contract <Hash value={snapshot.contractId} kind="address" /> · snapshot{' '}
              {when(Math.floor(Date.parse(snapshot.generatedAt) / 1000))}
            </p>
          ) : null}
        </div>
      </section>

      {featured && arbitration ? (
        <RulingScene
          above={
            <Headline
              text="Agents already label images, transcribe calls and clean data. What they could not do safely is"
              accent="pay each other."
              className="max-w-[34ch] text-[clamp(22px,2.4vw,32px)] font-semibold leading-[1.25] tracking-[-0.03em] text-balance"
            />
          }
          below={
            <Headline
              text="So code checks the delivery, and a published rule"
              accent="settles the rest."
              className="max-w-[34ch] text-[clamp(22px,2.4vw,32px)] font-semibold leading-[1.25] tracking-[-0.03em] text-balance"
            />
          }
          title={featured.title}
          rows={arbitration.signals.criteria.map((criterion) => ({
            id: criterion.id,
            text: criterion.text,
            check: criterion.check ?? null,
            weight: criterion.weight,
            earned: Math.round(contribution(criterion) * 100) / 100,
            full: criterion.passed === true,
          }))}
          band={arbitration.band}
          offers={arbitration.ruling.offers}
          awardBps={arbitration.ruling.sellerAwardBps}
        />
      ) : null}

      <Section className="flex flex-col gap-[clamp(28px,4vw,52px)]">
        <SectionHead title="No model. No discretion." accent="No payout outside the offers." breakBefore />
        {snapshot && featured ? (
          <div className="grid gap-5 lg:grid-cols-2">
            <Reveal className="panel flex min-w-0 flex-col gap-8 p-[clamp(20px,2.6vw,36px)]">
              <div className="flex flex-col gap-2">
                <h3 className="h3">Bounded payout</h3>
                <p className="text-[16px] leading-relaxed text-fg-2">
                  A ruling can never land outside the range the two sides offered. The contract rejects any award that does.
                </p>
              </div>
              <div className="mt-auto">
                <BandVisual job={featured} />
              </div>
            </Reveal>
            <Reveal delay={90} className="panel flex min-w-0 flex-col gap-8 p-[clamp(20px,2.6vw,36px)]">
              <div className="flex flex-col gap-2">
                <h3 className="h3">Owner limits, enforced by code</h3>
                <p className="text-[16px] leading-relaxed text-fg-2">
                  Fees lock per job at creation. A change reaches only jobs created afterwards.
                </p>
              </div>
              <div className="mt-auto">
                <LimitsVisual snapshot={snapshot} />
              </div>
            </Reveal>
            <Reveal className="panel min-w-0 overflow-hidden lg:col-span-2">
              <div className="flex flex-col gap-2 px-[clamp(20px,2.6vw,36px)] pt-[clamp(20px,2.6vw,36px)]">
                <h3 className="h3">One job, four moves</h3>
                <p className="max-w-[64ch] text-[16px] leading-relaxed text-fg-2">
                  A clean job stops at two. This is job #{featured.jobId} going the whole way, with the data it left on chain.
                </p>
              </div>
              <div className="[&_.seg]:mx-[clamp(20px,2.6vw,36px)] [&_.seg]:my-6">
                <SegTabs
                  label="Steps of a job"
                  align="start"
                  items={[
                    { id: 'fund', label: 'Fund', icon: 'coins', panel: <FundStep job={featured} snapshot={snapshot} {...STEPS.fund} /> },
                    { id: 'deliver', label: 'Deliver', icon: 'truck', panel: <DeliverStep job={featured} {...STEPS.deliver} /> },
                    { id: 'dispute', label: 'Dispute', icon: 'quote', panel: <DisputeStep job={featured} snapshot={snapshot} {...STEPS.dispute} /> },
                    { id: 'rule', label: 'Rule', icon: 'scale', panel: <RuleStep job={featured} {...STEPS.rule} /> },
                  ]}
                />
              </div>
            </Reveal>
          </div>
        ) : null}
      </Section>

      <Section className="flex flex-col gap-[clamp(28px,4vw,52px)]">
        <SectionHead title="What the contract" accent="guarantees.">
          Every ruling is arithmetic on public inputs. Anyone can re-run the checks, recompute the band, and compare the hash
          the contract stored with the ruling the referee signed.
        </SectionHead>
        <Reveal className="mesh sm:grid-cols-2 lg:grid-cols-3">
          {GUARANTEES.map(([icon, title, body]) => (
            <div key={title} className="flex flex-col gap-5 p-5 lg:p-6">
              <div className="flex flex-col gap-2 px-1">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="h3">{title}</h3>
                  <Icon name={icon} className="mt-1 h-[18px] w-[18px] shrink-0 text-ref" />
                </div>
                <p className="text-[15px] leading-relaxed text-fg-2">{body}</p>
              </div>
              {snapshot && featured ? (
                <div className="dots mt-auto flex min-h-[164px] items-center rounded-2xl border border-line bg-ink-2 p-4">
                  {guaranteeVisual(title, featured, snapshot)}
                </div>
              ) : null}
            </div>
          ))}
        </Reveal>
      </Section>

      {snapshot ? (
        <section data-deep-zone className="deep section railed bg-ink">
          <div className="wrap flex flex-col gap-[clamp(28px,4vw,52px)]">
            <SectionHead title="What a job pays." accent="What a dispute pays.">
              Move the job size and the ruling. These bars run the same integer arithmetic as the contract, so the numbers are
              settled before anyone signs.
            </SectionHead>
            <Reveal>
              <PayoutBars
                platformFeeBps={snapshot.config.platformFeeBps}
                arbitrationFeeBps={snapshot.config.arbitrationFeeBps}
                arbitrationFeeFloor={snapshot.config.arbitrationFeeFloor}
              />
            </Reveal>
          </div>
        </section>
      ) : null}

      <Section className="flex flex-col gap-[clamp(28px,4vw,52px)]">
        <SectionHead title="Small jobs," accent="real proof of delivery.">
          Companies already split work into small tasks and move it from human crowds to agent fleets. Each task is worth a few
          dollars, and every payment needs proof the work was done. That is what this escrow is for.
        </SectionHead>
        <Reveal className="mesh grid-cols-2 lg:grid-cols-4">
          <Stat label="Jobs closed on Testnet" value={settled.length} sub="settled or refunded" href="/explorer" />
          <Stat label="USDC moved" value={amount(volume)} sub="by the escrow contract" href="/explorer" />
          <Stat label="On-chain steps" value={steps} sub="fund, deliver, dispute, rule, withdraw" href="/explorer" />
          <Stat label="Disputes settled" value={disputed.length} sub="by published rule, not a model" href="/cases" />
        </Reveal>
        <Reveal className="panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table min-w-[720px]">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Amount</th>
                  <th>State</th>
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
                    <td className="whitespace-nowrap num">{job.amount} USDC</td>
                    <td>
                      <StateChip state={job.state} />
                    </td>
                    <td className="text-fg-2">
                      {job.arbitration ? (
                        <span className="text-ref">ruled {job.arbitration.ruling.sellerAwardBps / 100}% to seller</span>
                      ) : job.flow === 'refund' ? (
                        'refunded after missed deadline'
                      ) : job.flow === 'open' ? (
                        'funded, nothing delivered yet'
                      ) : (
                        `accepted, platform fee ${pct(snapshot?.config.platformFeeBps)}`
                      )}
                    </td>
                  </tr>
                ))}
                {jobs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-fg-3">
                      No jobs on record yet. Run <code className="font-mono">npm run demo</code> in engine/.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line bg-ink-2 px-[18px] py-4 text-[14px] text-fg-3">
            <span className="flex flex-wrap items-center gap-2">
              <Chip tone="pip">buyer · Peep</Chip>
              <Chip tone="bolt">seller · Bolt</Chip>
              <Chip tone="ref">referee · Referee</Chip>
            </span>
            {snapshot ? <ExternalLink href={`https://stellar.expert/explorer/testnet/contract/${snapshot.contractId}`}>Contract on the explorer</ExternalLink> : null}
          </div>
        </Reveal>
      </Section>

      <Section>
        <div
          className="waves overflow-hidden rounded-[28px] border border-line-2 bg-ink-2"
          style={
            {
              '--wave': 'linear-gradient(115deg, var(--texture) 35%, var(--texture-3) 100%)',
              backgroundImage: 'linear-gradient(115deg, transparent 45%, var(--glow) 100%)',
            } as CSSProperties
          }
        >
          <div className="grid items-center gap-10 px-[clamp(22px,5vw,72px)] pt-[clamp(36px,5vw,72px)] lg:grid-cols-[1.1fr_1fr]">
            <div className="flex flex-col items-start gap-7 pb-[clamp(36px,5vw,72px)]">
              <Headline text="Try to break" accent="the guardrail." />
              <ul className="flex flex-col gap-3 text-[17px] text-fg-2">
                {['Play a corrupt referee and propose any award', 'The clamp and the payout run in your browser', 'No wallet and no keys needed'].map((line) => (
                  <li key={line} className="flex items-center gap-3">
                    <Icon name="check" className="h-[18px] w-[18px] shrink-0 text-ref" />
                    {line}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-3.5">
                <Link href="/play" className="btn btn-ref">
                  Open the sandbox
                </Link>
                <Link href="/console" className="btn">
                  Read the API
                </Link>
              </div>
            </div>
            {featured ? (
              <Reveal className="-mb-10 self-end">
                <MiniReceipt job={featured} />
              </Reveal>
            ) : null}
          </div>
        </div>
      </Section>
    </>
  );
}
