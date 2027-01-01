import Link from 'next/link';

import { ClampPlayground } from '@/components/clamp-playground';
import { Icon, type IconName } from '@/components/icons';
import { Body, Panel } from '@/components/records';
import { Reveal } from '@/components/reveal';
import { Chip, Hash, Notice, PageHero, PanelHead, Section, SectionHead } from '@/components/ui';
import { snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Sandbox',
  description: 'Propose any award as a corrupt referee and watch the contract rules pull it back inside the offers.',
};

const CHECKS: [IconName, string, string][] = [
  ['braces', 'json', 'schema satisfied'],
  ['key', 'jsonKeys', 'keys present'],
  ['list', 'count', 'line and word counts'],
  ['globe', 'language', 'the language asked for'],
  ['regex', 'regex', 'a pattern matched'],
  ['quote', 'contains', 'strings contained'],
];

export default async function PlayPage() {
  const snapshot = await snapshotSafe();
  const featured = snapshot?.jobs.find((job) => job.flow === 'dispute');
  const arbitration = featured?.arbitration;

  return (
    <>
      <PageHero kicker="Sandbox" title="Try to break" accent="the guardrail.">
        This is the dispute from the live run, prefilled with the same terms, checks, band and offers. Drag the slider as if you
        were a corrupt referee proposing any award you like. Everything is recomputed in your browser with the same arithmetic
        the contract runs.
      </PageHero>

      <Body>
        {featured && arbitration ? (
          <div className="grid items-start gap-5 lg:grid-cols-[1.6fr_1fr]">
            <div className="stage min-w-0">
              <div className="stage-in">
                <ClampPlayground
                  band={{ lowBps: arbitration.band.lowBps, highBps: arbitration.band.highBps }}
                  offers={{ lowBps: arbitration.ruling.offers.lowBps, highBps: arbitration.ruling.offers.highBps }}
                  amountUnits={arbitration.money.amount}
                  bondUnits={arbitration.money.bond}
                  feeUnits={arbitration.money.arbitrationFee}
                  presets={[0, 1000, 3000, 5000, 6000, 7500, 8000, 9000, 10_000]}
                  signedBps={arbitration.ruling.sellerAwardBps}
                  initial={5000}
                />
                <ul className="flex flex-wrap gap-x-7 gap-y-2.5 border-t border-line px-[clamp(18px,3vw,40px)] py-4 text-[13.5px] text-fg-2">
                  <li className="flex items-center gap-2.5">
                    <span className="h-3 w-6 rounded-full bg-ref-fill" aria-hidden /> where a ruling can settle
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="hatch-band h-3 w-6 rounded-full border border-ref-dim" aria-hidden /> rule band the offers cut off
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="h-4 w-6 rounded border-[1.5px] border-dashed border-pip" aria-hidden /> what the parties offered
                  </li>
                </ul>
              </div>
            </div>

            <Panel>
              <PanelHead icon="file" title={`The prefilled case, job #${featured.jobId}`} />
              <ul className="flex flex-col divide-y divide-line">
                {arbitration.signals.criteria.map((c) => (
                  <li key={c.id} className="flex flex-col gap-2 py-3.5 first:pt-0">
                    <span className="text-[14.5px] leading-snug">{c.text}</span>
                    <span className="flex items-center justify-between gap-3">
                      <Chip tone={c.kind === 'check' ? 'ref' : 'plain'}>{c.check ?? c.kind}</Chip>
                      <span className="text-[13.5px] text-fg-3 num">weight {c.weight}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="border-t border-line pt-4 text-[14.5px] leading-relaxed text-fg-2">
                Checks earned {arbitration.signals.earnedWeight.toFixed(2)} of {arbitration.signals.totalWeight} weight;{' '}
                {arbitration.signals.openWeight} stayed open. That gives a band of {arbitration.band.lowBps}–{arbitration.band.highBps},
                the offers are {arbitration.ruling.offers.lowBps}–{arbitration.ruling.offers.highBps}, and the ruling was{' '}
                <span className="font-medium text-ref">{arbitration.ruling.sellerAwardBps} bps</span>.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <Link href={`/cases/${featured.jobId}`} className="btn btn-sm">
                  Case file
                </Link>
                <Link href={`/explorer/${featured.jobId}`} className="btn btn-sm">
                  Live run
                </Link>
              </div>
            </Panel>
          </div>
        ) : (
          <Notice tone="pip">No dispute is on record yet. Run the demo in engine/ first.</Notice>
        )}
        <Notice tone="ref">
          The contract itself rejects anything outside the offers, so the clamp is the second wall behind the chain&apos;s check.
        </Notice>
      </Body>

      <Section className="flex flex-col gap-9">
        <SectionHead title="A rule decides only" accent="what code can verify.">
          Each acceptance criterion is a check on the delivered bytes, or it is left unchecked and splits at the midpoint.
          Verified credit is fixed, open weight is undecided, and the centre of the band is the ruling. There is no keyword
          scoring and no model: counting shared words measures vocabulary, not delivery.
        </SectionHead>
        <Reveal className="mesh grid-cols-2 lg:grid-cols-6">
          {CHECKS.map(([icon, name, body]) => (
            <div key={name} className="flex flex-col items-center gap-3 px-4 py-7 text-center">
              <span className="keytile keytile-ref !h-12 !w-12 !rounded-2xl">
                <Icon name={icon} className="h-5 w-5" />
              </span>
              <span className="font-mono text-[13.5px]">{name}</span>
              <span className="text-[13.5px] text-fg-3">{body}</span>
            </div>
          ))}
        </Reveal>
      </Section>

      <Section>
        <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_1fr]">
          <div className="flex flex-col items-start gap-6">
            <SectionHead title="Run live jobs" accent="through the engine API.">
              Start the engine and it exposes the same flows over HTTP: create and fund a job, deliver work, accept, dispute,
              respond, and hand a case to the referee.
            </SectionHead>
            <div className="flex flex-wrap gap-3">
              <Link href="/dashboard/new" className="btn btn-ref">
                Open a job
              </Link>
              <Link href="/console" className="btn">
                All routes
              </Link>
            </div>
          </div>
          <Panel>
            <code className="block overflow-x-auto whitespace-pre rounded-xl border border-line bg-ink-2 px-4 py-3 font-mono text-[13px] text-ref">
              cd engine &amp;&amp; npm run server
            </code>
            <div className="flex flex-wrap gap-2">
              {['/health', '/api/config', '/api/jobs', '/api/cases', '/api/receipts', '/api/activity'].map((path) => (
                <Chip key={path}>GET {path}</Chip>
              ))}
              <Chip tone="bolt">POST /api/rule/:id</Chip>
            </div>
            {snapshot ? (
              <p className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px] text-fg-3">
                <span className="flex items-center gap-2">
                  Contract <Hash value={snapshot.contractId} kind="address" />
                </span>
                <span className="flex items-center gap-2">
                  USDC sac <Hash value={snapshot.usdcSacId} kind="address" />
                </span>
              </p>
            ) : null}
          </Panel>
        </div>
      </Section>
    </>
  );
}
