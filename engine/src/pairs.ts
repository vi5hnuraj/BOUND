import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { STORE_DIR } from './config.js';

/// A pairing request: an agent asks for a key with a short code, and the owner
/// opens the link `/agents/pair/<CODE>` to review the limits and approve with a
/// passkey. The request itself is only an ask; the approval is the on-chain
/// `set_mandate` transaction the owner's browser signs.
export type PairStatus = 'pending' | 'approved' | 'cancelled' | 'expired';

export type PairRequest = {
  code: string;
  agent: string;
  name: string;
  role: string;
  totalBudget: string;
  perJobCap: string;
  perDayCap: string;
  expiresInSeconds: number;
  allowedSeller: string | null;
  status: PairStatus;
  createdAt: string;
  requestExpiresAt: string;
  approvedAt?: string;
  tx?: string;
  principal?: string;
};

const PAIRS_FILE = path.join(STORE_DIR, 'pairs.json');
/// How long an unanswered request stays valid.
export const PAIR_TTL_MS = 30 * 60 * 1000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizePairCode(input: string): string | null {
  const clean = input.trim().toUpperCase().replace(/[\s-]/g, '');
  if (!/^[A-Z2-9]{8}$/.test(clean)) return null;
  return `${clean.slice(0, 4)}-${clean.slice(4)}`;
}

export function newPairCode(existing: PairRequest[]): string {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    let raw = '';
    for (const byte of bytes) raw += CODE_ALPHABET[byte % CODE_ALPHABET.length];
    const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    if (!existing.some((pair) => pair.code === code)) return code;
  }
  throw new Error('could not generate a free pair code');
}

function refresh(pair: PairRequest, now = Date.now()): PairRequest {
  if (pair.status === 'pending' && now > new Date(pair.requestExpiresAt).getTime()) {
    return { ...pair, status: 'expired' };
  }
  return pair;
}

export function listPairs(): PairRequest[] {
  try {
    if (!existsSync(PAIRS_FILE)) return [];
    const parsed = JSON.parse(readFileSync(PAIRS_FILE, 'utf8')) as PairRequest[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((pair) => refresh(pair));
  } catch {
    return [];
  }
}

export function savePairs(pairs: PairRequest[]): void {
  if (!existsSync(STORE_DIR)) mkdirSync(STORE_DIR, { recursive: true });
  writeFileSync(PAIRS_FILE, JSON.stringify(pairs.slice(-200), null, 2) + '\n');
}

export function getPair(code: string): PairRequest | null {
  const normalized = normalizePairCode(code);
  if (!normalized) return null;
  const pairs = listPairs();
  const found = pairs.find((pair) => pair.code === normalized);
  return found ? refresh(found) : null;
}

export function putPair(pair: PairRequest): void {
  const pairs = listPairs().filter((other) => other.code !== pair.code);
  pairs.push(pair);
  savePairs(pairs);
}
