'use client';

import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';

import { amount, exact, pct } from '@/lib/format';
import { arbitrationFee, disputeBond, disputeSettlement } from '@/lib/rules';

import { Icon } from './icons';

/// Parse a decimal USDC string into base units. Returns null on a bad value.
function parseUnits(value: string, decimals: number): bigint | null {
  const clean = value.trim();
  if (!/^\d+(\.\d*)?$/.test(clean)) return null;
  const [whole, fraction = ''] = clean.split('.');
  if (fraction.length > decimals) return null;
  return BigInt(whole + fraction.padEnd(decimals, '0'));
}

const DECIMALS = 7;

function Split({ parts }: { parts: [string, bigint, string][] }) {
  const total = parts.reduce((sum, [, units]) => sum + units, 0n);
  if (total === 0n) return null;
  return (
    <div className="flex h-10 gap-1 rounded-xl border border-line-2 bg-ink-2 p-1" aria-hidden>
      {parts
        .filter(([, units]) => units > 0n)
        .map(([name, units, color]) => (
          <span
            key={name}
            className="block min-w-[4px] rounded-lg transition-[width] duration-500 ease-out"
            style={{ width: `${Number((units * 10_000n) / total) / 100}%`, background: color }}
          />
        ))}
    </div>
  );
}

function Line({ label, children, tone = '' }: { label: string; children: ReactNode; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-6 py-3 text-[14.5px]">
      <dt className="text-fg-2">{label}</dt>
      <dd className={`shrink-0 font-medium num ${tone}`}>{children}</dd>
    </div>
  );
}

const clampBps = (value: string) => Math.max(0, Math.min(10_000, Number(value.replace(/[^0-9]/g, '') || 0)));

export function QuoteCalculator({
  platformFeeBps,
  arbitrationFeeBps,
  arbitrationFeeFloor,
  maxJobAmount,
}: {
  platformFeeBps: number;
  arbitrationFeeBps: number;
  arbitrationFeeFloor: string;
  maxJobAmount: string;
}) {
  const [amountText, setAmountText] = useState('5.00');
  const [awardBps, setAwardBps] = useState(7500);
  const [offerLow, setOfferLow] = useState(3000);
  const [offerHigh, setOfferHigh] = useState(8000);

  const units = parseUnits(amountText, DECIMALS);
  const result = useMemo(() => {
    if (units === null || units <= 0n) return null;
    const platformFee = (units * BigInt(platformFeeBps)) / 10_000n;
    const acceptSeller = units - platformFee;
    const bond = disputeBond(units);
    const fee = arbitrationFee(units, arbitrationFeeBps, BigInt(arbitrationFeeFloor));
    const awarded = Math.max(offerLow, Math.min(offerHigh, awardBps));
    const split = disputeSettlement({ amount: units, bond, fee, sellerAwardBps: awarded });
    return { platformFee, acceptSeller, bond, fee, awarded, split };
  }, [units, platformFeeBps, arbitrationFeeBps, arbitrationFeeFloor, awardBps, offerLow, offerHigh]);

  const overCap = units !== null && units > BigInt(maxJobAmount);
  const badOffers = offerLow > offerHigh;
  // Crossed offers have no range to settle in, so there is no dispute payout to show.
  const dispute = badOffers ? null : result;

  return (
    <div className="stage">
      <div className="stage-in grid lg:grid-cols-[1fr_1.35fr]">
        <section className="flex flex-col gap-7 bg-panel p-[clamp(18px,2.6vw,38px)] max-lg:border-b max-lg:border-line lg:border-r lg:border-line">
          <label className="flex flex-col gap-2.5 text-[15px] font-medium">
            Job amount (USDC)
            <input
              className="input !h-[68px] !rounded-2xl !text-[32px] !font-semibold !tracking-[-0.03em] num"
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              inputMode="decimal"
              placeholder="5.00"
            />
          </label>
          {overCap ? (
            <p className="-mt-3 text-[14px] text-fail">Over the contract cap of {amount(maxJobAmount)} USDC per job. Creation is refused.</p>
          ) : null}

          <div>
            <div className="flex items-baseline justify-between gap-4">
              <label htmlFor="quote-award" className="text-[15px] font-medium">
                Rule proposes to the seller
              </label>
              <span className="text-[15px] text-ref num">
                {pct(awardBps)} <span className="text-fg-3">· {awardBps} bps</span>
              </span>
            </div>
            <input
              id="quote-award"
              type="range"
              min={0}
              max={10_000}
              step={50}
              value={awardBps}
              onChange={(event) => setAwardBps(Number(event.target.value))}
              className="range mt-3"
              style={{ '--fill': `${awardBps / 100}%` } as CSSProperties}
              aria-valuetext={`${awardBps} bps`}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-2 text-[14px] text-fg-2">
              Buyer&apos;s offer (bps)
              <input className="input num" value={offerLow} onChange={(event) => setOfferLow(clampBps(event.target.value))} inputMode="numeric" />
            </label>
            <label className="flex flex-col gap-2 text-[14px] text-fg-2">
              Seller&apos;s ask (bps)
              <input className="input num" value={offerHigh} onChange={(event) => setOfferHigh(clampBps(event.target.value))} inputMode="numeric" />
            </label>
          </div>
          <div className="rounded-2xl border border-line bg-ink-2 px-5 pb-4 pt-11" aria-hidden>
            <div className="relative h-10">
              <div className="absolute inset-x-0 top-3 h-3.5 rounded-full border border-line-2 bg-panel" />
              {badOffers ? null : (
                <div
                  className="absolute top-0 h-[38px] rounded-xl border-[1.5px] border-dashed border-pip bg-ref-dim/40 transition-[left,width] duration-300"
                  style={{ left: `${offerLow / 100}%`, width: `${(offerHigh - offerLow) / 100}%` }}
                />
              )}
              {dispute ? (
                <span className="absolute -top-7 flex -translate-x-1/2 flex-col items-center transition-[left] duration-300" style={{ left: `${dispute.awarded / 100}%` }}>
                  <span className={`text-[15px] font-semibold leading-none num ${dispute.awarded !== awardBps ? 'text-pip' : 'text-ref'}`}>{pct(dispute.awarded)}</span>
                  <span className="mt-1.5 h-[46px] w-[3px] rounded bg-fg" />
                </span>
              ) : null}
            </div>
            <div className="mt-2 flex justify-between text-[12.5px] text-fg-3">
              <span>buyer keeps all</span>
              <span>seller gets all</span>
            </div>
          </div>
          {badOffers ? <p className="-mt-3 text-[14px] text-fail">The buyer&apos;s offer must not be higher than the seller&apos;s ask.</p> : null}

          <p className="mt-auto border-t border-line pt-5 text-[14px] leading-relaxed text-fg-3">
            The award is held inside the parties&apos; offers ({offerLow}–{offerHigh} bps), then runs through the contract&apos;s
            settlement arithmetic. The dispute bond is 5%.
          </p>
        </section>

        <section className="dots flex min-w-0 flex-col gap-5 p-[clamp(18px,2.6vw,38px)]">
          <div className="rounded-2xl border border-line bg-panel p-[clamp(16px,1.8vw,24px)]">
            <h2 className="flex items-center gap-2.5 text-[17px] font-medium">
              <Icon name="check" className="h-[18px] w-[18px] text-ref" />
              If the buyer accepts
            </h2>
            {result ? (
              <>
                <div className="mt-4">
                  <Split
                    parts={[
                      ['seller', result.acceptSeller, 'var(--color-bolt-fill)'],
                      ['fee', result.platformFee, 'var(--color-mute-fill)'],
                    ]}
                  />
                </div>
                <dl className="mt-2 divide-y divide-line">
                  <Line label="Seller credited" tone="text-bolt">
                    {exact(result.acceptSeller)} USDC
                  </Line>
                  <Line label="Platform fee, a pull credit to the treasury">{exact(result.platformFee)} USDC</Line>
                </dl>
              </>
            ) : (
              <p className="mt-3 text-[14.5px] text-fail">Enter a positive amount with at most 7 decimals.</p>
            )}
          </div>

          <div className="rounded-2xl border border-line bg-panel p-[clamp(16px,1.8vw,24px)]">
            <h2 className="flex items-center gap-2.5 text-[17px] font-medium">
              <Icon name="scale" className="h-[18px] w-[18px] text-ref" />
              If the buyer disputes
            </h2>
            {dispute ? (
              <>
                <div className="mt-4">
                  <Split
                    parts={[
                      ['seller', dispute.split.sellerAmount, 'var(--color-bolt-fill)'],
                      ['buyer', dispute.split.buyerAmount, 'var(--color-pip-fill)'],
                      ['fee', dispute.fee, 'var(--color-ref-fill)'],
                    ]}
                  />
                </div>
                <dl className="mt-2 divide-y divide-line">
                  <Line label="Seller receives" tone="text-bolt">
                    {exact(dispute.split.sellerAmount)} USDC
                  </Line>
                  <Line label="Buyer receives" tone="text-pip">
                    {exact(dispute.split.buyerAmount)} USDC
                  </Line>
                  <Line label="Arbitration fee, raised to the floor and capped at the amount" tone="text-ref">
                    {exact(dispute.fee)} USDC
                  </Line>
                  <Line label="Award after the offers" tone={dispute.awarded !== awardBps ? 'text-pip' : ''}>
                    {dispute.awarded} bps
                  </Line>
                  <Line label="Dispute bond, posted by the buyer">{exact(dispute.bond)} USDC</Line>
                  <Line label="Bond returned to the seller">{exact(dispute.split.bondToSeller)} USDC</Line>
                </dl>
                {dispute.awarded !== awardBps ? (
                  <p className="mt-3 rounded-xl border border-pip-dim bg-ink-2 px-4 py-3 text-[14px] text-pip">
                    Clamped: {awardBps} bps is outside the offers and settles at {dispute.awarded} bps.
                  </p>
                ) : null}
                <p className="mt-3 text-[13.5px] leading-relaxed text-fg-3">
                  Seller, buyer and arbitration fee add up to {exact(dispute.split.sellerAmount + dispute.split.buyerAmount + dispute.fee)} USDC:
                  the escrowed amount plus the bond.
                </p>
              </>
            ) : (
              <p className="mt-3 text-[14.5px] text-fg-3">{badOffers ? 'Shown once the two offers no longer cross.' : 'Shown once the amount is valid.'}</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
