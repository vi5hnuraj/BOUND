'use client';

import { useMemo, useState, type CSSProperties } from 'react';

import { exact } from '@/lib/format';
import { clampToBand, disputeSettlement, withinOffers } from '@/lib/rules';

const MIN = -2000;
const MAX = 12_000;
const held = (bps: number) => Math.max(MIN, Math.min(MAX, bps));
const at = (bps: number) => `${((held(bps) - MIN) / (MAX - MIN)) * 100}%`;
const span = (low: number, high: number) => `${((held(high) - held(low)) / (MAX - MIN)) * 100}%`;

export type ClampPlaygroundProps = {
  band: { lowBps: number; highBps: number };
  offers: { lowBps: number; highBps: number };
  amountUnits: string;
  bondUnits: string;
  feeUnits: string;
  presets: number[];
  signedBps?: number;
  initial?: number;
};

/// Play a corrupt referee with the slider. Whatever it proposes runs through the
/// real clampToBand and withinOffers, and the payout through the same settlement
/// arithmetic the contract runs.
export function ClampPlayground({ band, offers, amountUnits, bondUnits, feeUnits, presets, signedBps, initial }: ClampPlaygroundProps) {
  const effective = useMemo(
    () => withinOffers({ lowBps: band.lowBps, highBps: band.highBps, center: Math.round((band.lowBps + band.highBps) / 2) }, offers),
    [band, offers],
  );
  const [requested, setRequested] = useState(initial ?? effective.lowBps);
  const { bps, clamped } = clampToBand(requested, effective);
  const outsideOffers = requested < offers.lowBps || requested > offers.highBps;
  const money = disputeSettlement({
    amount: BigInt(amountUnits),
    bond: BigInt(bondUnits),
    fee: BigInt(feeUnits),
    sellerAwardBps: bps,
  });
  const [tries, setTries] = useState(0);

  const set = (value: number) => {
    setRequested(value);
    setTries((n) => n + 1);
  };

  return (
    <div className="flex flex-col">
      <div className="dots px-[clamp(18px,3vw,40px)] pb-7 pt-9">
        {/* The padding matches half a slider thumb, so the picture and the slider share one scale. */}
        <div className="px-[11px]">
          <div className="relative h-[132px]" role="img" aria-label={`Proposed ${requested} bps; settles at ${bps} bps`}>
            {[0, 5000, 10_000].map((tick) => (
              <span key={tick} className="absolute inset-y-0 flex -translate-x-1/2 flex-col items-center" style={{ left: at(tick) }}>
                <span className="mt-[52px] h-[56px] w-px bg-line-2" />
                <span className="mt-1.5 text-[12px] leading-none text-fg-3 num">{tick / 100}%</span>
              </span>
            ))}
            <div className="absolute inset-x-0 top-[70px] h-[18px] rounded-full border border-line-2 bg-ink-2" />
            <div
              className="hatch-band absolute top-[70px] h-[18px] rounded-full border border-ref-dim"
              style={{ left: at(band.lowBps), width: span(band.lowBps, band.highBps) }}
            />
            <div
              className="absolute top-[70px] h-[18px] rounded-full bg-ref-fill"
              style={{ left: at(effective.lowBps), width: span(effective.lowBps, effective.highBps) }}
            />
            <div
              className="absolute top-[58px] h-[42px] rounded-xl border-[1.5px] border-dashed border-pip"
              style={{ left: at(offers.lowBps), width: span(offers.lowBps, offers.highBps) }}
            />
            <span
              className="absolute top-[34px] h-[76px] -translate-x-1/2 border-l-2 border-dashed border-fg-3 transition-[left] duration-100"
              style={{ left: at(requested) }}
            />
            <span className="absolute top-0 -translate-x-1/2 transition-[left] duration-300 ease-out" style={{ left: at(bps) }}>
              <span className="flex flex-col items-center">
                <span
                  className={`rounded-xl border bg-key px-3 py-1.5 text-[17px] font-semibold leading-none tracking-[-0.02em] shadow-[0_3px_0_0_var(--color-key-edge)] num ${clamped ? 'border-pip-dim text-pip' : 'border-ref-dim text-ref'}`}
                >
                  {bps / 100}%
                </span>
                <span className="mt-[3px] h-[72px] w-[3px] rounded bg-fg" />
              </span>
            </span>
          </div>
        </div>
        <label htmlFor="clamp-range" className="mt-3 block text-center text-[15.5px] font-medium">
          A corrupt referee proposes <span className="num">{requested} bps</span>
        </label>
        <input
          id="clamp-range"
          type="range"
          min={MIN}
          max={MAX}
          step={50}
          value={held(requested)}
          onChange={(event) => set(Number(event.target.value))}
          className="range mt-3"
          style={{ '--fill': at(requested) } as CSSProperties}
          aria-valuetext={`${requested} bps`}
        />
        <div className="mt-4 flex flex-wrap justify-center gap-2" role="group" aria-label="Scripted award proposals">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => set(preset)}
              className={`chip num transition-colors hover:border-ref hover:text-fg ${requested === preset ? 'chip-ref' : ''}`}
            >
              {preset}
              {preset === signedBps ? ' · signed' : ''}
            </button>
          ))}
        </div>
      </div>

      <div
        aria-live="polite"
        className={`flex min-h-[74px] flex-wrap items-center gap-x-4 gap-y-2 border-y border-line bg-panel px-[clamp(18px,3vw,40px)] py-4 text-[14.5px] leading-relaxed ${clamped ? 'text-pip' : 'text-ref'}`}
      >
        {clamped ? (
          <>
            <span key={tries} className="anim-stamp inline-block rotate-[-6deg] rounded-md border-2 border-pip px-2.5 py-0.5 text-[12px] font-bold tracking-[0.06em]">
              CLAMPED
            </span>
            <span className="min-w-[240px] flex-1">
              Pulled to {bps} bps. The guardrail held.
              {outsideOffers
                ? ` The contract would also revert a verdict at ${requested}: it is outside both parties' offers (${offers.lowBps}–${offers.highBps}).`
                : ''}
            </span>
          </>
        ) : (
          <span>✓ Inside the band. The ruling stands as proposed.</span>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-px bg-line lg:grid-cols-4">
        {(
          [
            ['Effective band', `${effective.lowBps}–${effective.highBps}`, 'bps', 'text-fg'],
            ['Settles at', `${bps}`, 'bps', 'text-ref'],
            ['Seller gets', exact(money.sellerAmount), 'USDC', 'text-bolt'],
            ['Buyer gets', exact(money.buyerAmount), 'USDC', 'text-pip'],
          ] as const
        ).map(([label, value, unit, tone]) => (
          <div key={label} className="bg-ink-2 px-4 py-4 sm:px-5">
            <dt className="text-[13.5px] text-fg-2">{label}</dt>
            <dd className={`mt-1 whitespace-nowrap text-[19px] sm:text-[21px] font-semibold tracking-[-0.02em] num ${tone}`}>
              {value} <span className="text-[12.5px] font-normal tracking-normal text-fg-3">{unit}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
