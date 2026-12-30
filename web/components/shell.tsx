import Link from 'next/link';

import { getSnapshot } from '@/lib/store';
import type { Snapshot } from '@/lib/types';

import { Hash, Wordmark } from './ui';

const NAV = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/demo', label: 'Demo' },
  { href: '/play', label: 'Sandbox' },
  { href: '/agents', label: 'Agents' },
  { href: '/cases', label: 'Cases' },
  { href: '/explorer', label: 'Explorer' },
  { href: '/arbiters', label: 'Arbiters' },
  { href: '/quote', label: 'Quote' },
  { href: '/console', label: 'Console' },
];

export function Header() {
  return (
    <header className="sticky top-0 z-30 border-b bg-ink/80 backdrop-blur hairline">
      <div className="wrap flex h-16 items-center gap-6">
        <Link href="/" aria-label="Bound home" className="shrink-0">
          <Wordmark />
        </Link>
        <nav aria-label="Main" className="ml-auto hidden min-w-0 items-center gap-0.5 text-[13.5px] text-fg-2 lg:flex">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className="inline-flex shrink-0 items-center px-2.5 py-2 transition-colors hover:text-fg">
              {item.label}
            </Link>
          ))}
        </nav>
        <Link href="/dashboard/new" className="btn btn-primary hidden xl:inline-flex">
          Open a job
        </Link>
      </div>
      <nav aria-label="Main mobile" className="wrap flex gap-1 overflow-x-auto border-t px-2 py-1.5 text-[13px] text-fg-2 hairline lg:hidden">
        {NAV.map((item) => (
          <Link key={item.href} href={item.href} className="shrink-0 px-2.5 py-1 hover:text-fg">
            {item.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

export function Footer() {
  let snapshot: Snapshot | null;
  try {
    snapshot = getSnapshot();
  } catch {
    snapshot = null;
  }
  return (
    <footer className="mt-24 border-t hairline">
      <div className="wrap grid gap-8 py-12 md:grid-cols-[1.2fr_1fr_1fr]">
        <div className="flex flex-col gap-3">
          <Wordmark size={18} />
          <p className="max-w-sm text-[14px] text-fg-3">
            Bounded settlement for agent-to-agent commerce: payment into escrow, proof of delivery and dispute settlement by
            published rule, in stablecoins on Stellar.
          </p>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">
          <dt className="label self-center">escrow</dt>
          <dd>{snapshot ? <Hash value={snapshot.contractId} kind="address" /> : '—'}</dd>
          <dt className="label self-center">network</dt>
          <dd className="font-mono text-fg-2">Stellar Testnet</dd>
          <dt className="label self-center">token</dt>
          <dd className="font-mono text-fg-2">USDC</dd>
          <dt className="label self-center">model</dt>
          <dd className="font-mono text-fg-2">{snapshot?.engineModel ?? 'rules-bounded/1'}</dd>
        </dl>
        <div className="flex flex-col gap-2 text-[14px] text-fg-2">
          <Link className="link w-fit" href="/console">
            Machine interface
          </Link>
          <Link className="link w-fit" href="/explorer">
            Job explorer
          </Link>
          <Link className="link w-fit" href="/proof/1">
            Example receipt
          </Link>
          <p className="mt-2 text-[12px] text-fg-3">Testnet only · MIT licensed</p>
        </div>
      </div>
    </footer>
  );
}
