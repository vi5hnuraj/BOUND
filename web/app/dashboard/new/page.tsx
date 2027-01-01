import Link from 'next/link';

import { NewJobBuilder } from '@/components/new-job-builder';
import { Body } from '@/components/records';
import { Chip, NoSnapshot, Notice, PageHero } from '@/components/ui';
import { amount, pct } from '@/lib/format';
import { snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Open a job',
  description: 'Write the terms, pick the checks, and let the engine fund the job on Stellar Testnet.',
};

export default async function NewJobPage() {
  const snapshot = await snapshotSafe();
  if (!snapshot) {
    return (
      <NoSnapshot>
        , then start the engine API with <code className="font-mono text-fg">npm run server</code>.
      </NoSnapshot>
    );
  }
  const { config, roles } = snapshot;
  const engineUrl = process.env['NEXT_PUBLIC_ENGINE_URL'] ?? 'http://127.0.0.1:8787';

  return (
    <>
      <PageHero
        kicker="Open a job"
        title="Write the terms. Pick the checks."
        accent="Fund it."
        meta={
          <>
            <Chip tone="pip">buyer · {roles.buyer.name}</Chip>
            <Chip tone="bolt">seller · {roles.seller.name}</Chip>
            <Chip>platform fee {pct(config.platformFeeBps)}</Chip>
            <Chip>job cap {amount(config.maxJobAmount)} USDC</Chip>
            <Chip tone={config.newJobsPaused ? 'fail' : 'ref'}>{config.newJobsPaused ? 'new jobs paused' : 'new jobs open'}</Chip>
          </>
        }
      >
        The buyer agent opens the job with a terms hash, a delivery deadline and a review window, and funds it in the same flow.
      </PageHero>

      <Body>
        {config.newJobsPaused ? (
          <Notice tone="fail">The contract owner has paused new jobs. Creation will be refused until the owner unpauses.</Notice>
        ) : null}
        <NewJobBuilder
          engineUrl={engineUrl}
          buyer={roles.buyer.address}
          seller={roles.seller.address}
          platformFeeBps={config.platformFeeBps}
          maxJobAmount={config.maxJobAmount}
        />
        <p className="text-[14px] leading-relaxed text-fg-3">
          Need the other roles&apos; actions (deliver, dispute, respond, rule, withdraw)? Use the engine API listed on the{' '}
          <Link href="/console" className="link">
            console
          </Link>
          . To pay from your own account, give an agent a budget on the{' '}
          <Link href="/agents" className="link">
            Agents
          </Link>{' '}
          page: you sign there with a passkey.
        </p>
      </Body>
    </>
  );
}
