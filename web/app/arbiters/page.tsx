import Link from 'next/link';

import { amount, pct } from '@/lib/format';
import { snapshotSafe } from '@/lib/view';

import { Chip, Eyebrow, Hash, KeyValue, Notice, Stat } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default function ArbitersPage() {
  const snapshot = snapshotSafe();
  if (!snapshot) {
    return (
      <div className="wrap py-16">
        <Notice tone="pip">No snapshot on record. Run the demo in engine/ to write one.</Notice>
      </div>
    );
  }
  const config = snapshot.config;
  const ruled = snapshot.jobs.filter((job) => job.arbitration !== undefined);
  const house = snapshot.roles.arbiter;

  return (
    <div className="wrap flex flex-col gap-10 py-10">
      <header className="flex flex-col gap-3">
        <Eyebrow tone="ref">Arbiters</Eyebrow>
        <h1 className="h2">One judge per job, named when the job opens.</h1>
        <p className="lede">
          A job names its arbiter at creation: the house arbiter at the house fee, or any listed arbiter at its own listed fee.
          Neither party may judge its own job. The referee signs nothing secret into the escrow: it calls resolve from its own
          account, and the contract checks every field of the verdict before paying out.
        </p>
      </header>

      <section className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="panel flex flex-col gap-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Eyebrow>House arbiter</Eyebrow>
            <Chip tone="ref">current default</Chip>
          </div>
          <h2 className="text-[26px] font-light tracking-tight">{house.name}</h2>
          <dl className="flex flex-col gap-2">
            <KeyValue label="address">
              <Hash value={house.address} kind="address" head={12} tail={8} />
            </KeyValue>
            <KeyValue label="fee">
              {pct(config.arbitrationFeeBps)} of the job, raised to the {amount(config.arbitrationFeeFloor)} USDC floor when the rate is not zero, never more than the job amount
            </KeyValue>
            <KeyValue label="who pays">The loser pays, in proportion to the share it lost. A side only pays out of what it receives.</KeyValue>
            <KeyValue label="protocol cut">{pct(config.protocolCutBps)} of the fee; the rest is the referee&apos;s, pulled from the escrow</KeyValue>
            <KeyValue label="jobs on record">{ruled.length} ruled</KeyValue>
          </dl>
          <p className="text-[13px] leading-relaxed text-fg-2">
            Fees lock when a job is created. A change to the fee schedule reaches only jobs created afterwards, never a job
            already in flight.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-px self-start bg-line hairline">
          <div className="bg-panel">
            <Stat label="platform fee" value={pct(config.platformFeeBps)} sub="cap 5%" />
          </div>
          <div className="bg-panel">
            <Stat label="arbitration fee" value={pct(config.arbitrationFeeBps)} sub="cap 10%" />
          </div>
          <div className="bg-panel">
            <Stat label="fee floor" value={`${amount(config.arbitrationFeeFloor)} USDC`} sub="owner-set minimum" />
          </div>
          <div className="bg-panel">
            <Stat label="dispute bond" value="5%" sub="posted by the buyer" />
          </div>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="panel flex flex-col gap-4 p-6">
          <Eyebrow>List yourself as an arbiter</Eyebrow>
          <p className="text-[14px] leading-relaxed text-fg-2">
            Any Stellar account can list itself with its own fee (capped at 10%) and a metadata URI. Listing is a single call
            from the arbiter&apos;s own account:
          </p>
          <pre className="code text-[12px]">{`stellar contract invoke \\
  --id ${snapshot.contractId} \\
  --source-account <your identity> --network testnet -- \\
  list_arbiter \\
  --arbiter <your G address> \\
  --fee_bps 300 \\
  --metadata_uri "https://example.org/arbiter.json"`}</pre>
          <p className="text-[13px] leading-relaxed text-fg-2">
            A buyer then opens a job with <code className="font-mono text-[12px]">create_job_with_arbiter</code> and names you.
            A fee change reaches only jobs created after it. Delisting stops new jobs naming you; jobs already assigned to you
            still need your ruling.
          </p>
        </div>
        <div className="panel flex flex-col gap-4 p-6">
          <Eyebrow>What bounds a ruling</Eyebrow>
          <ol className="flex flex-col gap-2 text-[14px] text-fg-2">
            <li>1. Only the arbiter recorded on the job can call resolve, and it must authorise the call itself.</li>
            <li>2. The verdict binds the dispute hash pinned at dispute time, a rationale hash, and a validity window.</li>
            <li>3. No ruling can issue before the seller has answered or its 7-day response window has closed.</li>
            <li>4. No ruling can issue after the 7-day arbitration window past the close of evidence.</li>
            <li>5. The award must fall inside the parties&apos; final offers, and at most 10,000 bps.</li>
            <li>6. The contract records a verdict digest bound to its own address and every field, and pays out in the same transaction.</li>
            <li>7. If no ruling comes, anyone can settle the dispute at the midpoint with no fee, and the bond goes back.</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <Link href="/cases" className="btn">
              Cases
            </Link>
            <Link href="/explorer" className="btn">
              Jobs
            </Link>
          </div>
        </div>
      </section>

      <Notice tone="pip">
        Listed arbiters are recorded on chain per arbiter; the snapshot does not enumerate them. The house arbiter is the only
        one on record for these jobs. Check an address with <code className="font-mono">get_arbiter_listing</code>.
      </Notice>
    </div>
  );
}
