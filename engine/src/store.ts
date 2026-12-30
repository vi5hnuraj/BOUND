import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { canonicalize, type EvidenceCase } from './canonical.js';
import { CASES_DIR, RECEIPTS_DIR, STORE_DIR } from './config.js';

export function ensureStore(): void {
  for (const dir of [STORE_DIR, CASES_DIR, RECEIPTS_DIR]) mkdirSync(dir, { recursive: true });
}

export type ActivityEntry = {
  at: string;
  jobId: number;
  actor: 'buyer' | 'seller' | 'arbiter' | 'keeper' | 'owner' | 'agent' | 'principal';
  action: string;
  tx: string | null;
  detail?: string;
};

export function appendActivity(entry: ActivityEntry): void {
  ensureStore();
  writeFileSync(path.join(STORE_DIR, 'activity.jsonl'), `${JSON.stringify(entry)}\n`, { flag: 'a' });
}

export function readActivity(): ActivityEntry[] {
  const file = path.join(STORE_DIR, 'activity.jsonl');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as ActivityEntry);
}

export function casePaths(jobId: number): { terms: string; bundle: string; response: string } {
  const stem = `job-${jobId}`;
  return {
    terms: path.join(CASES_DIR, `${stem}.terms.json`),
    bundle: path.join(CASES_DIR, `${stem}.evidence.json`),
    response: path.join(CASES_DIR, `${stem}.response.json`),
  };
}

/// Writes the case files in canonical form, so the bytes on disk are exactly the
/// bytes that hash to `termsHash` / `disputeHash` / `responseHash`.
export function writeCase(evidenceCase: EvidenceCase): void {
  ensureStore();
  const jobId = evidenceCase.bundle.jobId;
  const paths = casePaths(jobId);
  writeFileSync(paths.terms, `${canonicalize(evidenceCase.terms)}\n`);
  writeFileSync(paths.bundle, `${canonicalize(evidenceCase.bundle)}\n`);
  if (evidenceCase.response !== undefined) {
    writeFileSync(paths.response, `${canonicalize(evidenceCase.response)}\n`);
  }
}

export function readCase(jobId: number): EvidenceCase | null {
  const paths = casePaths(jobId);
  if (!existsSync(paths.terms) || !existsSync(paths.bundle)) return null;
  const evidenceCase: EvidenceCase = {
    terms: JSON.parse(readFileSync(paths.terms, 'utf8')),
    bundle: JSON.parse(readFileSync(paths.bundle, 'utf8')),
  };
  if (existsSync(paths.response)) {
    evidenceCase.response = JSON.parse(readFileSync(paths.response, 'utf8'));
  }
  return evidenceCase;
}

export function listCaseJobIds(): number[] {
  if (!existsSync(CASES_DIR)) return [];
  return readdirSync(CASES_DIR)
    .map((name) => /^job-(\d+)\.terms\.json$/.exec(name))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);
}

export function writeReceipt(jobId: number, receipt: unknown): string {
  ensureStore();
  const file = path.join(RECEIPTS_DIR, `job-${jobId}.json`);
  writeFileSync(file, `${JSON.stringify(receipt, jsonReplacer, 2)}\n`);
  return file;
}

export function readReceipt(jobId: number): Record<string, unknown> | null {
  const file = path.join(RECEIPTS_DIR, `job-${jobId}.json`);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
}

export function listReceipts(): Record<string, unknown>[] {
  if (!existsSync(RECEIPTS_DIR)) return [];
  return readdirSync(RECEIPTS_DIR)
    .filter((name) => /^job-\d+\.json$/.test(name))
    .sort()
    .map((name) => JSON.parse(readFileSync(path.join(RECEIPTS_DIR, name), 'utf8')) as Record<string, unknown>);
}

export function jsonReplacer(_key: string, value: unknown): unknown {
  return typeof value === 'bigint' ? value.toString() : value;
}
