import Link from 'next/link';

import { QuoteCalculator } from '@/components/quote-calculator';
import { Body } from '@/components/records';
import { Chip, NoSnapshot, PageHero } from '@/components/ui';
import { amount, pct } from '@/lib/format';
import { snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Quote',
  description: 'Work out what a job pays on acceptance, and what a dispute pays under the contract rules.',
};

export default async function QuotePage() {
  const snapshot = await snapshotSafe();
  if (!snapshot) return <NoSnapshot />;
  const { config } = snapshot;
  return (
    <>
      <PageHero
        kicker="Quote"
        title="What a job pays."
        accent="What a dispute pays."
        meta={
          <>
            <Chip>platform fee {pct(config.platformFeeBps)}</Chip>
            <Chip>
              arbitration {pct(config.arbitrationFeeBps)}, floor {amount(config.arbitrationFeeFloor)} USDC
            </Chip>
            <Chip>protocol cut {pct(config.protocolCutBps)} of fees</Chip>
          </>
        }
      >
        Fees lock when the job is created. This page runs the same integer arithmetic as the contract, so you can see the
        numbers before anyone signs.
      </PageHero>

      <Body>
        <QuoteCalculator
          platformFeeBps={config.platformFeeBps}
          arbitrationFeeBps={config.arbitrationFeeBps}
          arbitrationFeeFloor={config.arbitrationFeeFloor}
          maxJobAmount={config.maxJobAmount}
        />
        <p className="text-center text-[14.5px] text-fg-3">
          Happy with the numbers?{' '}
          <Link href="/dashboard/new" className="link">
            Open a job
          </Link>{' '}
          or{' '}
          <Link href="/play" className="link">
            try to push a ruling past the offers
          </Link>
          .
        </p>
      </Body>
    </>
  );
}
