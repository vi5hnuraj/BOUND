import Link from 'next/link';

import { PageHero } from '@/components/ui';

export default function NotFound() {
  return (
    <div className="pb-24">
      <PageHero
        kicker="404"
        title="Nothing on record"
        accent="here."
        actions={
          <>
            <Link href="/" className="btn btn-primary">
              Back to the start
            </Link>
            <Link href="/explorer" className="btn">
              All jobs
            </Link>
          </>
        }
      >
        The job, case or address you asked for is not in the escrow&apos;s records.
      </PageHero>
    </div>
  );
}
