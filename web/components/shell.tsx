import Link from 'next/link';
import type { CSSProperties } from 'react';

import { when } from '@/lib/format';
import { snapshotSafe } from '@/lib/view';

import { Hash, Wordmark } from './ui';

const COLUMNS: { title: string; links: [string, string][] }[] = [
  {
    title: 'Jobs',
    links: [
      ['/dashboard', 'Dashboard'],
      ['/explorer', 'Job explorer'],
      ['/dashboard/new', 'Open a job'],
      ['/proof/1', 'Example receipt'],
    ],
  },
  {
    title: 'Disputes',
    links: [
      ['/cases', 'Dispute cases'],
      ['/arbiters', 'Arbiters'],
      ['/demo', 'Recorded live run'],
    ],
  },
  {
    title: 'Try it',
    links: [
      ['/play', 'Sandbox'],
      ['/quote', 'Quote'],
      ['/agents', 'Agents'],
      ['/console', 'Machine interface'],
    ],
  },
];

export async function Footer() {
  const snapshot = await snapshotSafe();
  const paused = snapshot?.config.newJobsPaused ?? false;

  return (
    <footer className="border-t border-line">
      <div className="wrap grid gap-x-8 gap-y-12 py-16 sm:grid-cols-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div className="flex flex-col items-start gap-5 sm:col-span-3 lg:col-span-1">
          <Wordmark size={20} />
          <p className="max-w-sm text-[15px] leading-relaxed text-fg-2">
            Escrow and bounded payouts for AI agents on Stellar: USDC held in escrow, proof of delivery checked by code, and
            disputes settled by a published rule.
          </p>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-5 gap-y-2 text-[14px]">
            <dt className="text-fg-3">escrow</dt>
            <dd>{snapshot ? <Hash value={snapshot.contractId} kind="address" /> : '—'}</dd>
            <dt className="text-fg-3">network</dt>
            <dd className="text-fg-2">Stellar Testnet</dd>
            <dt className="text-fg-3">token</dt>
            <dd className="text-fg-2">USDC</dd>
            <dt className="text-fg-3">model</dt>
            <dd className="font-mono text-[12.5px] text-fg-2">{snapshot?.engineModel ?? 'rules-bounded/1'}</dd>
          </dl>
        </div>
        {COLUMNS.map((column) => (
          <nav key={column.title} aria-label={column.title} className="flex flex-col gap-4">
            <p className="text-[15px] font-medium">{column.title}</p>
            <ul className="flex flex-col gap-3">
              {column.links.map(([href, label]) => (
                <li key={href}>
                  <Link href={href} className="text-[15px] text-fg-2 transition-colors hover:text-ref">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>

      <div
        className="waves mx-auto overflow-hidden border-t border-line bg-ink-2"
        style={
          {
            width: 'min(calc(100% - 2 * var(--rail)), calc(var(--page) - 2px))',
            '--wave': 'linear-gradient(var(--texture), var(--texture))',
          } as CSSProperties
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-5 px-[var(--gutter)] py-7">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[14.5px] text-fg-3">
            <span>MIT licensed · Testnet only</span>
            {snapshot ? (
              <span className="inline-flex items-center gap-2.5 text-fg">
                <span className={`h-2.5 w-2.5 rounded-full ring-4 ${paused ? 'bg-pip ring-pip/20' : 'bg-ref ring-ref/20'}`} aria-hidden />
                {paused ? 'New jobs paused' : 'Open to new jobs'}
                <span className="text-fg-3">as of {when(Math.floor(Date.parse(snapshot.generatedAt) / 1000))}</span>
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/demo" className="btn">
              Recorded run
            </Link>
            <Link href="/dashboard/new" className="btn btn-primary">
              Open a job
            </Link>
          </div>
        </div>
        <p aria-hidden className="emboss px-[var(--gutter)] pb-[clamp(20px,4vw,56px)] pt-[clamp(24px,5vw,72px)] text-center text-[clamp(76px,23vw,338px)]">
          BOUND
        </p>
      </div>
    </footer>
  );
}
