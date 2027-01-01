import Link from 'next/link';
import type { ReactNode } from 'react';

import { amount, when } from '@/lib/format';
import type { CriterionResult, MandateInfo, Receipt, Snapshot } from '@/lib/types';
import { actorLabel } from '@/lib/view';

import { Icon } from '../icons';
import { ActorChip, Chip, Hash, Ring, StateChip } from '../ui';

/// Weight a criterion contributed to the award: full or partial credit for a
/// check, half the weight when no check could decide it.
export function contribution(criterion: CriterionResult): number {
  return criterion.kind === 'check' ? criterion.weight * (criterion.credit ?? 0) : criterion.weight / 2;
}

function Tile({ label, value, sub, ring, ringLabel, tone }: { label: string; value: string; sub: string; ring: number; ringLabel: string; tone: 'ref' | 'bolt' | 'pip' }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-panel p-4">
      <div className="min-w-0">
        <p className="text-[13px] text-fg-2">{label}</p>
        <p className="mt-1 text-[24px] font-semibold tracking-[-0.03em] num">{value}</p>
        <p className="mt-0.5 text-[12.5px] text-fg-3">{sub}</p>
      </div>
      <Ring value={ring} tone={tone}>
        {ringLabel}
      </Ring>
    </div>
  );
}

const Frame = ({ children }: { children: ReactNode }) => (
  <div className="dots grid h-full gap-4 p-3.5 text-left sm:p-5 lg:grid-cols-[1.7fr_1fr]">{children}</div>
);

/// Tab 1: the recorded dispute, checks on the left and the on-chain steps on the right.
export function DisputePanel({ job }: { job: Receipt }) {
  const arbitration = job.arbitration;
  if (!arbitration) return null;
  const { signals, ruling } = arbitration;
  return (
    <Frame>
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 pt-1">
          <p className="min-w-0 text-[16px] font-medium">
            <span className="text-fg-3">#{job.jobId}</span> {job.title}
          </p>
          <StateChip state={job.state} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Tile
            label="Earned by checks"
            value={`${signals.earnedWeight} / ${signals.totalWeight}`}
            sub={`${signals.openWeight} left open`}
            ring={signals.earnedWeight / signals.totalWeight}
            ringLabel={`${Math.round((signals.earnedWeight / signals.totalWeight) * 100)}%`}
            tone="ref"
          />
          <Tile
            label="Ruled to the seller"
            value={`${amount(arbitration.money.sellerAmount, 7, 3)} USDC`}
            sub={`inside the offers, ${ruling.offers.lowBps / 100} to ${ruling.offers.highBps / 100}%`}
            ring={ruling.sellerAwardBps / 10_000}
            ringLabel={`${ruling.sellerAwardBps / 100}%`}
            tone="bolt"
          />
        </div>
        <div className="flex-1 overflow-x-auto rounded-2xl border border-line bg-panel">
          <table className="table min-w-[520px]">
            <thead>
              <tr>
                <th>Agreed criterion</th>
                <th>Check</th>
                <th>Weight</th>
                <th>Earned</th>
              </tr>
            </thead>
            <tbody>
              {signals.criteria.map((criterion) => (
                <tr key={criterion.id}>
                  <td className="text-[14px]">{criterion.text}</td>
                  <td>
                    <Chip tone={criterion.kind === 'check' ? 'ref' : 'plain'}>{criterion.check ?? 'none'}</Chip>
                  </td>
                  <td className="num text-fg-2">{criterion.weight}</td>
                  <td className="num">
                    <span className={criterion.passed ? 'text-ref' : criterion.kind === 'check' ? 'text-pip' : 'text-fg-2'}>
                      {Math.round(contribution(criterion) * 100) / 100}
                    </span>
                    {criterion.kind === 'check' ? null : <span className="ml-1.5 text-[12.5px] text-fg-3">midpoint</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4 rounded-2xl border border-ref-dim bg-panel p-5">
        <p className="text-[15px] font-medium">On-chain steps</p>
        <ol className="thread flex flex-1 flex-col justify-between gap-3">
          {job.steps.map((step) => (
            <li key={`${step.step}-${step.tx}`} className="flex items-center gap-3">
              <span className={`node ${step.label === 'resolve' ? 'node-ref' : ''}`}>
                <Icon name="check" className="h-3 w-3" />
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
                <span className="text-[14px]">
                  {step.label} <span className="text-fg-3">· {step.actor}</span>
                </span>
                <Hash value={step.tx} kind="tx" head={5} tail={4} />
              </span>
            </li>
          ))}
        </ol>
      </div>
    </Frame>
  );
}

/// Tab 2: the delegated agent key, its budget and the calls the contract refused.
export function MandatePanel({ mandate, snapshot }: { mandate: MandateInfo; snapshot: Snapshot }) {
  const spent = Number(BigInt(mandate.spent)) / Number(BigInt(mandate.totalBudget));
  const daySpent = Number(BigInt(mandate.daySpent ?? '0')) / Number(BigInt(mandate.perDayCap ?? mandate.perJobCap));
  const payment = mandate.payments?.[0];
  const closedLabel = mandate.closedAtExpiry ? 'closed at expiry' : mandate.revoked ? 'revoked by the principal' : mandate.active ? 'active' : 'closed';
  return (
    <Frame>
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 pt-1">
          <p className="text-[16px] font-medium">
            {actorLabel(snapshot, mandate.agent)} <span className="text-fg-3">· delegated agent key</span>
          </p>
          <Chip>{closedLabel}</Chip>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Tile
            label="Budget spent"
            value={`${amount(mandate.spent)} / ${amount(mandate.totalBudget)}`}
            sub="USDC held by the contract, not the key"
            ring={spent}
            ringLabel={`${Math.round(spent * 100)}%`}
            tone="pip"
          />
          <Tile
            label="Spent today"
            value={`${amount(mandate.daySpent ?? '0')} / ${amount(mandate.perDayCap ?? mandate.perJobCap)}`}
            sub="daily cap, resets every 24 hours"
            ring={daySpent}
            ringLabel="day"
            tone="ref"
          />
        </div>
        <dl className="flex flex-1 flex-col divide-y divide-line rounded-2xl border border-line bg-panel px-5 text-[14px]">
          {[
            ['Principal', <Hash key="p" value={mandate.principal} kind="address" />],
            ['Allowed seller', mandate.allowedSeller ? <Hash key="s" value={mandate.allowedSeller} kind="address" /> : 'any seller'],
            ['Cap per job', `${amount(mandate.perJobCap)} USDC`],
            ['Expires', when(mandate.expiresAt)],
            [mandate.closedAtExpiry ? 'Returned at expiry' : 'Returned on revoke', `${amount(mandate.unspentReturned)} USDC`],
            ...(payment
              ? ([['Paid API call (x402)', `${amount(payment.price)} USDC · HTTP ${payment.status}${payment.replayStatus ? `, replay ${payment.replayStatus}` : ''}`]] as [string, ReactNode][])
              : []),
          ].map(([label, value]) => (
            <div key={String(label)} className="flex flex-1 items-center justify-between gap-4 py-3">
              <dt className="text-fg-3">{label}</dt>
              <dd className="num text-right">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="flex min-w-0 flex-col gap-4 rounded-2xl border border-line-2 bg-panel p-5">
        <p className="text-[15px] font-medium">Refused by the contract, never signed</p>
        <ul className="flex flex-1 flex-col gap-3">
          {mandate.refusals.map((refusal, index) => (
            <li key={`${index}-${refusal.expected}`} className="flex flex-1 flex-col items-start justify-center gap-2 rounded-xl border border-line bg-ink-2 p-3.5">
              <Chip tone="fail">
                <Icon name="x" className="h-3 w-3" />
                {refusal.expected}
              </Chip>
              <p className="text-[13.5px] leading-snug text-fg-2">{refusal.attempt}</p>
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}

/// Tab 3: every job on record.
export function JobsPanel({ snapshot }: { snapshot: Snapshot }) {
  return (
    <div className="dots flex h-full flex-col gap-4 p-3.5 text-left sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 pt-1">
        <p className="text-[16px] font-medium">
          Every job <span className="text-fg-3">· {snapshot.jobs.length} on Stellar Testnet</span>
        </p>
        <Link href="/explorer" className="link text-[14px]">
          Open the explorer
        </Link>
      </div>
      <div className="flex-1 overflow-x-auto rounded-2xl border border-line bg-panel">
        <table className="table min-w-[720px]">
          <thead>
            <tr>
              <th>Job</th>
              <th>Amount</th>
              <th>Closed by</th>
              <th>State</th>
              <th>Last transaction</th>
            </tr>
          </thead>
          <tbody>
            {snapshot.jobs.map((job) => {
              const last = job.steps[job.steps.length - 1];
              const closing = [...job.steps].reverse().find((step) => !step.label.startsWith('withdraw'));
              return (
                <tr key={job.jobId}>
                  <td>
                    <Link href={`/explorer/${job.jobId}`} className="hover:text-ref">
                      <span className="text-fg-3">#{job.jobId}</span> {job.title}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap num">{job.amount} USDC</td>
                  <td>{closing ? <ActorChip actor={closing.actor} /> : '—'}</td>
                  <td>
                    <StateChip state={job.state} />
                  </td>
                  <td>{last ? <Hash value={last.tx} kind="tx" head={8} tail={6} /> : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
