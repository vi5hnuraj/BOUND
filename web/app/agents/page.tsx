import Link from 'next/link';

import { MandatePanel } from '@/components/home/stage-panels';
import { MandateConsole } from '@/components/mandate-console';
import { Body, Panel } from '@/components/records';
import { Reveal } from '@/components/reveal';
import { Chip, Hash, KeyTile, KeyValue, NoSnapshot, PageHero, PanelHead, roleTone, Rows, Section, SectionHead } from '@/components/ui';
import type { IconName } from '@/components/icons';
import { amount, pct } from '@/lib/format';
import { jobsFor, snapshotSafe } from '@/lib/view';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Agents',
  description: 'Give an agent key a mandate with a budget, a daily cap, an expiry and one allowed seller. The contract enforces the limits; revoke in one tap.',
};

const ROLE_ICON: Record<string, IconName> = {
  buyer: 'coins',
  seller: 'truck',
  arbiter: 'scale',
  treasury: 'lock',
  owner: 'key',
  agent: 'agent',
  mandate: 'file',
};

export default async function AgentsPage() {
  const snapshot = await snapshotSafe();
  if (!snapshot) return <NoSnapshot />;
  const { mandate, config } = snapshot;
  // The mandate is a contract, not an agent; it gets its own section below.
  const entries = Object.entries(snapshot.roles).filter(([key]) => key !== 'mandate' || !mandate);

  return (
    <>
      <PageHero kicker="Agents · on-chain mandate" title="Your agents get keys." accent="You keep the account.">
        Each agent signs with its own Stellar key, scoped by the mandate contract to a budget, a daily cap, a per-job cap, an
        allowed seller and an expiry. The agent key holds no USDC. Everything it does settles as the principal, and you can
        revoke the key in one tap. The referee rules and the treasury pulls its fees the same way.
      </PageHero>

      <Body>
        <Section className="flex flex-col gap-9">
          <SectionHead title="Give an agent a key." accent="Keep the account.">
            No wallet extension needed. This tab makes an owner account, funds it from the Testnet faucet (Friendbot XLM and
            a little Testnet USDC), makes an agent key, and signs the approve and revoke calls itself. The mandate contract
            enforces the limits on every job and every paid API call. Revoke whenever you like.
          </SectionHead>
          <MandateConsole
            engineUrl={process.env['NEXT_PUBLIC_ENGINE_URL'] ?? 'http://127.0.0.1:8787'}
            defaultSeller={snapshot.roles.seller?.address ?? ''}
            defaultAgent={mandate?.agent ?? ''}
          />
        </Section>
      </Body>

      <Body>
        <div className="mesh sm:grid-cols-2 lg:grid-cols-3">
          {entries.map(([key, role]) => {
            const balance = snapshot.balances[key];
            return (
              <article key={key} className="flex flex-col gap-5 p-[clamp(18px,2.2vw,28px)]">
                <div className="flex items-start justify-between gap-3">
                  <KeyTile icon={ROLE_ICON[key] ?? 'agent'} tone={roleTone(key)} />
                  <Chip tone={roleTone(key)}>{role.role}</Chip>
                </div>
                <h2 className="text-[26px] font-semibold tracking-[-0.03em]">{role.name}</h2>
                <Rows className="border-t border-line">
                  <KeyValue label="Address">
                    <Hash value={role.address} kind="address" />
                  </KeyValue>
                  <KeyValue label="Wallet">{balance !== undefined ? `${amount(balance)} USDC` : 'not in the snapshot'}</KeyValue>
                  <KeyValue label="Jobs on record">{jobsFor(snapshot, role.address).length}</KeyValue>
                </Rows>
                <div className="mt-auto flex flex-wrap gap-2.5">
                  <Link href={`/agents/${role.address}`} className="btn btn-sm">
                    Agent page
                  </Link>
                  <Link href={`/reputation/${role.address}`} className="btn btn-sm">
                    Reputation
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </Body>

      {mandate ? (
        <Section className="flex flex-col gap-9">
          <SectionHead title="A delegated key" accent="with on-chain limits, as recorded.">
            Scout holds no USDC. It can only open jobs or pay approved sellers through the mandate contract, and the contract
            itself checks the per-job cap, the daily cap, the total budget, the allowed seller and the expiry before any money
            moves. The recorded run below ended the way the contract says: the key worked inside the policy, a call over the
            daily cap was refused, then the mandate expired and the unspent budget came back.
          </SectionHead>
          <Reveal className="stage">
            <div className="stage-in">
              <MandatePanel mandate={mandate} snapshot={snapshot} />
            </div>
          </Reveal>
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel>
              <PanelHead icon="activity" title="Mandate transactions" />
              <ol className="thread flex flex-col gap-4">
                {(
                  [
                    ['Set the mandate', mandate.txs.set],
                    ['Paid API call (x402)', mandate.txs.pay ?? null],
                    ['Create the job', mandate.txs.create],
                    ['Accept the delivery', mandate.txs.accept],
                    ['Close at expiry', mandate.txs.closeExpired ?? null],
                    ['Revoke', mandate.txs.revoke],
                  ] as [string, string | null][]
                )
                  .filter((entry): entry is [string, string] => entry[1] !== null && entry[1] !== undefined)
                  .map(([label, tx], index) => (
                    <li key={label} className="flex items-center gap-4">
                      <span className="node">{index + 1}</span>
                      <span className="flex flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[15px]">
                        {label}
                        <Hash value={tx} kind="tx" head={8} tail={6} />
                      </span>
                    </li>
                  ))}
              </ol>
            </Panel>
            <Panel>
              <PanelHead icon="file" title="The contract behind it" />
              <Rows>
                <KeyValue label="Contract">
                  <Hash value={mandate.contractId} kind="address" head={10} tail={6} />
                </KeyValue>
                <KeyValue label="Agent key">
                  <Hash value={mandate.agent} kind="address" head={10} tail={6} />
                </KeyValue>
                <KeyValue label="Job through it">
                  <Link href={`/explorer/${mandate.jobId}`} className="link">
                    Job {mandate.jobId}
                  </Link>{' '}
                  <span className="text-fg-3">· {amount(mandate.spent)} USDC put into escrow</span>
                </KeyValue>
              </Rows>
              <p className="mt-auto text-[14px] leading-relaxed text-fg-3">
                Each refused call was simulated against the live contract: nothing was signed and no fee was paid. The
                mandate&apos;s spent total did not move. The recorded run used mandate contract v2 (daily cap and direct
                payments); the earlier job 5 ran on v1.
              </p>
            </Panel>
          </div>
        </Section>
      ) : null}

      <Section className="flex flex-col gap-9">
        <SectionHead title="How an owner" accent="gives an agent a budget.">
          Each agent runs on its own Stellar account, and you decide how much USDC sits in it. That balance is the budget: an
          agent can never spend more than the account holds. Topping it up raises the budget; moving the rest out lowers it.
        </SectionHead>
        <Reveal className="mesh sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              ['coins', 'pip', 'Buyer account', 'Its USDC balance is the budget.'],
              ['truck', 'bolt', 'Seller account', 'Receives payouts and never needs funds.'],
              ['scale', 'ref', 'Referee account', 'Signs verdicts and pays its own transaction fees in XLM.'],
              ['key', 'plain', 'Owner account', 'Holds the caps, the pause, the fee setters and the upgrade.'],
            ] as const
          ).map(([icon, tone, title, body]) => (
            <div key={title} className="flex flex-col gap-4 p-6">
              <KeyTile icon={icon} tone={tone} />
              <h3 className="h3">{title}</h3>
              <p className="text-[15px] leading-relaxed text-fg-2">{body}</p>
            </div>
          ))}
        </Reveal>
        <p className="max-w-[86ch] text-[15px] leading-relaxed text-fg-3">
          The escrow bounds each job on top: {amount(config.maxJobAmount)} USDC per job, {amount(config.maxOpenValue)} USDC open
          in total, platform fee {pct(config.platformFeeBps)}, arbitration {pct(config.arbitrationFeeBps)}, all locked when a job
          is created. For a key you trust less, the mandate contract enforces its own, smaller limits before a job ever reaches
          the escrow.
        </p>
      </Section>
    </>
  );
}
