import { amount } from '@/lib/format';
import { disputeSettlement } from '@/lib/rules';
import type { Receipt } from '@/lib/types';

import { CopyButton } from './copy';
import { Hash } from './ui';

/// The ruling as a receipt. The money lines are the ones the chain paid; the
/// split is recomputed with the contract's own arithmetic and must agree.
export function ReceiptCard({ job }: { job: Receipt }) {
  const arbitration = job.arbitration;
  if (!arbitration) return null;
  const { money, verdict, ruling } = arbitration;
  const recomputed = disputeSettlement({
    amount: BigInt(money.amount),
    bond: BigInt(money.bond),
    fee: BigInt(money.arbitrationFee),
    sellerAwardBps: verdict.sellerAwardBps,
  });
  const agrees =
    recomputed.sellerAmount.toString() === money.sellerAmount && recomputed.buyerAmount.toString() === money.buyerAmount;
  const curl = `curl -s http://127.0.0.1:8787/api/jobs/${job.jobId} | jq '.receipt.arbitration.verdict'`;

  return (
    <div className="panel-sunk relative border-dashed p-5 font-mono text-[12.5px] leading-[1.9]">
      <span className="anim-stamp absolute right-5 top-4 border-2 border-ref px-2 py-0.5 text-[11px] font-bold tracking-[0.14em] text-ref">
        SETTLED ON CHAIN
      </span>
      <dl className="grid grid-cols-[150px_minmax(0,1fr)] gap-x-4 pr-28 max-sm:grid-cols-1 max-sm:pr-0">
        <dt className="text-fg-3">job</dt>
        <dd>{job.jobId}</dd>
        <dt className="text-fg-3">termsHash</dt>
        <dd>
          <Hash value={job.termsHash} head={10} tail={6} />
        </dd>
        {job.deliverable ? (
          <>
            <dt className="text-fg-3">deliverableHash</dt>
            <dd>
              <Hash value={job.deliverable.hash} head={10} tail={6} />
            </dd>
          </>
        ) : null}
        {job.disputeHash ? (
          <>
            <dt className="text-fg-3">disputeHash</dt>
            <dd>
              <Hash value={job.disputeHash} head={10} tail={6} />
            </dd>
          </>
        ) : null}
        <dt className="text-fg-3">verdict digest</dt>
        <dd className={arbitration.certified ? 'text-ref' : 'text-fail'}>
          <Hash value={arbitration.digest} head={10} tail={6} />
        </dd>
        <dt className="text-fg-3">signed by</dt>
        <dd>
          <Hash value={job.arbiter} kind="address" />
          <span className="ml-2 text-fg-3">· {arbitration.model}, authorised by the referee&apos;s key on chain</span>
        </dd>
        <dt className="text-fg-3">certification</dt>
        <dd className={arbitration.certified ? 'text-ref' : 'text-fail'}>
          {arbitration.certified
            ? '✓ off-chain digest == on-chain verdict_digest'
            : '✕ the contract disagrees with this digest; do not rely on this ruling'}
        </dd>
        <dt className="text-fg-3">award</dt>
        <dd className="text-ref">
          {verdict.sellerAwardBps} bps · {(verdict.sellerAwardBps / 100).toFixed(2)}%
          <span className="text-fg-3">
            {' '}
            · band {ruling.band.lowBps}–{ruling.band.highBps}, offers {ruling.offers.lowBps}–{ruling.offers.highBps}
          </span>
        </dd>
        <dt className="text-fg-3">resolved in</dt>
        <dd>
          {arbitration.tx ? <Hash value={arbitration.tx.hash} kind="tx" head={10} tail={6} /> : '—'}
        </dd>
      </dl>
      <div className="perforation my-4" />
      <dl className="grid grid-cols-[150px_minmax(0,1fr)] gap-x-4 max-sm:grid-cols-1">
        <dt className="text-fg-3">escrowed</dt>
        <dd className="num">{amount(money.amount)} USDC</dd>
        <dt className="text-fg-3">to seller</dt>
        <dd className="num text-bolt">
          {amount(money.sellerAmount)} USDC
          <span className="text-fg-3"> · incl. {amount(money.bondToSeller)} of the bond</span>
        </dd>
        <dt className="text-fg-3">to buyer</dt>
        <dd className="num text-pip">{amount(money.buyerAmount)} USDC</dd>
        <dt className="text-fg-3">arbitration fee</dt>
        <dd className="num">
          {amount(money.arbitrationFee)} USDC <span className="text-fg-3">· {money.arbitrationFeeBps} bps, loser pays</span>
        </dd>
        <dt className="text-fg-3">dispute bond</dt>
        <dd className="num">
          {amount(money.bond)} USDC <span className="text-fg-3">· 5%</span>
        </dd>
        <dt className="text-fg-3">math check</dt>
        <dd className={agrees ? 'text-ref' : 'text-fail'}>
          {agrees
            ? '✓ disputeSettlement reproduces these payouts to the unit'
            : '✕ payouts differ from disputeSettlement'}
        </dd>
      </dl>
      <div className="mt-5 flex items-start justify-between gap-3 border bg-ink px-4 py-3 hairline">
        <code className="min-w-0 overflow-x-auto whitespace-pre text-[12px] text-fg-2">
          <span className="text-fg-3"># Verify it yourself</span>
          {'\n'}
          {curl}
        </code>
        <CopyButton value={curl} label="Copy the verify command" />
      </div>
    </div>
  );
}
