'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';

import { txUrl } from '@/lib/format';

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
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function buildCriteria(rows: Row[]): BuiltCriterion[] {
  return rows.map((row, index) => {
    const criterion: BuiltCriterion = {
      id: `c${index + 1}`,
      text: row.text.trim(),
      weight: Number(row.weight) || 1,
    };
    if (row.kind === 'contains') {
      const all = splitList(row.values);
      if (all.length > 0) criterion.check = { type: 'contains', all };
    } else if (row.kind === 'jsonKeys') {
      const keys = splitList(row.values);
      if (keys.length > 0) criterion.check = { type: 'jsonKeys', keys };
    } else if (row.kind === 'count') {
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

export function NewJobBuilder({
  engineUrl,
  buyer,
  seller,
  platformFeeBps,
}: {
  engineUrl: string;
  buyer: string;
  seller: string;
  platformFeeBps: number;
}) {
  const [title, setTitle] = useState('');
  const nextKey = useRef(2);
  const [spec, setSpec] = useState('');
  const [amount, setAmount] = useState('1.00');
  const [rows, setRows] = useState<Row[]>([{ ...EMPTY_ROW }]);
  const [deliveryWindow, setDeliveryWindow] = useState('7200');
  const [reviewWindow, setReviewWindow] = useState('3600');
  const [termsHash, setTermsHash] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);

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
  const ready = title.trim() !== '' && spec.trim() !== '' && Number(amount) > 0 && criteria.every((c) => c.text !== '');

  function updateRow(index: number, patch: Partial<Row>) {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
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
          amount,
          criteria,
          deliveryWindow: Number(deliveryWindow) || 7200,
          reviewWindow: Number(reviewWindow) || 3600,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as Partial<Created> & { message?: string; error?: string };
      if (!response.ok) {
        setError(body.message ?? body.error ?? `The engine answered ${response.status}.`);
      } else {
        setCreated(body as Created);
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
    <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
      <div className="flex flex-col gap-6">
        <section className="panel flex flex-col gap-4 p-5">
          <p className="label">The job</p>
          <label className="flex flex-col gap-1.5 text-[13px] text-fg-2">
            Title
            <input
              className="input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Translate the menu (EN → FR)"
              maxLength={160}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-[13px] text-fg-2">
            Deliverable specification
            <textarea
              className="input min-h-24"
              value={spec}
              onChange={(event) => setSpec(event.target.value)}
              placeholder="Describe what the seller must deliver."
              maxLength={2000}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5 text-[13px] text-fg-2">
              Amount (USDC)
              <input
                className="input font-mono"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputMode="decimal"
                placeholder="1.00"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] text-fg-2">
              Delivery window (s)
              <input
                className="input font-mono"
                value={deliveryWindow}
                onChange={(event) => setDeliveryWindow(event.target.value.replace(/[^0-9]/g, ''))}
                inputMode="numeric"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] text-fg-2">
              Review window (s)
              <input
                className="input font-mono"
                value={reviewWindow}
                onChange={(event) => setReviewWindow(event.target.value.replace(/[^0-9]/g, ''))}
                inputMode="numeric"
              />
            </label>
          </div>
        </section>

        <section className="panel flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="label">Acceptance criteria</p>
            <button
              type="button"
              className="btn"
              onClick={() => {
                const key = `c${nextKey.current}`;
                nextKey.current += 1;
                setRows((current) => [...current, { ...EMPTY_ROW, key }]);
              }}
            >
              Add criterion
            </button>
          </div>
          <p className="text-[12.5px] text-fg-3">
            A criterion with a check is decided exactly on the delivered bytes. A criterion with no check splits its weight
            at the midpoint, held inside the parties&apos; offers.
          </p>
          {rows.map((row, index) => (
            <div key={row.key} className="panel-sunk flex flex-col gap-3 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-fg-3">c{index + 1}</span>
                {rows.length > 1 ? (
                  <button
                    type="button"
                    className="link text-[12px] text-fg-3"
                    onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                  >
                    Remove
                  </button>
                ) : null}
              </div>
              <input
                className="input"
                aria-label={`Criterion ${index + 1} text`}
                value={row.text}
                onChange={(event) => updateRow(index, { text: event.target.value })}
                placeholder="What the criterion says"
              />
              <div className="grid gap-2 sm:grid-cols-[1fr_140px]">
                <label className="flex flex-col gap-1 text-[12px] text-fg-3">
                  Check
                  <select
                    className="input"
                    value={row.kind}
                    onChange={(event) => updateRow(index, { kind: event.target.value as CheckKind })}
                  >
                    <option value="none">No check (unchecked, midpoint)</option>
                    <option value="contains">Contains all strings</option>
                    <option value="jsonKeys">JSON has keys</option>
                    <option value="count">Word / line / item count</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[12px] text-fg-3">
                  Weight
                  <input
                    className="input font-mono"
                    value={row.weight}
                    onChange={(event) => updateRow(index, { weight: event.target.value })}
                    inputMode="decimal"
                  />
                </label>
              </div>
              {row.kind === 'contains' || row.kind === 'jsonKeys' ? (
                <label className="flex flex-col gap-1 text-[12px] text-fg-3">
                  {row.kind === 'contains' ? 'Strings (one per line)' : 'Keys (one per line)'}
                  <textarea
                    className="input min-h-16 font-mono text-[12.5px]"
                    value={row.values}
                    onChange={(event) => updateRow(index, { values: event.target.value })}
                    placeholder={row.kind === 'contains' ? 'Bonjour\nMerci' : 'title\nitems'}
                  />
                </label>
              ) : null}
              {row.kind === 'count' ? (
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="flex flex-col gap-1 text-[12px] text-fg-3">
                    Unit
                    <select
                      className="input"
                      value={row.unit}
                      onChange={(event) => updateRow(index, { unit: event.target.value as Row['unit'] })}
                    >
                      <option value="words">words</option>
                      <option value="lines">lines</option>
                      <option value="items">items</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-[12px] text-fg-3">
                    Min
                    <input
                      className="input font-mono"
                      value={row.min}
                      onChange={(event) => updateRow(index, { min: event.target.value.replace(/[^0-9]/g, '') })}
                      inputMode="numeric"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[12px] text-fg-3">
                    Max
                    <input
                      className="input font-mono"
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
            <p className="text-[12.5px] text-pip">
              {existingUnchecked} criterion without a check: its weight splits at the midpoint if this job is disputed.
            </p>
          ) : null}
        </section>
      </div>

      <div className="flex flex-col gap-6">
        <section className="panel flex flex-col gap-3 p-5">
          <p className="label">Parties and terms hash</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
            <dt className="label self-center">buyer</dt>
            <dd className="truncate font-mono text-fg-2" title={buyer}>
              {buyer}
            </dd>
            <dt className="label self-center">seller</dt>
            <dd className="truncate font-mono text-fg-2" title={seller}>
              {seller}
            </dd>
            <dt className="label self-center">platform fee</dt>
            <dd className="font-mono text-fg-2">{(platformFeeBps / 100).toFixed(2)}% · locked at creation</dd>
          </dl>
          <div>
            <p className="label">termsHash (sha256 of the canonical terms)</p>
            <p className="mt-1 break-all font-mono text-[12px] text-ref">{termsHash || '…'}</p>
          </div>
          <details className="panel-sunk p-3">
            <summary className="label cursor-pointer">Canonical terms JSON</summary>
            <pre className="code mt-2 max-h-56 overflow-auto text-[11.5px]">{canonicalize(terms)}</pre>
          </details>
        </section>

        <section className="panel flex flex-col gap-3 p-5">
          <p className="label">Open and fund it</p>
          <p className="text-[13px] leading-relaxed text-fg-2">
            The engine creates the job and funds it from the buyer account in two Stellar Testnet transactions. The engine
            holds its testnet keys locally in <code className="font-mono text-[12px]">engine/.env</code>; this page never
            sees them.
          </p>
          <button type="button" className="btn btn-primary" disabled={!ready || busy} onClick={() => void submit()}>
            {busy ? 'Sending…' : 'Create and fund job'}
          </button>
          {!ready ? (
            <p className="text-[12px] text-fg-3">Fill in a title, a specification, a positive amount and every criterion text.</p>
          ) : null}
          {error ? (
            <div className="panel border-l-2 border-l-fail px-3 py-2 text-[13px] text-fg-2">
              <p className="text-fail">{error}</p>
            </div>
          ) : null}
          {created ? (
            <div className="panel-sunk flex flex-col gap-2 p-3 text-[13px]">
              <p className="text-ref">
                Job #{created.jobId} created · {created.state}
              </p>
              <p className="break-all font-mono text-[11.5px] text-fg-3">termsHash {created.termsHash}</p>
              <a className="link text-[12.5px]" href={txUrl(created.transactions.create)} target="_blank" rel="noreferrer">
                create tx on the explorer ↗
              </a>
              <a className="link text-[12.5px]" href={txUrl(created.transactions.fund)} target="_blank" rel="noreferrer">
                fund tx on the explorer ↗
              </a>
              <Link href="/explorer" className="btn mt-1 w-fit">
                Open the explorer
              </Link>
              <p className="text-[12px] text-fg-3">
                The dashboard reads the engine snapshot. Re-run <code className="font-mono">npm run demo</code> or the
                engine CLI to refresh the snapshot with the new job, then deliver against it with the engine API.
              </p>
            </div>
          ) : null}
          <p className="text-[12px] text-fg-3">
            Engine endpoint: <code className="font-mono">{engineUrl}/api/jobs</code>
          </p>
        </section>
      </div>
    </div>
  );
}
