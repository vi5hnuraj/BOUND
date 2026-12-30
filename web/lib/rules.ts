/// Pure rule arithmetic: the same guardrail and settlement math the contract
/// runs, so a browser page can show the band, the clamp and the payout without
/// trusting a server. No Node imports here.

export type Band = { lowBps: number; highBps: number; center?: number };

export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/// Pulls any proposed award into the band the verified signals justify.
export function clampToBand(requestedBps: number, band: { lowBps: number; highBps: number }): { bps: number; clamped: boolean } {
  const bps = clamp(requestedBps, band.lowBps, band.highBps);
  return { bps, clamped: bps !== requestedBps };
}

/// Narrows the rule band to the range the parties' final offers allow.
export function withinOffers(band: Band, offers: { lowBps: number; highBps: number }): Band {
  const lowBps = clamp(band.lowBps, offers.lowBps, offers.highBps);
  const highBps = clamp(band.highBps, offers.lowBps, offers.highBps);
  return { lowBps, highBps, center: clamp(band.center ?? Math.round((band.lowBps + band.highBps) / 2), lowBps, highBps) };
}

/// The arbitration fee the contract charges on a job: its locked rate, raised to
/// its locked floor when the rate is not zero, never more than the job amount.
export function arbitrationFee(amountUnits: bigint, feeBps: number, floorUnits: bigint): bigint {
  if (feeBps === 0 || amountUnits <= 0n) return 0n;
  const rate = (amountUnits * BigInt(feeBps)) / 10_000n;
  const withFloor = rate < floorUnits ? floorUnits : rate;
  return withFloor > amountUnits ? amountUnits : withFloor;
}

export function disputeBond(amountUnits: bigint, bondBps = 500): bigint {
  return (amountUnits * BigInt(bondBps)) / 10_000n;
}

/// Exact mirror of the contract's `settlement_split`. Rounding is integer
/// division, as on chain.
export function disputeSettlement(input: {
  amount: bigint;
  bond: bigint;
  fee: bigint;
  sellerAwardBps: number;
}): { sellerAmount: bigint; buyerAmount: bigint; bondToSeller: bigint; sellerFee: bigint; buyerFee: bigint } {
  const { amount, bond, fee, sellerAwardBps } = input;
  const mulBps = (value: bigint, bps: number): bigint => (value * BigInt(bps)) / 10_000n;
  const sellerGross = mulBps(amount, sellerAwardBps);
  let sellerFee = mulBps(fee, 10_000 - sellerAwardBps);
  let buyerFee = fee - sellerFee;
  if (sellerFee > sellerGross) {
    buyerFee += sellerFee - sellerGross;
    sellerFee = sellerGross;
  }
  const fromBond = buyerFee < bond ? buyerFee : bond;
  buyerFee -= fromBond;
  const buyerGross = amount - sellerGross;
  if (buyerFee > buyerGross) {
    sellerFee += buyerFee - buyerGross;
    buyerFee = buyerGross;
  }
  const bondRemaining = bond - fromBond;
  const bondToSeller = mulBps(bondRemaining, sellerAwardBps);
  const sellerAmount = sellerGross - sellerFee + bondToSeller;
  const buyerAmount = buyerGross - buyerFee + (bondRemaining - bondToSeller);
  return { sellerAmount, buyerAmount, bondToSeller, sellerFee, buyerFee };
}
