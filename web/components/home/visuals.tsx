import type { ReactNode } from 'react';

import { amount, exact, heading, pct, when } from '@/lib/format';
import type { Receipt, Snapshot } from '@/lib/types';
import { actorLabel } from '@/lib/view';

import { Icon, type IconName } from '../icons';
import { Chip, Hash } from '../ui';
import { contribution } from './stage-panels';

/// Whole USDC with thousands separators, for limits that are round numbers.
const grouped = (units: string) => Number(amount(units)).toLocaleString('en-US');

/// The range the parties offered, the rule band, and where the ruling landed.
export function BandVisual({ job }: { job: Receipt }) {
  const arbitration = job.arbitration;
  if (!arbitration) return null;
  const { band, ruling, boundedBand } = arbitration;
  const at = (bps: number) => `${bps / 100}%`;
  return (
    <div className="flex flex-col gap-3 pt-16">
      <div className="relative h-24">
        <div className="absolute inset-x-0 top-10 h-3.5 rounded-full border border-line-2 bg-ink-2" />
        <div
          className="hatch-band absolute top-10 h-3.5 rounded-full border border-ref-dim"
          style={{ left: at(band.lowBps), width: at(band.highBps - band.lowBps) }}
        />
        <div
          className="absolute top-10 h-3.5 rounded-full bg-ref-fill"
          style={{ left: at(boundedBand.lowBps), width: at(boundedBand.highBps - boundedBand.lowBps) }}
        />
        <div
          className="absolute top-6 h-[46px] rounded-xl border-[1.5px] border-dashed border-pip"
          style={{ left: at(ruling.offers.lowBps), width: at(ruling.offers.highBps - ruling.offers.lowBps) }}
        />
        <div className="absolute -top-12 flex -translate-x-1/2 flex-col items-center" style={{ left: at(ruling.sellerAwardBps) }}>
          <span className="rotate-[-3deg] rounded-2xl border border-line-2 bg-key px-4 py-2 shadow-[0_4px_0_0_var(--color-key-edge),0_18px_30px_-12px_var(--drop)]">
            <span className="grad text-[30px] font-semibold leading-none tracking-[-0.04em] num">{ruling.sellerAwardBps / 100}%</span>
          </span>
          <span className="mt-1 h-[54px] w-[2px] bg-fg" />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-[14px]">
        <span className="text-fg-2">
          Buyer offered <span className="font-medium text-pip num">{ruling.offers.lowBps / 100}%</span>
        </span>
        <span className="text-fg-2">
          Checks alone gave{' '}
          <span className="font-medium text-ref num">
            {band.lowBps / 100} to {band.highBps / 100}%
          </span>
        </span>
        <span className="text-fg-2">
          Seller asked <span className="font-medium text-bolt num">{ruling.offers.highBps / 100}%</span>
        </span>
      </div>
    </div>
  );
}

/// The live contract limits, as a stacked list.
export function LimitsVisual({ snapshot }: { snapshot: Snapshot }) {
  const { config } = snapshot;
  const rows: [IconName, string, string, string][] = [
    ['lock', 'Job cap', `${amount(config.maxJobAmount)} USDC`, `${grouped(config.maxOpenValue)} open in total`],
    ['coins', 'Platform fee', pct(config.platformFeeBps), 'cap 5%'],
    ['scale', 'Arbitration', pct(config.arbitrationFeeBps), `floor ${amount(config.arbitrationFeeFloor)} USDC`],
    ['shield', 'Protocol cut', `${pct(config.protocolCutBps)} of fees`, `referral share ${pct(config.referralShareBps)}`],
    ['play', 'New jobs', config.newJobsPaused ? 'paused' : 'open', 'owner can pause'],
  ];
  return (
    <ul className="flex flex-col overflow-hidden rounded-2xl border border-line-2 bg-ink-2">
      {rows.map(([icon, label, value, note]) => (
        <li key={label} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
          <Icon name={icon} className="h-[17px] w-[17px] shrink-0 text-ref" />
          <span className="text-[14px] text-fg-2">{label}</span>
          <span className="ml-auto text-right text-[14.5px] font-medium num">{value}</span>
          <span className="hidden w-[185px] text-right text-[13px] text-fg-3 sm:block">{note}</span>
        </li>
      ))}
    </ul>
  );
}

function StepFrame({ n, title, body, children }: { n: string; title: string; body: string; children: ReactNode }) {
  return (
    <div className="dots grid h-full items-center gap-8 border-t border-line p-[clamp(20px,3.4vw,48px)] lg:grid-cols-[1fr_1.15fr] lg:gap-14">
      <div className="flex flex-col gap-3">
        <span className="font-mono text-[13px] text-ref">{n}</span>
        <h3 className="text-[clamp(22px,2.2vw,30px)] font-semibold tracking-[-0.03em]">{title}</h3>
        <p className="max-w-[46ch] text-[16px] leading-relaxed text-fg-2">{body}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div className={`rounded-2xl border border-line-2 bg-panel p-5 shadow-[0_24px_40px_-30px_var(--drop)] ${className}`}>{children}</div>
);

export function FundStep({ job, snapshot, ...copy }: { job: Receipt; snapshot: Snapshot; n: string; title: string; body: string }) {
  const create = job.steps.find((step) => step.label === 'create');
  const fund = job.steps.find((step) => step.label === 'fund');
  return (
    <StepFrame {...copy}>
      <Card className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div>
            <p className="text-[14px] text-fg-3">Held in escrow</p>
            <p className="whitespace-nowrap text-[40px] font-semibold leading-tight tracking-[-0.04em] num">
              {job.amount} <span className="text-[18px] font-medium tracking-normal text-fg-3">USDC</span>
            </p>
          </div>
          <div className="flex items-center gap-2 pb-2">
            <Chip tone="pip">{actorLabel(snapshot, job.buyer)}</Chip>
            <Icon name="arrow" className="h-4 w-4 text-fg-3" />
            <Chip>escrow</Chip>
          </div>
        </div>
        <dl className="flex flex-col divide-y divide-line border-t border-line text-[14px]">
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-fg-3">Terms hash</dt>
            <dd>
              <Hash value={job.termsHash} head={10} tail={6} />
            </dd>
          </div>
          {create ? (
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-fg-3">Created {when(Math.floor(Date.parse(create.at) / 1000))}</dt>
              <dd>
                <Hash value={create.tx} kind="tx" />
              </dd>
            </div>
          ) : null}
          {fund ? (
            <div className="flex items-center justify-between gap-4 pt-3">
              <dt className="text-fg-3">Funded {when(Math.floor(Date.parse(fund.at) / 1000))}</dt>
              <dd>
                <Hash value={fund.tx} kind="tx" />
              </dd>
            </div>
          ) : null}
        </dl>
      </Card>
    </StepFrame>
  );
}

export function DeliverStep({ job, ...copy }: { job: Receipt; n: string; title: string; body: string }) {
  return (
    <StepFrame {...copy}>
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Chip tone="bolt">deliverable</Chip>
          {job.deliverable ? <Hash value={job.deliverable.hash} head={12} tail={6} /> : null}
        </div>
        <pre className="code !text-[12px]">{job.deliverable?.text}</pre>
      </Card>
    </StepFrame>
  );
}

export function DisputeStep({ job, snapshot, ...copy }: { job: Receipt; snapshot: Snapshot; n: string; title: string; body: string }) {
  const offers = job.arbitration?.ruling.offers;
  return (
    <StepFrame {...copy}>
      <div className="flex flex-col gap-4">
        <div className="mr-[8%] rounded-2xl rounded-tl-md border border-pip-dim bg-panel p-5">
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <Chip tone="pip">{actorLabel(snapshot, job.buyer)}</Chip>
            <span className="text-[14px] text-fg-2">
              offers <span className="font-medium text-pip num">{offers ? offers.lowBps / 100 : '—'}%</span>
            </span>
          </div>
          <p className="text-[14.5px] leading-relaxed text-fg-2">{job.claim}</p>
        </div>
        <div className="ml-[8%] rounded-2xl rounded-tr-md border border-bolt-dim bg-panel p-5">
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <Chip tone="bolt">{actorLabel(snapshot, job.seller)}</Chip>
            <span className="text-[14px] text-fg-2">
              asks <span className="font-medium text-bolt num">{offers ? offers.highBps / 100 : '—'}%</span>
            </span>
          </div>
          <p className="text-[14.5px] leading-relaxed text-fg-2">{job.statement}</p>
        </div>
      </div>
    </StepFrame>
  );
}

export function RuleStep({ job, ...copy }: { job: Receipt; n: string; title: string; body: string }) {
  const arbitration = job.arbitration;
  if (!arbitration) return null;
  const { signals, ruling } = arbitration;
  return (
    <StepFrame {...copy}>
      <Card className="flex flex-col gap-4">
        {signals.criteria.map((criterion) => {
          const earned = contribution(criterion);
          return (
            <div key={criterion.id} className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-4 text-[14px]">
                <span className="min-w-0 text-fg-2">{criterion.evidence}</span>
                <span className="shrink-0 num">
                  {Math.round(earned * 100) / 100}
                  <span className="text-fg-3"> / {criterion.weight}</span>
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-line">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${(earned / criterion.weight) * 100}%`,
                    background: `var(--color-${criterion.passed ? 'ref' : criterion.kind === 'check' ? 'pip' : 'mute'}-fill)`,
                  }}
                />
              </div>
            </div>
          );
        })}
        <div className="perforation" />
        <div className="flex items-end justify-between gap-4">
          <p className="text-[14px] leading-snug text-fg-3">
            Held inside {ruling.offers.lowBps / 100} to {ruling.offers.highBps / 100}%,
            <br />
            the range both sides offered
          </p>
          <p className="grad text-[40px] font-semibold leading-none tracking-[-0.04em] num">{ruling.sellerAwardBps / 100}%</p>
        </div>
      </Card>
    </StepFrame>
  );
}

function Days({ filled, note, tone }: { filled: number; note: ReactNode; tone: string }) {
  return (
    <div className="flex w-full flex-col gap-4">
      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: 7 }, (_, day) => (
          <span
            key={day}
            className="grid h-10 place-items-center rounded-lg border text-[12.5px] num"
            style={
              day < filled
                ? { background: tone, borderColor: tone, color: 'var(--color-ink)' }
                : { borderColor: 'var(--color-line-2)', background: 'var(--color-panel)', color: 'var(--color-fg-3)' }
            }
          >
            {day + 1}
          </span>
        ))}
      </div>
      <p className="text-[13px] text-fg-2">{note}</p>
    </div>
  );
}

function CapBar({ label, bps, capBps }: { label: string; bps: number; capBps: number }) {
  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="flex justify-between text-[13px]">
        <span className="text-fg-2">{label}</span>
        <span className="num">
          {pct(bps)} <span className="text-fg-3">of {pct(capBps)} cap</span>
        </span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-line-2">
        <div className="h-full rounded-full bg-ref-fill" style={{ width: `${(bps / capBps) * 100}%` }} />
      </div>
    </div>
  );
}

/// The small picture inside each guarantee cell, keyed by its title.
export function guaranteeVisual(title: string, job: Receipt, snapshot: Snapshot): ReactNode {
  const { config } = snapshot;
  const money = job.arbitration?.money;
  switch (title) {
    case '5% dispute bond':
      return (
        <div className="flex w-full items-center justify-between gap-3">
          <span className="rounded-xl border border-line-2 bg-panel px-4 py-3">
            <span className="block text-[12.5px] text-fg-3">job</span>
            <span className="text-[19px] font-semibold tracking-tight num">{job.amount}</span>
          </span>
          <span className="flex flex-1 items-center gap-2 text-[13px] text-fg-3">
            <span className="h-px flex-1 bg-line-2" />
            5%
            <span className="h-px flex-1 bg-line-2" />
          </span>
          <span className="rounded-xl border border-pip-dim bg-panel px-4 py-3">
            <span className="block text-[12.5px] text-fg-3">bond</span>
            <span className="text-[19px] font-semibold tracking-tight text-pip num">{amount(money?.bond)}</span>
          </span>
        </div>
      );
    case '7-day seller response':
      return <Days filled={1} tone="var(--color-bolt-fill)" note={`In job #${job.jobId}, ${actorLabel(snapshot, job.seller)} answered on day 1.`} />;
    case '7-day arbitration window':
      return (
        <Days
          filled={0}
          tone="var(--color-ref-fill)"
          note={
            <>
              No ruling by day 7: settles at <span className="font-medium text-fg">50%</span>, no fee.
            </>
          }
        />
      );
    case 'Pull payments':
      return (
        <ul className="flex w-full flex-col gap-2">
          {(
            [
              ['seller', job.seller, job.withdrawals['seller'], job.withdrawals['sellerTx']],
              ['buyer', job.buyer, job.withdrawals['buyer'], job.withdrawals['buyerTx']],
            ] as const
          ).map(([key, address, units, tx]) =>
            units && tx ? (
              <li key={key} className="flex items-center gap-2.5 rounded-xl border border-line-2 bg-panel px-3 py-2.5">
                <Chip tone={key === 'buyer' ? 'pip' : 'bolt'}>{actorLabel(snapshot, address)}</Chip>
                <span className="text-[14px] font-medium num">{exact(units)}</span>
                <span className="ml-auto">
                  <Hash value={tx} kind="tx" head={4} tail={4} />
                </span>
              </li>
            ) : null,
          )}
        </ul>
      );
    case 'Fee caps and a floor':
      return (
        <div className="flex w-full flex-col gap-4">
          <CapBar label="Platform" bps={config.platformFeeBps} capBps={500} />
          <CapBar label="Arbitration" bps={config.arbitrationFeeBps} capBps={1000} />
        </div>
      );
    case 'Referees anyone can list':
      return (
        <ul className="flex w-full flex-col gap-2 text-[14px]">
          <li className="flex items-center justify-between rounded-xl border border-ref-dim bg-panel px-3.5 py-2.5">
            <span>{snapshot.roles['arbiter']?.name ?? 'Referee'} <span className="text-fg-3">· house</span></span>
            <span className="num text-ref">{pct(config.arbitrationFeeBps)}</span>
          </li>
          <li className="flex items-center justify-between rounded-xl border border-dashed border-line-2 px-3.5 py-2.5 text-fg-2">
            <span>Your Stellar account</span>
            <span className="text-fg-3">your fee, up to 10%</span>
          </li>
        </ul>
      );
    default:
      return null;
  }
}

/// The receipt that leans out of the closing card.
export function MiniReceipt({ job }: { job: Receipt }) {
  const arbitration = job.arbitration;
  if (!arbitration) return null;
  const { money, ruling } = arbitration;
  const line = (label: string, value: string, tone = '') => (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-fg-3">{label}</dt>
      <dd className={`num ${tone}`}>{value}</dd>
    </div>
  );
  return (
    <div className="stage">
      <div className="stage-in p-6">
        <div className="flex items-start justify-between gap-4">
          <p className="max-w-[24ch] text-[16px] font-medium leading-snug">{heading(job.title)}</p>
          <span className="rotate-[-6deg] whitespace-nowrap rounded-md border-2 border-ref px-2 py-0.5 text-[11.5px] font-bold tracking-wide text-ref">
            {arbitration.certified ? 'CERTIFIED' : 'UNCERTIFIED'}
          </span>
        </div>
        <dl className="mt-5 flex flex-col gap-2.5 text-[14.5px]">
          {line('Escrowed', `${exact(money.amount)} USDC`)}
          {line('Ruling', `${ruling.sellerAwardBps / 100}% to the seller`, 'text-ref')}
          <div className="perforation my-1.5" />
          {line('To the seller', `${exact(money.sellerAmount)} USDC`, 'text-bolt')}
          {line('To the buyer', `${exact(money.buyerAmount)} USDC`, 'text-pip')}
          {line('Arbitration fee', `${exact(money.arbitrationFee)} USDC`)}
        </dl>
        <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-line bg-panel px-3.5 py-2.5 text-[13px] text-fg-3">
          verdict digest
          <Hash value={arbitration.digest} head={6} tail={4} />
        </div>
      </div>
    </div>
  );
}
