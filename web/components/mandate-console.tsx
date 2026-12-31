'use client';

import { useState } from 'react';
import { Keypair } from '@stellar/stellar-sdk';

import { txUrl } from '@/lib/format';

import { Icon } from './icons';
import { ArrowUpRight, Chip, Hash } from './ui';

/// The browser side of the agent mandate: "give an agent a key".
///
/// 01 the agent makes its own Stellar key in this tab (the secret is shown once
///    and never sent anywhere); 02 the principal approves limits (budget,
///    per-job cap, daily cap, expiry, allowed seller) and the local engine
///    signs the on-chain `set_mandate` call with the Testnet principal key;
/// 03 the mandate contract enforces the limits and the principal can revoke in
///    one tap. Every action is a real Testnet transaction with a hash.

/// The mandate as the engine returns it (normalizeMandate in engine/src/mandate.ts).
type ChainMandate = {
  principal: string;
  agent: string;
  allowedSeller: string | null;
  perJobCap: string;
  perDayCap: string;
  totalBudget: string;
  spent: string;
  daySpent: string;
  dayStartedAt: number;
  expiresAt: number;
  createdAt: number;
  revoked: boolean;
};

type Live = {
  configured?: boolean;
  contractId?: string;
  version?: string;
  agent?: string;
  principal?: string;
  active?: boolean;
  remaining?: string;
  remainingToday?: string;
  mandate?: ChainMandate | null;
  message?: string;
  error?: string;
};

type Notice = { label: string; tx: string; extra?: string };

const G_ADDRESS = /^G[A-Z2-7]{55}$/;
const FIELD = 'flex flex-col gap-2 text-[14px] text-fg-2';

/// "0.25" → "2500000" (7 decimals), without floating point.
function toUnits(value: string, decimals = 7): string | null {
  const clean = value.trim();
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const [whole, frac = ''] = clean.split('.');
  if (frac.length > decimals) return null;
  return (BigInt(whole!) * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals))).toString();
}

function usdc(units: string | undefined | null, places = 2): string {
  if (!units) return '0.00';
  const value = Number(units) / 10 ** 7;
  return value.toFixed(places).replace(/\.?0+$/, '') || '0';
}

function when(unixSeconds: number | undefined | null): string {
  if (!unixSeconds) return '—';
  return new Date(unixSeconds * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function friendly(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/MandateExists/.test(message)) return 'This agent key already has a live mandate. Use a new key, or revoke the old mandate first.';
  if (/AgentIsPrincipal/.test(message)) return 'The agent key cannot be the principal account.';
  if (/CapAboveBudget|InvalidCap|InvalidBudget|InvalidDailyCap/.test(message)) return `The contract refused these limits: ${message}`;
  if (/ExpiryInPast/.test(message)) return 'The expiry must be in the future.';
  if (/MandateRevoked/.test(message)) return 'This mandate is already closed.';
  if (/MandateExpired/.test(message)) return 'This mandate has expired. Close it to return the unspent budget.';
  if (/NotPrincipal/.test(message)) return 'Only the principal can do that.';
  if (/fetch failed|Failed to fetch|ERR_CONNECTION_REFUSED|ECONNREFUSED/i.test(message)) {
    return 'Could not reach the engine. Start it with "cd engine && npm run server" and try again.';
  }
  return message.slice(0, 300);
}

export function MandateConsole({
  engineUrl,
  defaultSeller,
  defaultAgent,
}: {
  engineUrl: string;
  defaultSeller: string;
  defaultAgent: string;
}) {
  const [agentAddr, setAgentAddr] = useState(defaultAgent);
  const [agentSecret, setAgentSecret] = useState('');
  const [copied, setCopied] = useState<'key' | 'secret' | null>(null);
  const [totalBudget, setTotalBudget] = useState('0.50');
  const [perJobCap, setPerJobCap] = useState('0.25');
  const [perDayCap, setPerDayCap] = useState('0.30');
  const [expiryMinutes, setExpiryMinutes] = useState('60');
  const [allowedSeller, setAllowedSeller] = useState(defaultSeller);
  const [busy, setBusy] = useState<'key' | 'approve' | 'revoke' | 'read' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [live, setLive] = useState<Live | null>(null);

  const validAgent = G_ADDRESS.test(agentAddr.trim());
  const budgetUnits = toUnits(totalBudget);
  const jobUnits = toUnits(perJobCap);
  const dayUnits = toUnits(perDayCap);
  const minutes = Number(expiryMinutes);
  const validLimits =
    budgetUnits !== null &&
    jobUnits !== null &&
    dayUnits !== null &&
    BigInt(jobUnits) > 0n &&
    BigInt(dayUnits) > 0n &&
    BigInt(budgetUnits) > 0n &&
    BigInt(jobUnits) <= BigInt(dayUnits) &&
    BigInt(dayUnits) <= BigInt(budgetUnits) &&
    Number.isFinite(minutes) &&
    minutes >= 1 &&
    G_ADDRESS.test(allowedSeller.trim());

  async function copy(value: string, which: 'key' | 'secret') {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(which);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // clipboard may be unavailable; the value is still selectable
    }
  }

  function createKey() {
    const pair = Keypair.random();
    setAgentAddr(pair.publicKey());
    setAgentSecret(pair.secret());
    setLive(null);
    setNotice(null);
    setError(null);
  }

  async function readChain(agent = agentAddr.trim()) {
    setBusy('read');
    setError(null);
    try {
      const query = G_ADDRESS.test(agent) ? `?agent=${agent}` : '';
      const response = await fetch(`${engineUrl}/api/mandate${query}`, { cache: 'no-store' });
      const body = (await response.json().catch(() => ({}))) as Live;
      if (!response.ok) throw new Error(body.message ?? body.error ?? `The engine answered ${response.status}.`);
      setLive(body);
    } catch (cause) {
      setLive(null);
      setError(friendly(cause));
    } finally {
      setBusy(null);
    }
  }

  async function approve() {
    if (!validAgent || !validLimits) return;
    setBusy('approve');
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`${engineUrl}/api/mandate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          agent: agentAddr.trim(),
          // The engine parses decimal USDC strings ("0.10" -> 1000000 units).
          totalBudget: totalBudget.trim(),
          perJobCap: perJobCap.trim(),
          perDayCap: perDayCap.trim(),
          expiresInSeconds: Math.round(minutes * 60),
          allowedSeller: allowedSeller.trim(),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { tx?: string; message?: string; error?: string; state?: Live };
      if (!response.ok || !body.tx) throw new Error(body.message ?? body.error ?? `The engine answered ${response.status}.`);
      if (body.state) setLive(body.state);
      setNotice({ label: 'Mandate approved on chain', tx: body.tx, extra: `${usdc(budgetUnits)} USDC budget · ${usdc(dayUnits)} USDC per day · ${usdc(jobUnits)} USDC per job` });
    } catch (cause) {
      setError(friendly(cause));
    } finally {
      setBusy(null);
    }
  }

  async function revoke() {
    const agent = live?.agent ?? agentAddr.trim();
    if (!G_ADDRESS.test(agent)) return;
    setBusy('revoke');
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`${engineUrl}/api/mandate/revoke`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ agent }),
      });
      const body = (await response.json().catch(() => ({}))) as { tx?: string; returned?: string; message?: string; error?: string; state?: Live };
      if (!response.ok || !body.tx) throw new Error(body.message ?? body.error ?? `The engine answered ${response.status}.`);
      if (body.state) setLive(body.state);
      setNotice({ label: 'Mandate revoked: unspent budget returned', tx: body.tx, extra: `${usdc(body.returned)} USDC came back to the principal` });
    } catch (cause) {
      setError(friendly(cause));
    } finally {
      setBusy(null);
    }
  }

  const mandate = live?.mandate ?? null;
  const active = Boolean(live?.active);
  const statusChip = !mandate
    ? null
    : mandate.revoked
      ? 'closed'
      : live?.active
        ? 'active'
        : Date.now() / 1000 > mandate.expiresAt
          ? 'expired'
          : 'inactive';

  return (
    <div className="flex flex-col gap-5">
      <div className="mesh gap-px sm:grid-cols-2 lg:grid-cols-3">
        <section className="flex flex-col gap-4 p-[clamp(18px,2.2vw,28px)]">
          <div className="flex items-center gap-3">
            <span className="keytile text-[14px] font-semibold num">01</span>
            <h3 className="h3">The agent asks</h3>
          </div>
          <p className="text-[15px] leading-relaxed text-fg-2">
            The key is made in this browser tab. The private key is shown once and never sent to the engine or the chain.
          </p>
          <button type="button" className="btn btn-sm self-start" onClick={createKey} disabled={busy !== null}>
            <Icon name="key" className="h-4 w-4" />
            Create agent key
          </button>
          <label className={FIELD}>
            Agent public key
            <input
              className="input font-mono !text-[12.5px]"
              aria-label="Agent public key"
              value={agentAddr}
              onChange={(event) => {
                setAgentAddr(event.target.value.trim());
                setAgentSecret('');
              }}
              placeholder="G…"
              spellCheck={false}
            />
          </label>
          {agentSecret ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-pip-dim bg-ink-2 p-4">
              <p className="text-[13px] font-medium text-pip">Save the agent secret key now. It is not stored anywhere.</p>
              <code className="break-all font-mono text-[12px] text-fg-2">{agentSecret}</code>
              <button type="button" className="btn btn-sm self-start" onClick={() => void copy(agentSecret, 'secret')}>
                {copied === 'secret' ? 'Copied' : 'Copy secret key'}
              </button>
            </div>
          ) : null}
          {validAgent ? (
            <button type="button" className="link inline-flex cursor-pointer items-center gap-1 self-start text-[13.5px]" onClick={() => void copy(agentAddr.trim(), 'key')}>
              {copied === 'key' ? 'Address copied' : 'Copy agent address'}
            </button>
          ) : null}
        </section>

        <section className="flex flex-col gap-4 p-[clamp(18px,2.2vw,28px)]">
          <div className="flex items-center gap-3">
            <span className="keytile text-[14px] font-semibold num">02</span>
            <h3 className="h3">You approve with limits</h3>
          </div>
          <p className="text-[15px] leading-relaxed text-fg-2">
            One on-chain call authorizes that key: a total budget, a daily cap, a per-job cap, one allowed seller and an
            expiry. USDC leaves the principal account and sits in the mandate contract.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={FIELD}>
              Total budget (USDC)
              <input className="input num" aria-label="Total budget" value={totalBudget} onChange={(event) => setTotalBudget(event.target.value)} inputMode="decimal" />
            </label>
            <label className={FIELD}>
              Per day (USDC)
              <input className="input num" aria-label="Per day cap" value={perDayCap} onChange={(event) => setPerDayCap(event.target.value)} inputMode="decimal" />
            </label>
            <label className={FIELD}>
              Per job (USDC)
              <input className="input num" aria-label="Per job cap" value={perJobCap} onChange={(event) => setPerJobCap(event.target.value)} inputMode="decimal" />
            </label>
            <label className={FIELD}>
              Expires in (minutes)
              <input className="input num" aria-label="Expires in minutes" value={expiryMinutes} onChange={(event) => setExpiryMinutes(event.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" />
            </label>
          </div>
          <label className={FIELD}>
            Allowed seller
            <input className="input font-mono !text-[12.5px]" aria-label="Allowed seller" value={allowedSeller} onChange={(event) => setAllowedSeller(event.target.value.trim())} spellCheck={false} />
          </label>
          <button type="button" className="btn btn-ref self-start" onClick={() => void approve()} disabled={busy !== null || !validAgent || !validLimits}>
            {busy === 'approve' ? 'Approving…' : 'Approve: give this key a mandate'}
          </button>
          {!validLimits ? (
            <p className="text-[13px] leading-relaxed text-fg-3">
              Use positive amounts with per job ≤ per day ≤ total budget and a whole number of minutes.
            </p>
          ) : null}
          <p className="text-[13px] leading-relaxed text-fg-3">
            The local engine signs with the Testnet principal key in <code className="font-mono text-[12.5px]">engine/.env</code>.
            The browser holds no principal key.
          </p>
        </section>

        <section className="flex flex-col gap-4 p-[clamp(18px,2.2vw,28px)]">
          <div className="flex items-center gap-3">
            <span className="keytile text-[14px] font-semibold num">03</span>
            <h3 className="h3">The contract enforces it</h3>
          </div>
          <p className="text-[15px] leading-relaxed text-fg-2">
            Every call checks the budget, the daily cap, the per-job cap, the allowed seller and the expiry in code. Revoke in
            one tap and the unspent budget comes straight back.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" className="btn btn-sm" onClick={() => void readChain()} disabled={busy !== null}>
              {busy === 'read' ? 'Reading…' : 'Read live mandate'}
            </button>
            {active ? (
              <button type="button" className="btn btn-sm" onClick={() => void revoke()} disabled={busy !== null}>
                {busy === 'revoke' ? 'Revoking…' : 'Revoke in one tap'}
              </button>
            ) : null}
          </div>
          {live && live.configured === false ? (
            <p className="text-[14px] leading-relaxed text-pip">{live.message ?? 'The mandate contract is not configured in engine/.env.'}</p>
          ) : null}
          {mandate ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4 text-[14px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {active ? 'Live mandate' : 'Mandate'} <span className="text-fg-3">· v{live?.version ?? '2'}</span>
                </span>
                {statusChip ? <Chip tone={active ? 'ref' : 'plain'}>{statusChip}</Chip> : null}
              </div>
              <dl className="flex flex-col divide-y divide-line">
                {[
                  ['Budget spent', `${usdc(mandate.spent, 4)} / ${usdc(mandate.totalBudget)} USDC`],
                  ['Spent today', `${usdc(mandate.daySpent, 4)} / ${usdc(mandate.perDayCap)} USDC`],
                  ['Remaining today', `${usdc(live?.remainingToday, 4)} USDC`],
                  ['Cap per job', `${usdc(mandate.perJobCap)} USDC`],
                  ['Expires', when(mandate.expiresAt)],
                  ['Agent key', mandate.agent],
                ].map(([label, value]) => (
                  <div key={String(label)} className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-fg-3">{label}</dt>
                    <dd className="num min-w-0 text-right">{value}</dd>
                  </div>
                ))}
              </dl>
              {live?.contractId ? (
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-fg-3">
                  Contract <Hash value={live.contractId} kind="address" head={10} tail={6} />
                </div>
              ) : null}
            </div>
          ) : live && live.configured !== false ? (
            <p className="text-[14px] leading-relaxed text-fg-3">This agent key has no mandate on chain yet.</p>
          ) : (
            <p className="text-[14px] leading-relaxed text-fg-3">
              Press &ldquo;Read live mandate&rdquo; to read this agent key&apos;s mandate from the chain.
            </p>
          )}
        </section>
      </div>

      {error ? (
        <p role="alert" className="rounded-2xl border border-fail-dim bg-ink-2 px-4 py-3.5 text-[14px] leading-relaxed text-fail">
          {error}
        </p>
      ) : null}

      {notice ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-ref-dim bg-ink-2 p-4 text-[14px]">
          <p className="font-medium text-ref">{notice.label}</p>
          {notice.extra ? <p className="text-fg-2">{notice.extra}</p> : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Hash value={notice.tx} kind="tx" head={10} tail={6} />
            <a className="link inline-flex items-center gap-1 self-start" href={txUrl(notice.tx)} target="_blank" rel="noreferrer">
              Open on Stellar Expert <ArrowUpRight />
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
}
