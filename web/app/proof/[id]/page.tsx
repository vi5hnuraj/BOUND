import Link from 'next/link';
import type { Metadata } from 'next';

import { JobWorkspace } from '@/components/job-workspace';
import { getJobSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const data = getJobSafe(Number(id));
  return { title: data ? `Proof · job #${data.receipt.jobId}` : 'Proof not found' };
}

export default async function ProofPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = getJobSafe(Number(id));
  if (!data) {
    return (
      <div className="wrap py-16">
        <p className="lede">No job #{id} on record.</p>
        <Link href="/explorer" className="btn mt-4">
          Back to the explorer
        </Link>
      </div>
    );
  }
  return <JobWorkspace jobId={Number(id)} />;
}
