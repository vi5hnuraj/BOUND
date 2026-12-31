/// Small in-memory limits for the engine's public routes.
///
/// They are per process and reset on restart. That is enough for a Testnet
/// demo: the faucet and the public job route spend the throwaway buyer key, so
/// a hosted engine needs a ceiling per address and per window.

export type TakeResult = { ok: true } | { ok: false; retryAfterSeconds: number };

/// Counts requests per key in a sliding window.
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  take(key: string, now = Date.now()): TakeResult {
    const cutoff = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((at) => at > cutoff);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      const oldest = list[0] ?? now;
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000)) };
    }
    list.push(now);
    this.hits.set(key, list);
    this.forget(cutoff);
    return { ok: true };
  }

  private forget(cutoff: number): void {
    if (this.hits.size <= 1024) return;
    for (const [key, list] of this.hits) {
      if (list.every((at) => at <= cutoff)) this.hits.delete(key);
    }
  }
}

/// Sums amounts per key in a sliding window and refuses a charge that would
/// pass the ceiling.
export class AmountLimiter {
  private readonly hits = new Map<string, { at: number; amount: bigint }[]>();

  constructor(
    private readonly max: bigint,
    private readonly windowMs: number,
  ) {}

  take(key: string, amount: bigint, now = Date.now()): TakeResult {
    const cutoff = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((entry) => entry.at > cutoff);
    const used = list.reduce((sum, entry) => sum + entry.amount, 0n);
    if (used + amount > this.max) {
      this.hits.set(key, list);
      const oldest = list[0]?.at ?? now;
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000)) };
    }
    list.push({ at: now, amount });
    this.hits.set(key, list);
    this.forget(cutoff);
    return { ok: true };
  }

  /// Gives back a charge whose payment was refused, so it does not use up the window.
  release(key: string, amount: bigint): void {
    const list = this.hits.get(key) ?? [];
    const index = list.findLastIndex((entry) => entry.amount === amount);
    if (index >= 0) list.splice(index, 1);
  }

  private forget(cutoff: number): void {
    if (this.hits.size <= 1024) return;
    for (const [key, list] of this.hits) {
      if (list.every((entry) => entry.at <= cutoff)) this.hits.delete(key);
    }
  }
}

/// The client address of a request. Behind a reverse proxy set TRUST_PROXY=1
/// so the first X-Forwarded-For address is used; otherwise the socket address.
/// Some proxies keep what the client sent there, so a visitor can fake it: any
/// route that spends USDC also needs a total that is not per address.
export function clientIp(
  request: {
    socket?: { remoteAddress?: string | undefined };
    headers?: Record<string, string | string[] | undefined>;
  },
  trustProxy: boolean,
): string {
  if (trustProxy) {
    const raw = request.headers?.['x-forwarded-for'];
    const value = Array.isArray(raw) ? raw[0] : raw;
    const first = value?.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.socket?.remoteAddress ?? 'unknown';
}
