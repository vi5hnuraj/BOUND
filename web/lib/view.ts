import { getJob, getSnapshot, roleName } from './store';
import type { Receipt, Snapshot } from './types';

/// Safe snapshot access for pages: returns null instead of throwing when the
/// engine has not written its snapshot yet, so a page can show a helpful empty
/// state rather than a crash.
export async function snapshotSafe(): Promise<Snapshot | null> {
  try {
    return await getSnapshot();
  } catch {
    return null;
  }
}

export async function getJobSafe(jobId: number): Promise<{ receipt: Receipt; snapshot: Snapshot } | null> {
  if (!Number.isInteger(jobId) || jobId <= 0) return null;
  try {
    return await getJob(jobId);
  } catch {
    return null;
  }
}

/// A funded job whose seller can no longer deliver: the contract now refunds it.
export function pastDeadline(job: Receipt): boolean {
  return job.flow === 'open' && job.deliveryDeadline !== undefined && Date.now() / 1000 > job.deliveryDeadline;
}

export function actorLabel(snapshot: Snapshot, address: string): string {
  return roleName(snapshot, address);
}

export function roleFor(snapshot: Snapshot, address: string): { key: string; name: string; role: string; address: string } | null {
  for (const [key, role] of Object.entries(snapshot.roles)) {
    if (role.address === address) return { key, ...role };
  }
  return null;
}

export function jobsFor(snapshot: Snapshot, address: string): Receipt[] {
  return snapshot.jobs.filter((job) => job.buyer === address || job.seller === address || job.arbiter === address);
}
