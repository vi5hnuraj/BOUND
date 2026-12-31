'use client';

import Link from 'next/link';
import { useState, type CSSProperties } from 'react';

import { amount } from '@/lib/format';
import { arbitrationFee, disputeBond, disputeSettlement } from '@/lib/rules';

import { Icon } from '../icons';

const JOBS = [1, 2, 5, 10, 25, 50, 100, 250, 500];
const UNIT = 10_000_000n;

type Part = { label: string; units: bigint; color: string; text: string };

function Bar({ title, note, parts, total }: { title: string; note: string; parts: Part[]; total: bigint }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[16px] font-medium">{title}</p>
        <p className="text-[13.5px] text-fg-3">{note}</p>
      </div>
      <div className="flex h-12 gap-1 rounded-xl border border-line-2 bg-ink-2 p-1">
        {parts
          .filter((part) => part.units > 0n)
          .map((part) => (
            <span
              key={part.label}
              className="block min-w-[4px] rounded-lg transition-[width] duration-500 ease-out"
              style={{ width: `${(Number(part.units) / Number(total)) * 100}%`, background: part.color }}
              title={`${part.label}: ${amount(part.units, 7, 3)} USDC`}
            />
          ))}
      </div>
      <dl className="flex flex-wrap gap-x-7 gap-y-2 text-[14px]">
        {parts.map((part) => (
          <div key={part.label} className="flex items-center gap-2">
            <dt className="flex items-center gap-2 text-fg-2">
              <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: part.color }} aria-hidden />
              {part.label}
            </dt>
            <dd className={`font-medium num ${part.text}`}>{amount(part.units, 7, 3)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/// What each side takes home, accepted against disputed, on the contract's own
/// integer arithmetic.
export function PayoutBars({
  platformFeeBps,
  arbitrationFeeBps,
  arbitrationFeeFloor,
}: {
  platformFeeBps: number;
  arbitrationFeeBps: number;
  arbitrationFeeFloor: string;
}) {
  const [step, setStep] = useState(2);
  const [award, setAward] = useState(75);

  const units = BigInt(JOBS[step] ?? 5) * UNIT;
  const platformFee = (units * BigInt(platformFeeBps)) / 10_000n;
  const bond = disputeBond(units);
  const fee = arbitrationFee(units, arbitrationFeeBps, BigInt(arbitrationFeeFloor));
  const split = disputeSettlement({ amount: units, bond, fee, sellerAwardBps: award * 100 });
  const total = units + bond;

  return (
    <div className="panel grid lg:grid-cols-[1.75fr_1fr]">
      <div className="flex flex-col gap-10 p-[clamp(20px,3vw,44px)]">
        <Bar
          title="If the buyer accepts"
          note="platform fee only"
          total={total}
          parts={[
            { label: 'Seller', units: units - platformFee, color: 'var(--color-bolt-fill)', text: 'text-bolt' },
            { label: 'Platform fee', units: platformFee, color: 'var(--color-mute-fill)', text: 'text-fg' },
          ]}
        />
        <Bar
          title="If the buyer disputes"
          note={`includes the ${amount(bond, 7, 3)} USDC bond`}
          total={total}
          parts={[
            { label: 'Seller', units: split.sellerAmount, color: 'var(--color-bolt-fill)', text: 'text-bolt' },
            { label: 'Buyer', units: split.buyerAmount, color: 'var(--color-pip-fill)', text: 'text-pip' },
            { label: 'Arbitration fee', units: fee, color: 'var(--color-ref-fill)', text: 'text-ref' },
          ]}
        />
      </div>

      <div className="flex flex-col justify-center gap-9 border-line p-[clamp(20px,3vw,44px)] max-lg:border-t lg:border-l">
        <div className="flex flex-col items-center gap-4 text-center">
          <label htmlFor="payout-amount" className="text-[15.5px] font-medium">
            Size of the job
          </label>
          <input
            id="payout-amount"
            type="range"
            min={0}
            max={JOBS.length - 1}
            step={1}
            value={step}
            onChange={(event) => setStep(Number(event.target.value))}
            className="range"
            style={{ '--fill': `${(step / (JOBS.length - 1)) * 100}%` } as CSSProperties}
            aria-valuetext={`${JOBS[step]} USDC`}
          />
          <p className="text-[clamp(32px,3.6vw,46px)] font-semibold leading-none tracking-[-0.04em] num">
            {JOBS[step]}.00 <span className="text-[0.5em] font-medium tracking-normal text-fg-3">USDC</span>
          </p>
        </div>
        <div className="flex flex-col items-center gap-4 text-center">
          <label htmlFor="payout-award" className="text-[15.5px] font-medium">
            Ruling to the seller
          </label>
          <input
            id="payout-award"
            type="range"
            min={0}
            max={100}
            step={1}
            value={award}
            onChange={(event) => setAward(Number(event.target.value))}
            className="range"
            style={{ '--fill': `${award}%` } as CSSProperties}
            aria-valuetext={`${award}%`}
          />
          <p className="text-[clamp(32px,3.6vw,46px)] font-semibold leading-none tracking-[-0.04em] num">{award}%</p>
        </div>
        <Link href="/quote" className="btn">
          Work out an exact quote
          <Icon name="arrow" className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
