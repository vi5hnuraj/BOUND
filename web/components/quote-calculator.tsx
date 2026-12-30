'use client';

import { useMemo, useState } from 'react';

import { amount, pct } from '@/lib/format';
import { arbitrationFee, disputeBond, disputeSettlement } from '@/lib/rules';

/// Parse a decimal USDC string into base units. Returns null on a bad value.
function parseUnits(value: string, decimals: number): bigint | null {
  const clean = value.trim();
  if (!/^\d+(\.\d*)?$/.test(clean)) return null;
  const [whole, fraction = ''] = clean.split('.');
  if (fraction.length > decimals) return null;
  return BigInt(whole + fraction.padEnd(decimals, '0'));
}

const DECIMALS = 7;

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

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
      <section className="panel flex flex-col gap-4 p-5">
        <p className="label">Inputs</p>
        <label className="flex flex-col gap-1.5 text-[13px] text-fg-2">
          Job amount (USDC)
          <input
            className="input font-mono"
            value={amountText}
            onChange={(event) => setAmountText(event.target.value)}
            inputMode="decimal"
            placeholder="5.00"
          />
        </label>
        {overCap ? (
          <p className="text-[12.5px] text-fail">Over the contract cap of {amount(maxJobAmount)} USDC per job. Creation is refused.</p>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-[13px] text-fg-2">
            Buyer&apos;s offer (bps)
            <input
              className="input font-mono"
              value={offerLow}
              onChange={(event) => setOfferLow(Math.max(0, Math.min(10_000, Number(event.target.value.replace(/[^0-9]/g, '') || 0))))}
              inputMode="numeric"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-[13px] text-fg-2">
            Seller&apos;s ask (bps)
            <input
              className="input font-mono"
              value={offerHigh}
              onChange={(event) => setOfferHigh(Math.max(0, Math.min(10_000, Number(event.target.value.replace(/[^0-9]/g, '') || 0))))}
              inputMode="numeric"
            />
          </label>
        </div>
        {badOffers ? <p className="text-[12.5px] text-fail">The buyer&apos;s offer must not be higher than the seller&apos;s ask.</p> : null}

        <div>
          <label htmlFor="quote-award" className="label">
            Rule proposes to seller: {awardBps} bps ({pct(awardBps)})
          </label>
          <input
            id="quote-award"
            type="range"
            min={0}
            max={10_000}
            step={50}
            value={awardBps}
            onChange={(event) => setAwardBps(Number(event.target.value))}
            className="mt-3 w-full accent-[#4be3a6]"
          />
        </div>
        <p className="text-[12.5px] leading-relaxed text-fg-3">
          The contract clamps the award into the parties&apos; offers ({offerLow}–{offerHigh} bps) and runs the same
          settlement arithmetic shown here. Platform fee {pct(platformFeeBps)} · arbitration fee {pct(arbitrationFeeBps)} with
          a floor of {amount(arbitrationFeeFloor)} USDC · dispute bond 5%.
        </p>
      </section>

      <section className="flex flex-col gap-4">
        <div className="panel p-5">
          <p className="label">If the buyer accepts</p>
          {result ? (
            <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-[13.5px]">
              <dt className="text-fg-2">Seller credited</dt>
              <dd className="font-mono num text-bolt">{amount(result.acceptSeller)} USDC</dd>
              <dt className="text-fg-2">Platform fee (pull credit to treasury)</dt>
              <dd className="font-mono num">{amount(result.platformFee)} USDC</dd>
            </dl>
          ) : (
            <p className="mt-3 text-[13px] text-fail">Enter a positive amount with at most 7 decimals.</p>
          )}
        </div>

        <div className="panel p-5">
          <p className="label">If the buyer disputes</p>
          {result ? (
            <>
              <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-[13.5px]">
                <dt className="text-fg-2">Dispute bond (5%, posted by buyer)</dt>
                <dd className="font-mono num text-pip">{amount(result.bond)} USDC</dd>
                <dt className="text-fg-2">Arbitration fee (rate raised to floor, capped at amount)</dt>
                <dd className="font-mono num">{amount(result.fee)} USDC</dd>
                <dt className="text-fg-2">Award after clamping to offers</dt>
                <dd className={`font-mono num ${result.awarded !== awardBps ? 'text-pip' : 'text-ref'}`}>{result.awarded} bps</dd>
                <dt className="text-fg-2">Seller receives</dt>
                <dd className="font-mono num text-bolt">{amount(result.split.sellerAmount)} USDC</dd>
                <dt className="text-fg-2">Buyer receives</dt>
                <dd className="font-mono num text-pip">{amount(result.split.buyerAmount)} USDC</dd>
                <dt className="text-fg-2">Bond returned to seller</dt>
                <dd className="font-mono num">{amount(result.split.bondToSeller)} USDC</dd>
              </dl>
              {result.awarded !== awardBps ? (
                <p className="mt-3 border-l-2 border-l-pip pl-3 text-[13px] text-pip">
                  Clamped: {awardBps} bps is outside the offers and settles at {result.awarded} bps.
                </p>
              ) : null}
              <p className="mt-3 text-[12.5px] text-fg-3">
                Seller + buyer + arbitration fee = {amount(result.split.sellerAmount + result.split.buyerAmount + result.fee)} USDC
                (escrowed amount plus bond).
              </p>
            </>
          ) : (
            <p className="mt-3 text-[13px] text-fg-3">Shown once the amount is valid.</p>
          )}
        </div>
      </section>
    </div>
  );
}
