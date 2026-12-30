import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { EvidenceCase, Receipt, Snapshot } from './types';

/// The engine's record directory. The web app reads what the engine wrote: the
/// snapshot (a complete view of the live testnet state at the last demo run)
/// and the canonical case files. Nothing here signs or sends anything.
export function storeDir(): string {
  return process.env['ENGINE_STORE_DIR'] ?? path.join(process.cwd(), '..', 'engine', 'store');
}

export function getSnapshot(): Snapshot {
  const file = path.join(storeDir(), 'snapshot.json');
  if (!existsSync(file)) {
    throw new Error(`no snapshot at ${file}; run "npm run demo" in engine/ first`);
  }
  return JSON.parse(readFileSync(file, 'utf8')) as Snapshot;
}

export function getCasesDir(): string {
  return path.join(storeDir(), 'cases');
}

export function getCase(jobId: number): EvidenceCase | null {
  const dir = getCasesDir();
  const terms = path.join(dir, `job-${jobId}.terms.json`);
  const bundle = path.join(dir, `job-${jobId}.evidence.json`);
  const response = path.join(dir, `job-${jobId}.response.json`);
  if (!existsSync(terms) || !existsSync(bundle)) return null;
  const evidenceCase: EvidenceCase = {
    terms: JSON.parse(readFileSync(terms, 'utf8')),
    bundle: JSON.parse(readFileSync(bundle, 'utf8')),
  };
  if (existsSync(response)) evidenceCase.response = JSON.parse(readFileSync(response, 'utf8'));
  return evidenceCase;
}

export function getJob(jobId: number): { receipt: Receipt; snapshot: Snapshot } | null {
  const snapshot = getSnapshot();
  const receipt = snapshot.jobs.find((job) => job.jobId === jobId);
  if (!receipt) return null;
  return { receipt, snapshot };
}

export function roleName(snapshot: Snapshot, address: string): string {
  const found = Object.values(snapshot.roles).find((role) => role.address === address);
  return found ? found.name : address.slice(0, 6);
}
