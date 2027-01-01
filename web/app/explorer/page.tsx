import Link from 'next/link';

import { ActivityList, Balances, Body, Panel, StepItem, TablePanel } from '@/components/records';
import { Chip, Hash, NoSnapshot, PageHero, PanelHead, StateChip } from '@/components/ui';
import { actorLabel, snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Explorer',
  description: 'Every recorded job and every on-chain step, with its Stellar Testnet transaction.',
};

export default async function ExplorerPage() {
  const snapshot = await snapshotSafe();
  if (!snapshot) return <NoSnapshot />;
  const jobs = [...snapshot.jobs].sort((a, b) => b.jobId - a.jobId);
  const activity = [...snapshot.activity].reverse();
  const steps = jobs
    .flatMap((job) => job.steps.map((step) => ({ job, step })))
    .sort((a, b) => Date.parse(b.step.at) - Date.parse(a.step.at));

  return (
    <>
      <PageHero
        kicker="Explorer"
        title="Everything that happened,"
        accent="on Stellar Testnet."
        meta={
          <>
            <span className="flex items-center gap-2 text-[14px] text-fg-3">
              contract <Hash value={snapshot.contractId} kind="address" />
            </span>
            <span className="flex items-center gap-2 text-[14px] text-fg-3 sm:ml-4">
              USDC sac <Hash value={snapshot.usdcSacId} kind="address" />
            </span>
          </>
        }
      >
        Every job, every step, every transaction hash. Trades are public.
      </PageHero>

      <Body>
        <TablePanel minWidth={860} head={<PanelHead icon="search" title="Jobs"><Chip>{jobs.length} on record</Chip></PanelHead>}>
          <thead>
            <tr>
              <th>Job</th>
              <th>Amount</th>
              <th>Parties</th>
              <th>State</th>
              <th>Steps</th>
              <th>Read</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.jobId}>
                <td>
                  <Link href={`/explorer/${job.jobId}`} className="text-[15px] hover:text-ref">
                    <span className="text-fg-3">#{job.jobId}</span> {job.title}
                  </Link>
                </td>
                <td className="whitespace-nowrap num">{job.amount} USDC</td>
                <td>
                  <span className="flex items-center gap-1.5 text-fg-3">
                    <Chip tone="pip">{actorLabel(snapshot, job.buyer)}</Chip>→<Chip tone="bolt">{actorLabel(snapshot, job.seller)}</Chip>
                  </span>
                </td>
                <td>
                  <StateChip state={job.state} />
                </td>
                <td className="num">{job.steps.length}</td>
                <td className="whitespace-nowrap">
                  <Link href={`/proof/${job.jobId}`} className="link">
                    receipt
                  </Link>
                  {job.flow === 'dispute' ? (
                    <Link href={`/cases/${job.jobId}`} className="link ml-4">
                      case
                    </Link>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </TablePanel>

        <div className="grid items-start gap-5 lg:grid-cols-[1.1fr_1fr]">
          <Panel>
            <PanelHead icon="activity" title="On-chain steps">
              <Chip>{steps.length} transactions</Chip>
            </PanelHead>
            <ol className="thread">
              {steps.map(({ job, step }, index) => (
                <StepItem key={`${job.jobId}-${step.step}-${step.tx}`} step={step} last={index === steps.length - 1}>
                  <Link href={`/explorer/${job.jobId}`} className="link mt-1.5 inline-block text-[13px] !text-fg-2">
                    job #{job.jobId}
                  </Link>
                </StepItem>
              ))}
            </ol>
          </Panel>

          <div className="flex min-w-0 flex-col gap-5">
            <Panel>
              <PanelHead icon="coins" title="Token balances at the last snapshot" />
              <Balances snapshot={snapshot} />
              <p className="text-[13.5px] text-fg-3">Escrow balance is money credited to parties who have not pulled it yet.</p>
            </Panel>
            <Panel>
              <PanelHead icon="agent" title="Actor feed" />
              <ActivityList entries={activity} base="/explorer" recorded={snapshot.jobs.map((job) => job.jobId)} />
            </Panel>
          </div>
        </div>
      </Body>
    </>
  );
}
