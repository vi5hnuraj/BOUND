import Link from 'next/link';

import { actorLabel, snapshotSafe } from '@/lib/view';
import { ago, amount, dateTime, shortHash } from '@/lib/format';

import { ActorChip, Chip, Eyebrow, Hash, Notice, StateChip } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default function ExplorerPage() {
  const snapshot = snapshotSafe();
  if (!snapshot) {
    return (
      <div className="wrap py-16">
        <Notice tone="pip">No snapshot on record. Run the demo in engine/ to write one.</Notice>
      </div>
    );
  }
  const jobs = [...snapshot.jobs].sort((a, b) => b.jobId - a.jobId);
  const activity = [...snapshot.activity].reverse();

  return (
    <div className="wrap flex flex-col gap-10 py-10">
      <header className="flex flex-col gap-3">
        <Eyebrow tone="ref">Explorer</Eyebrow>
        <h1 className="h2">Everything that happened, on Stellar Testnet.</h1>
        <p className="lede">
          Every job, every step, every transaction hash. Trades are public: contract{' '}
          <Hash value={snapshot.contractId} kind="address" />, USDC sac <Hash value={snapshot.usdcSacId} kind="address" />.
        </p>
      </header>

      <section className="panel overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>job</th>
              <th>title</th>
              <th>amount</th>
              <th>parties</th>
              <th>state</th>
              <th>steps</th>
              <th>receipt</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.jobId}>
                <td className="font-mono">
                  <Link href={`/explorer/${job.jobId}`} className="link">
                    #{job.jobId}
                  </Link>
                </td>
                <td>
                  <Link href={`/explorer/${job.jobId}`} className="link">
                    {job.title}
                  </Link>
                </td>
                <td className="font-mono num">{job.amount} USDC</td>
                <td>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Chip tone="pip">{actorLabel(snapshot, job.buyer)}</Chip>
                    <span className="text-fg-3">→</span>
                    <Chip tone="bolt">{actorLabel(snapshot, job.seller)}</Chip>
                  </span>
                </td>
                <td>
                  <StateChip state={job.state} />
                </td>
                <td className="font-mono num">{job.steps.length}</td>
                <td>
                  <Link href={`/proof/${job.jobId}`} className="link text-[13px]">
                    receipt
                  </Link>
                  {job.flow === 'dispute' ? (
                    <>
                      {' · '}
                      <Link href={`/cases/${job.jobId}`} className="link text-[13px]">
                        case
                      </Link>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <div className="panel flex flex-col gap-4 p-5">
          <Eyebrow>On-chain steps</Eyebrow>
          <div className="flex flex-col gap-3">
            {jobs
              .flatMap((job) => job.steps.map((step) => ({ job, step })))
              .sort((a, b) => Date.parse(b.step.at) - Date.parse(a.step.at))
              .map(({ job, step }) => (
                <div key={`${job.jobId}-${step.step}-${step.tx}`} className="flex flex-col gap-1 border-b pb-3 last:border-b-0 hairline">
                  <div className="flex flex-wrap items-center gap-2">
                    <ActorChip actor={step.actor} />
                    <span className="font-mono text-[13px]">{step.label}</span>
                    <span className="text-[12px] text-fg-3">
                      job <Link href={`/explorer/${job.jobId}`} className="link">#{job.jobId}</Link> · {dateTime(step.at)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[12px] text-fg-3">
                    <Hash value={step.tx} kind="tx" head={14} tail={8} />
                    {step.ledger ? <span>ledger {step.ledger}</span> : null}
                  </div>
                </div>
              ))}
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <div className="panel p-5">
            <Eyebrow>Actor feed</Eyebrow>
            <ul className="mt-3 flex flex-col gap-2.5">
              {activity.map((entry, index) => (
                <li key={`${entry.at}-${entry.tx ?? index}`} className="flex flex-col gap-1 border-b pb-2.5 text-[13.5px] last:border-b-0 hairline">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <ActorChip actor={entry.actor} />
                    <span className="text-fg-2">{entry.action}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[12px] text-fg-3">
                    <Link href={`/explorer/${entry.jobId}`} className="link">
                      job #{entry.jobId}
                    </Link>
                    {entry.tx ? <span className="font-mono">{shortHash(entry.tx, 10, 6)}</span> : null}
                    <span>{ago(entry.at)}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className="panel p-5">
            <Eyebrow>Token balances at the last snapshot</Eyebrow>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
              {Object.entries(snapshot.balances).map(([key, value]) => (
                <div key={key} className="contents">
                  <dt className="label self-center">{key}</dt>
                  <dd className="font-mono num text-fg-2">{amount(value)} USDC</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[12.5px] text-fg-3">
              Escrow balance is money credited to parties who have not pulled it yet.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
