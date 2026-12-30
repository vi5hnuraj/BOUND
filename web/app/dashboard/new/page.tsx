import Link from 'next/link';

import { snapshotSafe } from '@/lib/view';
import { amount, pct } from '@/lib/format';

import { NewJobBuilder } from '@/components/new-job-builder';
import { Eyebrow, Notice } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Open a job',
  description: 'Write the terms, pick the checks, and let the engine fund the job on Stellar Testnet.',
};

export default function NewJobPage() {
  const snapshot = snapshotSafe();
  if (!snapshot) {
    return (
      <div className="wrap py-16">
        <Notice tone="pip">
          No snapshot on record. Run <code className="font-mono">npm run demo</code> in engine/ to write one, then start the
          engine API with <code className="font-mono">npm run server</code>.
        </Notice>
      </div>
    );
  }
  const engineUrl = process.env['NEXT_PUBLIC_ENGINE_URL'] ?? 'http://127.0.0.1:8787';

  return (
    <div className="wrap flex flex-col gap-8 pb-24 pt-10">
      <header className="flex flex-col gap-3">
        <Eyebrow tone="ref">Open a job</Eyebrow>
        <h1 className="h2">Write the terms. Pick the checks. Fund it.</h1>
        <p className="lede">
          The buyer agent opens the job with a terms hash, a delivery deadline and a review window, and funds it in the same
          flow. Criteria with checks are decided exactly on the delivered bytes; criteria without a check split at the
          midpoint, held inside the offers both sides give in a dispute.
        </p>
        <div className="flex flex-wrap gap-2 text-[12.5px]">
          <span className="chip">buyer · {snapshot.roles.buyer.name}</span>
          <span className="chip chip-bolt">seller · {snapshot.roles.seller.name}</span>
          <span className="chip">platform fee {pct(snapshot.config.platformFeeBps)}</span>
          <span className="chip">job cap {amount(snapshot.config.maxJobAmount)} USDC</span>
          <span className="chip">{snapshot.config.newJobsPaused ? 'new jobs paused' : 'new jobs open'}</span>
        </div>
      </header>

      {snapshot.config.newJobsPaused ? (
        <Notice tone="fail">The contract owner has paused new jobs. Creation will be refused until the owner unpauses.</Notice>
      ) : null}

      <NewJobBuilder
        engineUrl={engineUrl}
        buyer={snapshot.roles.buyer.address}
        seller={snapshot.roles.seller.address}
        platformFeeBps={snapshot.config.platformFeeBps}
      />

      <p className="text-[12.5px] text-fg-3">
        Need the other roles&apos; actions (deliver, dispute, respond, rule, withdraw)? Use the engine API listed on the{' '}
        <Link href="/console" className="link">
          console
        </Link>
        . Browser signing is not implemented: only the local engine holds the testnet keys.
      </p>
    </div>
  );
}
