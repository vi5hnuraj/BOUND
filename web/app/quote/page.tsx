import { snapshotSafe } from '@/lib/view';
import { amount, pct } from '@/lib/format';

import { QuoteCalculator } from '@/components/quote-calculator';
import { Eyebrow, Notice } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Quote',
  description: 'Work out what a job pays on acceptance, and what a dispute pays under the contract rules.',
};

export default function QuotePage() {
  const snapshot = snapshotSafe();
  if (!snapshot) {
    return (
      <div className="wrap py-16">
        <Notice tone="pip">No snapshot on record. Run <code className="font-mono">npm run demo</code> in engine/ to write one.</Notice>
      </div>
    );
  }
  return (
    <div className="wrap flex flex-col gap-8 pb-24 pt-10">
      <header className="flex flex-col gap-3">
        <Eyebrow tone="ref">Quote</Eyebrow>
        <h1 className="h2">What a job pays. What a dispute pays.</h1>
        <p className="lede">
          Fees lock when the job is created. This page runs the same integer arithmetic as the contract, so you can see the
          numbers before anyone signs. Platform fee {pct(snapshot.config.platformFeeBps)} · arbitration{' '}
          {pct(snapshot.config.arbitrationFeeBps)} with a floor of {amount(snapshot.config.arbitrationFeeFloor)} USDC ·
          protocol cut {pct(snapshot.config.protocolCutBps)} of fees.
        </p>
      </header>

      <QuoteCalculator
        platformFeeBps={snapshot.config.platformFeeBps}
        arbitrationFeeBps={snapshot.config.arbitrationFeeBps}
        arbitrationFeeFloor={snapshot.config.arbitrationFeeFloor}
        maxJobAmount={snapshot.config.maxJobAmount}
      />
    </div>
  );
}
