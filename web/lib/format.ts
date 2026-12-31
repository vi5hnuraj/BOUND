export const EXPLORER = 'https://stellar.expert/explorer/testnet';

export function txUrl(hash: string): string {
  return `${EXPLORER}/tx/${hash}`;
}

/// Contract ids start with C and live under their own explorer path.
export function addressUrl(address: string): string {
  return `${EXPLORER}/${address.startsWith('C') ? 'contract' : 'account'}/${address}`;
}

export function shortHash(value: string, head = 6, tail = 4): string {
  if (!value) return '';
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

/// Token base units to a decimal string. Defaults to 7 decimals (USDC on Stellar).
export function amount(units: string | bigint | undefined | null, decimals = 7, places = 2): string {
  if (units === undefined || units === null) return '0.00';
  const value = BigInt(units);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, '0').slice(0, places).padEnd(places, '0');
  return `${negative ? '-' : ''}${whole}.${frac}`;
}

/// Like amount, but keeps every significant decimal: 3.625 stays 3.625, 0.5 reads 0.50.
export function exact(units: string | bigint | undefined | null): string {
  return amount(units, 7, 7).replace(/(\.\d{2}\d*?)0+$/, '$1');
}

/// A recorded title for display in large type, where tight spacing breaks the -> ligature.
export function heading(title: string): string {
  return title.replaceAll('->', '→');
}

export function pct(bps: number | undefined | null): string {
  if (bps === undefined || bps === null) return '—';
  return `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;
}

export function ago(iso: string | undefined | null): string {
  if (!iso) return '—';
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return '—';
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function when(unixSeconds: number | undefined | null): string {
  if (!unixSeconds) return '—';
  return new Date(unixSeconds * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export function dateTime(iso: string | undefined | null): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').slice(0, 19) + ' UTC';
}

export function prettyJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v), 2);
}
