import Link from 'next/link';

import { ClampPlayground } from '@/components/clamp-playground';
import { Chip, Eyebrow, Hash, Notice } from '@/components/ui';
import { snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';

export default function PlayPage() {
  const snapshot = snapshotSafe();
  const featured = snapshot?.jobs.find((job) => job.flow === 'dispute');
  const arbitration = featured?.arbitration;

  return (
    <div className="wrap flex flex-col gap-10 py-10">
      <header className="flex flex-col gap-3">
        <Eyebrow tone="ref">Sandbox</Eyebrow>
        <h1 className="h2">Try to break the guardrail.</h1>
        <p className="lede">
          This is the dispute from the live run, prefilled with the same terms, checks, band and offers. Drag the slider as if
          you were a corrupt referee proposing any award you like. The band, the clamp and the payout are recomputed in your
          browser with the same arithmetic the contract runs.
        </p>
      </header>

      {featured && arbitration ? (
        <section className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
          <div className="panel flex flex-col gap-5 p-6">
            <Eyebrow>Bounded settlement playground · job #{featured.jobId}</Eyebrow>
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
            <p className="text-[12.5px] text-fg-3">
              Mint bar: the rule band. Amber dashed bracket: the range the parties&apos; offers allow. White line: where the
              proposal settles after the clamp. The contract itself rejects anything outside the offers, so the clamp is the
              second wall behind the chain&apos;s check.
            </p>
          </div>

          <div className="flex flex-col gap-6">
            <div className="panel p-5">
              <Eyebrow>The prefilled case</Eyebrow>
              <dl className="mt-3 flex flex-col gap-3 text-[13.5px]">
                <div>
                  <dt className="label">deliverable</dt>
                  <dd className="mt-1 text-fg-2">
                    A JSON object with six label fields{featured.deliverable ? `, deliverableHash ${featured.deliverable.hash.slice(0, 16)}…` : ''}.
                  </dd>
                </div>
                <div>
                  <dt className="label">criteria</dt>
                  <dd className="mt-1 flex flex-col gap-1.5 text-fg-2">
                    {arbitration.signals.criteria.map((c) => (
                      <div key={c.id} className="flex items-start gap-2">
                        <Chip tone={c.kind === 'check' ? 'ref' : 'plain'}>{c.check ?? c.kind}</Chip>
                        <span className="flex-1">{c.text}</span>
                        <span className="font-mono text-[12px] text-fg-3">w {c.weight}</span>
                      </div>
                    ))}
                  </dd>
                </div>
                <div>
                  <dt className="label">result</dt>
                  <dd className="mt-1 text-fg-2">
                    Checks earned {arbitration.signals.earnedWeight.toFixed(2)} of {arbitration.signals.totalWeight} weight;{' '}
                    {arbitration.signals.openWeight} open. Band {arbitration.band.lowBps}–{arbitration.band.highBps}; offers{' '}
                    {arbitration.ruling.offers.lowBps}–{arbitration.ruling.offers.highBps}; ruling{' '}
                    <span className="text-ref">{arbitration.ruling.sellerAwardBps} bps</span>.
                  </dd>
                </div>
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link href={`/cases/${featured.jobId}`} className="btn">
                  Case file
                </Link>
                <Link href={`/explorer/${featured.jobId}`} className="btn">
                  Live run
                </Link>
              </div>
            </div>

            <div className="panel p-5">
              <Eyebrow>Why this is the line the claim rests on</Eyebrow>
              <p className="mt-3 text-[13.5px] leading-relaxed text-fg-2">
                A rule decides only what code can verify. Each acceptance criterion is a check on the delivered bytes — keys
                present, schema satisfied, strings contained, line counts, language, regex — or it is left unchecked and splits
                at the midpoint. Verified credit is fixed; open weight is undecided; the centre of the band is the ruling, held
                inside the parties&apos; offers. There is no keyword scoring and no model: counting shared words measures
                vocabulary, not delivery.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Chip>json</Chip>
                <Chip>jsonKeys</Chip>
                <Chip>count</Chip>
                <Chip>language</Chip>
                <Chip>regex</Chip>
                <Chip>contains</Chip>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <Notice tone="pip">No dispute is on record yet. Run the demo in engine/ first.</Notice>
      )}

      <section className="panel p-5">
        <Eyebrow>The other side of the sandbox: live jobs through the engine API</Eyebrow>
        <p className="mt-3 text-[14px] leading-relaxed text-fg-2">
          Start the engine with <code className="font-mono text-fg">cd engine &amp;&amp; npm run server</code> and it exposes the
          same flows over HTTP on <code className="font-mono text-fg">127.0.0.1:8787</code>: create and fund a job, deliver work,
          accept, dispute, respond, and hand a case to the referee with <code className="font-mono text-fg">POST /api/rule/:id</code>.
          Open a job from the <Link href="/dashboard/new" className="link">job builder</Link>.
        </p>
        <div className="mt-4 flex flex-wrap gap-2 text-[12px]">
          {['/health', '/api/config', '/api/jobs', '/api/cases', '/api/receipts', '/api/activity'].map((path) => (
            <span key={path} className="chip">
              GET {path}
            </span>
          ))}
        </div>
        <p className="mt-3 text-[12.5px] text-fg-3">
          Contract <Hash value={snapshot?.contractId ?? ''} kind="address" /> · USDC sac <Hash value={snapshot?.usdcSacId ?? ''} kind="address" />
        </p>
      </section>
    </div>
  );
}
