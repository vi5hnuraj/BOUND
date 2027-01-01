import Link from 'next/link';
import type { ReactNode } from 'react';

import { ago, amount, pct, when } from '@/lib/format';
import type { ActivityEntry, Snapshot, Step } from '@/lib/types';

import { Icon } from './icons';
import { ActorChip, Hash, KeyValue, Rows } from './ui';

/// The body of an inner page, directly under its opening card.
export function Body({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`wrap flex flex-col gap-5 pb-[clamp(48px,6vw,88px)] pt-5 ${className}`}>{children}</div>;
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`panel flex min-w-0 flex-col gap-5 p-[clamp(18px,2.2vw,28px)] ${className}`}>{children}</div>;
}

/// A table that owns its card: head on top, sideways scroll inside.
export function TablePanel({ head, children, minWidth = 640 }: { head?: ReactNode; children: ReactNode; minWidth?: number }) {
  return (
    <div className="panel min-w-0 overflow-hidden">
      {head ? <div className="border-b border-line p-[clamp(18px,2.2vw,28px)] pb-5">{head}</div> : null}
      <div className="overflow-x-auto">
        <table className="table" style={{ minWidth }}>
          {children}
        </table>
      </div>
    </div>
  );
}

/// What the agents signed, newest first.
/// `recorded` holds the jobs that have a page. Entry job 0 is not about a job at all.
export function ActivityList({ entries, base, recorded }: { entries: ActivityEntry[]; base: '/explorer' | '/dashboard/jobs'; recorded: number[] }) {
  if (entries.length === 0) return <p className="text-[14.5px] text-fg-3">No activity yet.</p>;
  return (
    <ul className="flex flex-col divide-y divide-line">
      {entries.map((entry, index) => (
        <li key={`${entry.at}-${entry.tx ?? index}`} className="flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center gap-2.5 text-[14.5px]">
            <ActorChip actor={entry.actor} />
            <span className="min-w-0 text-fg">{entry.action}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-fg-3">
            {recorded.includes(entry.jobId) ? (
              <Link href={`${base}/${entry.jobId}`} className="link !text-fg-2">
                job #{entry.jobId}
              </Link>
            ) : entry.jobId > 0 ? (
              <span>job #{entry.jobId}</span>
            ) : null}
            {entry.tx ? <Hash value={entry.tx} kind="tx" head={8} tail={6} /> : null}
            <span className="ml-auto">{ago(entry.at)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/// One on-chain step on the thread that joins a job together.
export function StepItem({ step, last = false, children }: { step: Step; last?: boolean; children?: ReactNode }) {
  const ruling = step.label === 'resolve';
  return (
    <li className={`flex gap-4 ${last ? '' : 'pb-6'}`}>
      <span className={`node ${ruling ? 'node-ref' : ''}`}>
        <Icon name={ruling ? 'scale' : 'check'} className="h-3 w-3" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="text-[15.5px] font-medium">{step.label}</span>
          <ActorChip actor={step.actor} />
          <span className="text-[13px] text-fg-3 sm:ml-auto">{when(Math.floor(Date.parse(step.at) / 1000))}</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-fg-3">
          <Hash value={step.tx} kind="tx" head={12} tail={6} />
          {step.ledger ? <span className="num">ledger {step.ledger}</span> : null}
        </div>
        {children}
      </div>
    </li>
  );
}

/// Raw data behind a disclosure, for readers who want the source.
export function RawJson({ title, children }: { title: string; children: string }) {
  return (
    <details className="panel group overflow-hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-[clamp(18px,2.2vw,28px)] py-5 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-3">
          <Icon name="braces" className="h-[18px] w-[18px] text-ref" />
          {title}
        </span>
        <Icon name="chevron" className="h-4 w-4 text-fg-3 transition-transform group-open:rotate-180" />
      </summary>
      <pre className="code max-h-[440px] overflow-auto !rounded-none !border-x-0 !border-b-0">{children}</pre>
    </details>
  );
}

export function Balances({ snapshot }: { snapshot: Snapshot }) {
  return (
    <Rows>
      {Object.entries(snapshot.balances).map(([key, value]) => (
        <div key={key} className="flex items-center justify-between gap-4 py-2.5 text-[14.5px]">
          <dt className="text-fg-2">{key}</dt>
          <dd className="font-medium num">{amount(value)} USDC</dd>
        </div>
      ))}
    </Rows>
  );
}

export function Guardrails({ snapshot }: { snapshot: Snapshot }) {
  const { config } = snapshot;
  return (
    <Rows>
      <KeyValue label="Platform fee">
        {pct(config.platformFeeBps)} <span className="text-fg-3">· cap 5%</span>
      </KeyValue>
      <KeyValue label="Arbitration">
        {pct(config.arbitrationFeeBps)} <span className="text-fg-3">· floor {amount(config.arbitrationFeeFloor)} USDC</span>
      </KeyValue>
      <KeyValue label="Job cap">{amount(config.maxJobAmount)} USDC per job</KeyValue>
      <KeyValue label="New jobs">{config.newJobsPaused ? 'paused' : 'open'}</KeyValue>
    </Rows>
  );
}
