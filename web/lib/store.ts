import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { EvidenceCase, Receipt, Snapshot } from './types';

/// The engine's record directory. The web app reads what the engine wrote: the
/// snapshot (a complete view of the live testnet state at the last demo run)
/// and the canonical case files. Nothing here signs or sends anything.
export function storeDir(): string {
  return process.env['ENGINE_STORE_DIR'] ?? path.join(process.cwd(), '..', 'engine', 'store');
}

/// The live engine, when one is configured. The web app reads the snapshot from
/// it first, so a job opened on the site shows up without a redeploy.
function engineBase(): string | null {
  const url = process.env['ENGINE_URL'] ?? process.env['NEXT_PUBLIC_ENGINE_URL'];
  return url && url.trim() !== '' ? url.replace(/\/+$/, '') : null;
}

function fileSnapshot(): Snapshot {
  const file = path.join(storeDir(), 'snapshot.json');
  if (!existsSync(file)) {
    throw new Error(`no snapshot at ${file}; run "npm run demo" in engine/ first`);
  }
  return JSON.parse(readFileSync(file, 'utf8')) as Snapshot;
}

export async function getSnapshot(): Promise<Snapshot> {
  const base = engineBase();
  if (base) {
    try {
      const response = await fetch(`${base}/api/snapshot`, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
      if (response.ok) {
        const body = (await response.json()) as Partial<Snapshot>;
        if (body && Array.isArray(body.jobs) && typeof body.contractId === 'string') return body as Snapshot;
      }
    } catch {
      // Engine unreachable: use the snapshot committed with the repo.
    }
  }
  return fileSnapshot();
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

export async function getJob(jobId: number): Promise<{ receipt: Receipt; snapshot: Snapshot } | null> {
  const snapshot = await getSnapshot();
  const receipt = snapshot.jobs.find((job) => job.jobId === jobId);
  if (!receipt) return null;
  return { receipt, snapshot };
}

export function roleName(snapshot: Snapshot, address: string): string {
  const found = Object.values(snapshot.roles).find((role) => role.address === address);
  return found ? found.name : address.slice(0, 6);
}
