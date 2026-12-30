import type { RuleBand } from './rules.js';

/// The guardrail on its own: pure functions with no network or keys, so a browser
/// can run the exact code that bounds every ruling.

export const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

/// The guardrail, in one place: any proposed award is pulled into the band the
/// verified signals justify.
export function clampToBand(requestedBps: number, band: RuleBand): { bps: number; clamped: boolean } {
  const bps = clamp(requestedBps, band.lowBps, band.highBps);
  return { bps, clamped: bps !== requestedBps };
}

/// Narrows the rule band to the range the parties' final offers allow. The
/// escrow rejects any award outside the offers. When the two ranges do not meet,
/// the band collapses to the offer edge nearest the evidence.
export function withinOffers(band: RuleBand, offers: { lowBps: number; highBps: number }): RuleBand {
  const lowBps = clamp(band.lowBps, offers.lowBps, offers.highBps);
  const highBps = clamp(band.highBps, offers.lowBps, offers.highBps);
  return { lowBps, highBps, center: clamp(band.center, lowBps, highBps) };
}
