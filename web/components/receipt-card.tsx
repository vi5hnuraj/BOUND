import type { ReactNode } from 'react';

import { exact } from '@/lib/format';
import { disputeSettlement } from '@/lib/rules';
import type { Receipt } from '@/lib/types';

import { CopyButton } from './copy';
import { Icon } from './icons';
import { Hash } from './ui';

function Line({ label, children, tone = '' }: { label: string; children: ReactNode; tone?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-2.5">
      <dt className="text-[14px] text-fg-3">{label}</dt>
      <dd className={`text-right text-[14.5px] num ${tone}`}>{children}</dd>
    </div>
  );
}

function Verified({ ok, good, bad }: { ok: boolean; good: string; bad: string }) {
  return (
    <p className={`flex items-start gap-2.5 text-[14px] leading-snug ${ok ? 'text-ref' : 'text-fail'}`}>
      <Icon name={ok ? 'check' : 'x'} className="mt-0.5 h-4 w-4 shrink-0" />
      {ok ? good : bad}
    </p>
  );
}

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
  const engineBase = process.env['NEXT_PUBLIC_ENGINE_URL'] ?? 'http://127.0.0.1:8787';
  const curl = `curl -s ${engineBase}/api/jobs/${job.jobId} | jq '.receipt.arbitration.verdict'`;

  return (
    <div className="stage min-w-0">
      <div className="stage-in">
        <div className="flex flex-wrap items-start justify-between gap-4 p-[clamp(18px,2.4vw,32px)] pb-0">
          <div>
            <p className="text-[14px] text-fg-3">Receipt · job #{job.jobId}</p>
            <p className="mt-1 text-[clamp(20px,1.9vw,25px)] font-semibold tracking-[-0.025em] num">
              {verdict.sellerAwardBps} bps · {(verdict.sellerAwardBps / 100).toFixed(2)}% to the seller
            </p>
            <p className="mt-1 text-[14px] text-fg-3 num">
              band {ruling.band.lowBps}–{ruling.band.highBps}, offers {ruling.offers.lowBps}–{ruling.offers.highBps}
            </p>
          </div>
          <span className="anim-stamp rotate-[-6deg] rounded-lg border-2 border-ref px-3 py-1 text-[13px] font-bold tracking-[0.06em] text-ref">
            SETTLED ON CHAIN
          </span>
        </div>

        <div className="grid gap-x-12 p-[clamp(18px,2.4vw,32px)] lg:grid-cols-2">
          <dl className="divide-y divide-line">
            <Line label="Escrowed">{exact(money.amount)} USDC</Line>
            <Line label="Dispute bond">
              {exact(money.bond)} USDC <span className="text-fg-3">· 5%</span>
            </Line>
            <Line label="To the seller" tone="font-medium text-bolt">
              {exact(money.sellerAmount)} USDC <span className="font-normal text-fg-3">· incl. {exact(money.bondToSeller)} of the bond</span>
            </Line>
            <Line label="To the buyer" tone="font-medium text-pip">
              {exact(money.buyerAmount)} USDC
            </Line>
            <Line label="Arbitration fee">
              {exact(money.arbitrationFee)} USDC <span className="text-fg-3">· {money.arbitrationFeeBps} bps, loser pays</span>
            </Line>
          </dl>
          <div className="perforation my-5 lg:hidden" />
          <dl className="divide-y divide-line">
            <Line label="Terms hash">
              <Hash value={job.termsHash} head={10} tail={6} />
            </Line>
            {job.deliverable ? (
              <Line label="Deliverable hash">
                <Hash value={job.deliverable.hash} head={10} tail={6} />
              </Line>
            ) : null}
            {job.disputeHash ? (
              <Line label="Dispute hash">
                <Hash value={job.disputeHash} head={10} tail={6} />
              </Line>
            ) : null}
            <Line label="Verdict digest">
              <Hash value={arbitration.digest} head={10} tail={6} />
            </Line>
            <Line label="Resolved in">{arbitration.tx ? <Hash value={arbitration.tx.hash} kind="tx" head={10} tail={6} /> : '—'}</Line>
            <Line label="Signed by">
              <Hash value={job.arbiter} kind="address" />
            </Line>
          </dl>
        </div>

        <div className="perforation mx-[clamp(18px,2.4vw,32px)]" />
        <div className="grid gap-3 px-[clamp(18px,2.4vw,32px)] py-6 lg:grid-cols-2 lg:gap-x-12">
          <Verified
            ok={agrees}
            good="disputeSettlement reproduces these payouts to the unit"
            bad="Payouts differ from disputeSettlement"
          />
          <Verified
            ok={arbitration.certified}
            good="Off-chain digest matches the on-chain verdict_digest"
            bad="The contract disagrees with this digest; do not rely on this ruling"
          />
          <p className="text-[13.5px] text-fg-3 lg:col-span-2">
            Ruled by {arbitration.model}, authorised by the referee&apos;s key on chain.
          </p>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-line bg-panel px-[clamp(18px,2.4vw,32px)] py-4">
          <code className="min-w-0 overflow-x-auto whitespace-pre font-mono text-[12.5px] text-fg-2">
            <span className="text-fg-3"># Verify it yourself</span>
            {'\n'}
            {curl}
          </code>
          <CopyButton value={curl} label="Copy the verify command" />
        </div>
      </div>
    </div>
  );
}
