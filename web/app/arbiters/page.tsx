import Link from 'next/link';

import { CopyButton } from '@/components/copy';
import { Body, Panel } from '@/components/records';
import { Reveal } from '@/components/reveal';
import { Chip, Hash, KeyTile, KeyValue, NoSnapshot, Notice, PageHero, PanelHead, Rows, Section, SectionHead, Stat } from '@/components/ui';
import type { IconName } from '@/components/icons';
import { amount, pct } from '@/lib/format';
import { snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Arbiters',
  description: 'Who may rule on a dispute, and what the contract stops them from doing.',
};

const BOUNDS: [IconName, string, string][] = [
  ['key', 'One signer', 'Only the arbiter recorded on the job can call resolve, and it must authorise the call itself.'],
  ['hash', 'Pinned evidence', 'The verdict binds the dispute hash pinned at dispute time, a rationale hash, and a validity window.'],
  ['quote', 'Seller heard first', 'No ruling can issue before the seller has answered or its 7-day response window has closed.'],
  ['clock', 'A closing window', 'No ruling can issue after the 7-day arbitration window past the close of evidence.'],
  ['sliders', 'Inside the offers', "The award must fall inside the parties' final offers, and at most 10,000 bps."],
  ['check', 'Digest and payout together', 'The contract records a verdict digest bound to its own address and every field, and pays out in the same transaction.'],
];

export default async function ArbitersPage() {
  const snapshot = await snapshotSafe();
  if (!snapshot) return <NoSnapshot />;
  const { config } = snapshot;
  const ruled = snapshot.jobs.filter((job) => job.arbitration !== undefined);
  const house = snapshot.roles.arbiter;
  const command = `stellar contract invoke \\
  --id ${snapshot.contractId} \\
  --source-account <your identity> --network testnet -- \\
  list_arbiter \\
  --arbiter <your G address> \\
  --fee_bps 300 \\
  --metadata_uri "https://example.org/arbiter.json"`;

  return (
    <>
      <PageHero
        kicker="Arbiters"
        title="One judge per job,"
        accent="named when the job opens."
        actions={
          <>
            <Link href="/cases" className="btn btn-ref">
              Read the cases
            </Link>
            <Link href="/explorer" className="btn">
              All jobs
            </Link>
          </>
        }
        aside={
          <div className="stage">
            <div className="stage-in p-[clamp(18px,2vw,26px)]">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[14px] text-fg-3">House arbiter</p>
                  <p className="mt-0.5 text-[30px] font-semibold leading-tight tracking-[-0.035em]">{house.name}</p>
                </div>
                <Chip tone="ref">current default</Chip>
              </div>
              <Rows className="mt-4 border-t border-line">
                <KeyValue label="Address">
                  <Hash value={house.address} kind="address" />
                </KeyValue>
                <KeyValue label="Fee">
                  {pct(config.arbitrationFeeBps)} of the job, at least {amount(config.arbitrationFeeFloor)} USDC
                </KeyValue>
                <KeyValue label="Ruled so far">{ruled.length} jobs</KeyValue>
              </Rows>
            </div>
          </div>
        }
      >
        A job names its arbiter at creation: the house arbiter at the house fee, or any listed arbiter at its own listed fee.
        Neither party may judge its own job.
      </PageHero>

      <Body>
        <div className="mesh grid-cols-2 lg:grid-cols-4">
          <Stat label="Platform fee" value={pct(config.platformFeeBps)} sub="cap 5%" />
          <Stat label="Arbitration fee" value={pct(config.arbitrationFeeBps)} sub="cap 10%" />
          <Stat label="Fee floor" value={amount(config.arbitrationFeeFloor)} sub="USDC, owner-set minimum" />
          <Stat label="Dispute bond" value="5%" sub="posted by the buyer" />
        </div>
        <Panel>
          <PanelHead icon="coins" title="Who pays the referee" />
          <Rows>
            <KeyValue label="Fee">
              {pct(config.arbitrationFeeBps)} of the job, raised to the {amount(config.arbitrationFeeFloor)} USDC floor when the rate
              is not zero, never more than the job amount
            </KeyValue>
            <KeyValue label="Who pays">The loser pays, in proportion to the share it lost. A side only pays out of what it receives.</KeyValue>
            <KeyValue label="Protocol cut">{pct(config.protocolCutBps)} of the fee; the rest is the referee&apos;s, pulled from the escrow</KeyValue>
            <KeyValue label="Changes">
              Fees lock when a job is created. A change to the fee schedule reaches only jobs created afterwards.
            </KeyValue>
          </Rows>
        </Panel>
      </Body>

      <Section className="flex flex-col gap-9">
        <SectionHead title="What bounds" accent="a ruling.">
          The referee calls resolve from its own account, and the contract checks every field of the verdict before paying out.
        </SectionHead>
        <Reveal className="mesh sm:grid-cols-2 lg:grid-cols-3">
          {BOUNDS.map(([icon, title, body]) => (
            <div key={title} className="flex flex-col gap-4 p-[clamp(18px,2.2vw,28px)]">
              <KeyTile icon={icon} />
              <h3 className="h3">{title}</h3>
              <p className="text-[15px] leading-relaxed text-fg-2">{body}</p>
            </div>
          ))}
        </Reveal>
        <Notice tone="ref">If no ruling comes, anyone can settle the dispute at the midpoint with no fee, and the bond goes back.</Notice>
      </Section>

      <Section>
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.15fr]">
          <div className="flex flex-col gap-5">
            <SectionHead title="List yourself" accent="as an arbiter.">
              Any Stellar account can list itself with its own fee, capped at 10%, and a metadata URI. Listing is a single call
              from the arbiter&apos;s own account.
            </SectionHead>
            <p className="text-[15px] leading-relaxed text-fg-3">
              A buyer then opens a job with <code className="font-mono text-[13.5px] text-fg-2">create_job_with_arbiter</code> and
              names you. A fee change reaches only jobs created after it. Delisting stops new jobs naming you; jobs already
              assigned to you still need your ruling.
            </p>
          </div>
          <Reveal className="stage min-w-0">
            <div className="stage-in">
              <div className="flex items-center justify-between gap-4 border-b border-line bg-panel px-5 py-3.5">
                <span className="text-[14px] text-fg-2">list_arbiter</span>
                <CopyButton value={command} label="Copy the listing command" />
              </div>
              <pre className="code !rounded-none !border-0 !p-5">{command}</pre>
            </div>
          </Reveal>
        </div>
        <p className="mt-9 text-[14px] leading-relaxed text-fg-3">
          Listed arbiters are recorded on chain per arbiter; the snapshot does not enumerate them. The house arbiter is the only
          one on record for these jobs. Check an address with <code className="font-mono text-[13px] text-fg-2">get_arbiter_listing</code>.
        </p>
      </Section>
    </>
  );
}
