import { notFound } from 'next/navigation';

import { MandateConsole } from '@/components/mandate-console';
import { Body } from '@/components/records';
import { NoSnapshot, PageHero, Section } from '@/components/ui';
import { snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Approve an agent',
  description: 'Review what an agent asks for and approve its key with your passkey.',
  robots: { index: false },
};

/// Pair link from an agent: /agents/pair/<CODE>. The agent printed the code;
/// the owner reviews the limits and approves the on-chain mandate here with a
/// passkey.
export default async function PairPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[0-9A-Za-z]{4}-?[0-9A-Za-z]{4}$/.test(code)) notFound();
  const snapshot = await snapshotSafe();
  if (!snapshot) return <NoSnapshot />;
  return (
    <>
      <PageHero kicker="Agents · pair request" title="Approve an agent." accent="With your passkey.">
        The agent printed a pair code. Check the limits below, then approve: the browser signs one on-chain call with your
        passkey and the agent key gets its mandate.
      </PageHero>
      <Body>
        <Section>
          <MandateConsole
            engineUrl={process.env['NEXT_PUBLIC_ENGINE_URL'] ?? 'http://127.0.0.1:8787'}
            defaultSeller={snapshot.roles.seller?.address ?? ''}
            defaultAgent=""
            pairCode={code.toUpperCase()}
          />
        </Section>
      </Body>
    </>
  );
}
