'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { engineError } from '@/lib/engine';
import { amount as usdcAmount, txUrl } from '@/lib/format';

import { Icon } from './icons';
import { ArrowUpRight, Chip, Hash, KeyValue, PanelHead, Rows } from './ui';

type CheckKind = 'none' | 'contains' | 'jsonKeys' | 'count';

type Row = {
  key: string;
  text: string;
  weight: string;
  kind: CheckKind;
  values: string;
  unit: 'words' | 'lines' | 'items';
  min: string;
  max: string;
};

type BuiltCriterion = {
  id: string;
  text: string;
  weight: number;
  check?:
    | { type: 'contains'; all: string[] }
    | { type: 'jsonKeys'; keys: string[] }
    | { type: 'count'; unit: 'words' | 'lines' | 'items'; min?: number; max?: number };
};

type Created = {
  jobId: number;
  termsHash: string;
  amount: string;
  state: string;
  transactions: { create: string; fund: string };
};

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) sorted[key] = sortValue(source[key]);
    return sorted;
  }
  return value;
}

function canonicalize(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function splitList(value: string): string[] {
  return value
    .split('\n')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

const DECIMAL = /^\d+(\.\d+)?$/;

/// The first thing that stops this form from becoming a job, or null. The terms
/// record two decimals, so an amount with more would not match what is locked.
/// 1.00 USDC, or the most a hosted engine takes from the public if that is less.
function startingAmount(publicCap: string | null): string {
  const cap = Number(publicCap ?? '1');
  return cap > 0 && cap < 1 ? (Math.floor(cap * 100 + 1e-6) / 100).toFixed(2) : '1.00';
}

function findProblem(form: { title: string; spec: string; amount: string; deliveryWindow: string; reviewWindow: string; rows: Row[]; maxJobAmount: string; publicCap: string | null }): string | null {
  if (form.title.trim() === '') return 'Add a title.';
  if (form.spec.trim() === '') return 'Describe what the seller must deliver.';
  const amount = form.amount.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) return 'Enter a positive amount with at most 2 decimals, like 1.00.';
  if (Number(amount) > Number(usdcAmount(form.maxJobAmount))) return `The contract refuses jobs over ${usdcAmount(form.maxJobAmount)} USDC.`;
  if (form.publicCap !== null && Number(amount) > Number(form.publicCap)) {
    return Number(form.publicCap) > 0 ? `This engine takes public jobs up to ${form.publicCap} USDC.` : 'This engine does not take public jobs.';
  }
  if (Number(form.deliveryWindow) < 60) return 'The delivery window must be at least 60 seconds.';
  if (Number(form.reviewWindow) < 30 || Number(form.reviewWindow) > 2_592_000) return 'The review window must be between 30 seconds and 30 days (2592000).';
  for (const [index, row] of form.rows.entries()) {
    const name = `c${index + 1}`;
    if (row.text.trim() === '') return `Write what criterion ${name} says.`;
    if (!DECIMAL.test(row.weight.trim()) || Number(row.weight) <= 0) return `Give criterion ${name} a weight above 0.`;
    if (row.kind === 'contains' && splitList(row.values).length === 0) return `Add the strings criterion ${name} must contain.`;
    if (row.kind === 'jsonKeys' && splitList(row.values).length === 0) return `Add the keys criterion ${name} must have.`;
    if (row.kind === 'count' && row.min === '' && row.max === '') return `Set a minimum or a maximum for criterion ${name}.`;
    if (row.kind === 'count' && row.min !== '' && row.max !== '' && Number(row.min) > Number(row.max)) return `The minimum of criterion ${name} is above its maximum.`;
  }
  return null;
}

function buildCriteria(rows: Row[]): BuiltCriterion[] {
  return rows.map((row, index) => {
    const criterion: BuiltCriterion = {
      id: `c${index + 1}`,
      text: row.text.trim(),
      weight: DECIMAL.test(row.weight.trim()) ? Number(row.weight) : 1,
    };
    if (row.kind === 'contains') {
      const all = splitList(row.values);
      if (all.length > 0) criterion.check = { type: 'contains', all };
    } else if (row.kind === 'jsonKeys') {
      const keys = splitList(row.values);
      if (keys.length > 0) criterion.check = { type: 'jsonKeys', keys };
    } else if (row.kind === 'count' && (row.min !== '' || row.max !== '')) {
      const check: { type: 'count'; unit: 'words' | 'lines' | 'items'; min?: number; max?: number } = {
        type: 'count',
        unit: row.unit,
      };
      if (row.min !== '') check.min = Number(row.min);
      if (row.max !== '') check.max = Number(row.max);
      criterion.check = check;
    }
    return criterion;
  });
}

const EMPTY_ROW: Row = {
  key: 'c1',
  text: '',
  weight: '1',
  kind: 'none',
  values: '',
  unit: 'words',
  min: '',
  max: '',
};

const FIELD = 'flex flex-col gap-2 text-[14px] text-fg-2';

function Step({ n, title, children, action }: { n: number; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="panel flex flex-col gap-5 p-[clamp(18px,2.2vw,28px)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <span className="keytile text-[15px] font-semibold num">{n}</span>
          <h2 className="h3">{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function NewJobBuilder({
  engineUrl,
  buyer,
  seller,
  platformFeeBps,
  maxJobAmount,
}: {
  engineUrl: string;
  buyer: string;
  seller: string;
  platformFeeBps: number;
  maxJobAmount: string;
}) {
  const [title, setTitle] = useState('');
  const [spec, setSpec] = useState('');
  const [typedAmount, setAmount] = useState<string | null>(null);
  const [publicCap, setPublicCap] = useState<string | null>(null);
  const amount = typedAmount ?? startingAmount(publicCap);
  const [rows, setRows] = useState<Row[]>([{ ...EMPTY_ROW }]);
  const [deliveryWindow, setDeliveryWindow] = useState('7200');
  const [reviewWindow, setReviewWindow] = useState('3600');
  const [termsHash, setTermsHash] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);

  // Row keys never repeat, even after a row in the middle is removed.
  const nextKey = useRef(2);
  const limitsAsked = useRef(false);

  const criteria = useMemo(() => buildCriteria(rows), [rows]);

  const terms = useMemo(
    () => ({
      title: title.trim(),
      deliverableSpec: spec.trim(),
      acceptanceCriteria: criteria as unknown[],
      amount: Number.isFinite(Number(amount)) && amount.trim() !== '' ? Number(amount).toFixed(2) : amount,
      currency: 'USDC',
      buyer,
      seller,
    }),
    [title, spec, criteria, amount, buyer, seller],
  );

  useEffect(() => {
    let cancelled = false;
    const text = canonicalize(terms);
    void sha256Hex(text).then((hash) => {
      if (!cancelled) setTermsHash(hash);
    });
    return () => {
      cancelled = true;
    };
  }, [terms]);

  const existingUnchecked = criteria.filter((criterion) => criterion.check === undefined).length;
  const problem = findProblem({ title, spec, amount, deliveryWindow, reviewWindow, rows, maxJobAmount, publicCap });

  function updateRow(index: number, patch: Partial<Row>) {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  /// A hosted engine caps jobs from the public below the contract limit. Asked
  /// when the form is first used, and again on the next field if it did not answer.
  async function readEngineLimits() {
    // On a public site with no engine set, the default address is the visitor's
    // own computer: do not call it before they press the button.
    if (limitsAsked.current || (location.protocol === 'https:' && engineUrl.startsWith('http://127.0.0.1'))) return;
    limitsAsked.current = true;
    try {
      const response = await fetch(`${engineUrl}/health`);
      const body = (await response.json()) as { hosted?: boolean; limits?: { publicJobMaxUsdc?: string } };
      setPublicCap(body.hosted ? (body.limits?.publicJobMaxUsdc ?? null) : null);
    } catch {
      limitsAsked.current = false;
    }
  }

  async function submit() {
    setBusy(true);
    setError(null);
    setCreated(null);
    try {
      const response = await fetch(`${engineUrl}/api/jobs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          deliverableSpec: spec.trim(),
          amount: amount.trim(),
          criteria,
          deliveryWindow: Number(deliveryWindow),
          reviewWindow: Number(reviewWindow),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as Partial<Created> & { message?: string; error?: string };
      if (!response.ok) {
        setError(engineError(engineUrl, response.status, body));
      } else {
        setCreated(body as Created);
        // The card above now holds what was sent. Clear the form so the next
        // job starts from a blank page instead of the previous terms.
        setTitle('');
        setSpec('');
        setAmount(null);
        setRows([{ ...EMPTY_ROW }]);
        setDeliveryWindow('7200');
        setReviewWindow('3600');
      }
    } catch (cause) {
      setError(
        `Could not reach the engine at ${engineUrl}. Start it with "cd engine && npm run server" and try again. (${cause instanceof Error ? cause.message : String(cause)})`,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1.35fr_1fr]" onFocus={() => void readEngineLimits()}>
      <div className="flex min-w-0 flex-col gap-5">
        <Step n={1} title="Write the terms">
          <label className={FIELD}>
            Title
            <input
              className="input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Translate the menu (EN → FR)"
              maxLength={160}
            />
          </label>
          <label className={FIELD}>
            Deliverable specification
            <textarea
              className="input min-h-28"
              value={spec}
              onChange={(event) => setSpec(event.target.value)}
              placeholder="Describe what the seller must deliver."
              maxLength={2000}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className={FIELD}>
              Amount (USDC)
              <input className="input num" value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="1.00" />
            </label>
            <label className={FIELD}>
              Delivery window (s)
              <input
                className="input num"
                value={deliveryWindow}
                onChange={(event) => setDeliveryWindow(event.target.value.replace(/[^0-9]/g, ''))}
                inputMode="numeric"
              />
            </label>
            <label className={FIELD}>
              Review window (s)
              <input
                className="input num"
                value={reviewWindow}
                onChange={(event) => setReviewWindow(event.target.value.replace(/[^0-9]/g, ''))}
                inputMode="numeric"
              />
            </label>
          </div>
        </Step>

        <Step
          n={2}
          title="Pick the checks"
          action={
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                const key = `c${nextKey.current}`;
                nextKey.current += 1;
                setRows((current) => [...current, { ...EMPTY_ROW, key }]);
              }}
            >
              <Icon name="plus" className="h-4 w-4" />
              Add criterion
            </button>
          }
        >
          <p className="text-[14.5px] leading-relaxed text-fg-3">
            A criterion with a check is decided exactly on the delivered bytes. A criterion with no check splits its weight at the
            midpoint, held inside the parties&apos; offers.
          </p>
          {rows.map((row, index) => (
            <div key={row.key} className="flex flex-col gap-4 rounded-2xl border border-line bg-ink-2 p-4">
              <div className="flex items-center justify-between gap-3">
                <Chip tone={criteria[index]?.check ? 'ref' : 'plain'}>
                  c{index + 1} · {criteria[index]?.check ? 'decided by code' : 'midpoint'}
                </Chip>
                {rows.length > 1 ? (
                  <button
                    type="button"
                    className="inline-flex cursor-pointer items-center gap-1.5 text-[13.5px] text-fg-3 hover:text-fail"
                    onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                  >
                    <Icon name="x" className="h-3.5 w-3.5" />
                    Remove
                  </button>
                ) : null}
              </div>
              <input
                className="input !bg-panel"
                aria-label={`Criterion ${index + 1} text`}
                value={row.text}
                onChange={(event) => updateRow(index, { text: event.target.value })}
                placeholder="What the criterion says"
              />
              <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
                <label className={FIELD}>
                  Check
                  <select className="input !bg-panel" value={row.kind} onChange={(event) => updateRow(index, { kind: event.target.value as CheckKind })}>
                    <option value="none">No check (unchecked, midpoint)</option>
                    <option value="contains">Contains all strings</option>
                    <option value="jsonKeys">JSON has keys</option>
                    <option value="count">Word / line / item count</option>
                  </select>
                </label>
                <label className={FIELD}>
                  Weight
                  <input
                    className="input !bg-panel num"
                    value={row.weight}
                    onChange={(event) => updateRow(index, { weight: event.target.value })}
                    inputMode="decimal"
                  />
                </label>
              </div>
              {row.kind === 'contains' || row.kind === 'jsonKeys' ? (
                <label className={FIELD}>
                  {row.kind === 'contains' ? 'Strings (one per line)' : 'Keys (one per line)'}
                  <textarea
                    className="input min-h-20 !bg-panel font-mono !text-[13px]"
                    value={row.values}
                    onChange={(event) => updateRow(index, { values: event.target.value })}
                    placeholder={row.kind === 'contains' ? 'Bonjour\nMerci' : 'title\nitems'}
                  />
                </label>
              ) : null}
              {row.kind === 'count' ? (
                <div className="grid gap-4 sm:grid-cols-3">
                  <label className={FIELD}>
                    Unit
                    <select className="input !bg-panel" value={row.unit} onChange={(event) => updateRow(index, { unit: event.target.value as Row['unit'] })}>
                      <option value="words">words</option>
                      <option value="lines">lines</option>
                      <option value="items">items</option>
                    </select>
                  </label>
                  <label className={FIELD}>
                    Min
                    <input
                      className="input !bg-panel num"
                      value={row.min}
                      onChange={(event) => updateRow(index, { min: event.target.value.replace(/[^0-9]/g, '') })}
                      inputMode="numeric"
                    />
                  </label>
                  <label className={FIELD}>
                    Max
                    <input
                      className="input !bg-panel num"
                      value={row.max}
                      onChange={(event) => updateRow(index, { max: event.target.value.replace(/[^0-9]/g, '') })}
                      inputMode="numeric"
                    />
                  </label>
                </div>
              ) : null}
            </div>
          ))}
          {existingUnchecked > 0 ? (
            <p className="flex items-start gap-3 text-[14px] leading-relaxed text-pip">
              <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-pip" aria-hidden />
              {existingUnchecked === 1
                ? '1 criterion has no check: its weight splits at the midpoint if this job is disputed.'
                : `${existingUnchecked} criteria have no check: their weight splits at the midpoint if this job is disputed.`}
            </p>
          ) : null}
        </Step>
      </div>

      <div className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-24">
        <Step n={3} title="Fund it">
          <p className="rounded-2xl border border-ref-dim bg-ink-2 px-4 py-3.5 text-[14.5px] font-medium leading-relaxed text-ref">
            Paid by Bound&apos;s shared test account. No wallet needed.
          </p>
          <p className="text-[14.5px] leading-relaxed text-fg-2">
            The engine creates the job and funds it in two Stellar Testnet transactions. It holds the test keys; this page never
            sees them.
          </p>
          <button type="button" className="btn btn-ref w-full" disabled={problem !== null || busy} onClick={() => void submit()}>
            {busy ? 'Sending…' : 'Create and fund job'}
          </button>
          {problem ? <p className="text-[13.5px] leading-relaxed text-fg-3">{problem}</p> : null}
          {error ? (
            <p role="alert" className="rounded-2xl border border-fail-dim bg-ink-2 px-4 py-3.5 text-[14px] leading-relaxed text-fail">
              {error}
            </p>
          ) : null}
          {created ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-ref-dim bg-ink-2 p-4 text-[14px]">
              <p className="font-medium text-ref">
                Job #{created.jobId} created · {created.state}
              </p>
              <Hash value={created.termsHash} head={12} tail={6} />
              <a className="link inline-flex items-center gap-1 self-start" href={txUrl(created.transactions.create)} target="_blank" rel="noreferrer">
                Create transaction <ArrowUpRight />
              </a>
              <a className="link inline-flex items-center gap-1 self-start" href={txUrl(created.transactions.fund)} target="_blank" rel="noreferrer">
                Fund transaction <ArrowUpRight />
              </a>
              <p className="leading-relaxed text-fg-3">
                The dashboard reads the engine snapshot. Re-run <code className="font-mono text-[13px]">npm run demo</code> or the
                engine CLI to refresh the snapshot with the new job, then deliver against it with the engine API.
              </p>
              <Link href="/explorer" className="btn btn-sm self-start">
                Open the explorer
              </Link>
            </div>
          ) : null}
          <p className="break-words text-[13.5px] text-fg-3">
            Engine endpoint <code className="font-mono text-[12.5px] text-fg-2">{engineUrl}/api/jobs</code>
          </p>
        </Step>

        <section className="panel flex flex-col gap-5 p-[clamp(18px,2.2vw,28px)]">
          <PanelHead icon="hash" title="Terms hash, live" />
          <p className="break-all rounded-2xl border border-ref-dim bg-ink-2 px-4 py-3.5 font-mono text-[13px] leading-relaxed text-ref">{termsHash || '…'}</p>
          <p className="text-[13.5px] leading-relaxed text-fg-3">SHA-256 of the canonical terms. It changes with every edit, and both sides sign up to it.</p>
          <Rows className="border-t border-line">
            <KeyValue label="Buyer">
              <Hash value={buyer} kind="address" />
            </KeyValue>
            <KeyValue label="Seller">
              <Hash value={seller} kind="address" />
            </KeyValue>
            <KeyValue label="Platform fee">{(platformFeeBps / 100).toFixed(2)}%, locked at creation</KeyValue>
          </Rows>
          <details className="group rounded-2xl border border-line bg-ink-2">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[14px] text-fg-2 [&::-webkit-details-marker]:hidden">
              Canonical terms JSON
              <Icon name="chevron" className="h-4 w-4 text-fg-3 transition-transform group-open:rotate-180" />
            </summary>
            <pre className="code max-h-56 overflow-auto !whitespace-pre-wrap !break-all !rounded-t-none !border-x-0 !border-b-0">{canonicalize(terms)}</pre>
          </details>
        </section>
      </div>
    </div>
  );
}
