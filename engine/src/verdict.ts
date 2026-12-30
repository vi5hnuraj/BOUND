import { createHash } from 'node:crypto';

import { hexToBuffer, type Hex } from './canonical.js';

/// Domain separator of the on-chain verdict digest. Mirrors the contract's
/// `VERDICT_DOMAIN`; the digest binds the contract address and every field of
/// the ruling.
export const VERDICT_DOMAIN = 'bounded_escrow.verdict.v1';

export type VerdictFields = {
  jobId: number;
  sellerAwardBps: number;
  evidenceHash: Hex;
  rationaleHash: Hex;
  issuedAt: number;
  validUntil: number;
};

const u64be = (value: number): Buffer => {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(value));
  return buf;
};

const u32be = (value: number): Buffer => {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(value);
  return buf;
};

/// Off-chain equivalent of the contract's `verdict_digest`, so a referee can
/// check its own work before it spends a transaction fee.
export function localVerdictDigest(contractId: string, verdict: VerdictFields): Hex {
  const buf = Buffer.concat([
    Buffer.from(VERDICT_DOMAIN, 'utf8'),
    Buffer.from(contractId, 'utf8'),
    u64be(verdict.jobId),
    u32be(verdict.sellerAwardBps),
    hexToBuffer(verdict.evidenceHash),
    hexToBuffer(verdict.rationaleHash),
    u64be(verdict.issuedAt),
    u64be(verdict.validUntil),
  ]);
  return createHash('sha256').update(buf).digest('hex');
}
