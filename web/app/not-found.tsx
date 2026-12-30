import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="wrap flex flex-col items-start gap-4 py-24">
      <p className="label">404</p>
      <h1 className="h2">Nothing on record here.</h1>
      <p className="lede">The job, case or address you asked for is not in the escrow&apos;s records.</p>
      <Link href="/" className="btn btn-primary">
        Back to the start
      </Link>
    </div>
  );
}
