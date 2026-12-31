import Link from 'next/link';
import { Fragment, type CSSProperties, type ReactNode } from 'react';

import { addressUrl, shortHash, txUrl } from '@/lib/format';

import { CopyButton } from './copy';
import { Icon, type IconName } from './icons';
import { Reveal } from './reveal';

export type Tone = 'plain' | 'ref' | 'pip' | 'bolt' | 'fail';

const TEXT: Record<Tone, string> = {
  plain: 'text-fg',
  ref: 'text-ref',
  pip: 'text-pip',
  bolt: 'text-bolt',
  fail: 'text-fail',
};

/// The party colour used for a role anywhere in the app.
export function roleTone(key: string | undefined): Tone {
  if (key === 'buyer') return 'pip';
  if (key === 'seller') return 'bolt';
  if (key === 'arbiter' || key === 'agent') return 'ref';
  return 'plain';
}

export function Wordmark({ size = 22 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2" aria-label="Bound">
      <span
        aria-hidden
        className="grid place-items-center bg-ref text-ink"
        style={{ width: size + 4, height: size + 4, fontFamily: 'var(--font-mark)', fontStyle: 'italic', fontWeight: 800, fontSize: size * 0.82 }}
      >
        B
      </span>
      <span style={{ fontFamily: 'var(--font-mark)', fontStyle: 'italic', fontWeight: 800, fontSize: size, letterSpacing: '-0.02em' }}>
        BOUND
      </span>
    </span>
  );
}

export function Eyebrow({ children, tone = 'plain' }: { children: ReactNode; tone?: Tone }) {
  return <p className={`label ${tone === 'plain' ? 'text-fg-3' : TEXT[tone]}`}>{children}</p>;
}

/// A headline whose words fade in one after another, with the closing phrase in
/// the accent gradient.
export function Headline({
  as = 'h2',
  text,
  accent,
  breakBefore = false,
  className = 'h2',
}: {
  as?: 'h1' | 'h2' | 'h3';
  text: string;
  accent?: string;
  breakBefore?: boolean;
  className?: string;
}) {
  const words = text.split(' ');
  return (
    <Reveal as={as} kind="words" className={className}>
      {words.map((word, index) => (
        <Fragment key={`${word}-${index}`}>
          <span className="w" style={{ '--i': index } as CSSProperties}>
            {word}
          </span>
          {index < words.length - 1 || accent ? ' ' : null}
        </Fragment>
      ))}
      {accent && breakBefore ? <br /> : null}
      {accent ? (
        <span className="w grad" style={{ '--i': words.length } as CSSProperties}>
          {accent}
        </span>
      ) : null}
    </Reveal>
  );
}

export function Section({ children, className = '', first = false, tight = false }: { children: ReactNode; className?: string; first?: boolean; tight?: boolean }) {
  return (
    <section className={`section ${first ? 'section-first' : ''} ${tight ? 'section-tight' : ''}`}>
      <div className={`wrap ${className}`}>{children}</div>
    </section>
  );
}

export function SectionHead({ title, accent, breakBefore, children, action }: { title: string; accent?: string; breakBefore?: boolean; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="tick flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
      <div className="flex max-w-4xl flex-col gap-4">
        <Headline text={title} accent={accent} breakBefore={breakBefore} />
        {children ? <div className="lede">{children}</div> : null}
      </div>
      {action}
    </div>
  );
}

/// The opening card of every inner page: contour texture, kicker, headline,
/// lede and actions, with an optional panel on the right.
export function PageHero({
  kicker,
  title,
  accent,
  children,
  actions,
  meta,
  aside,
}: {
  kicker: ReactNode;
  title: string;
  accent?: string;
  children?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
  aside?: ReactNode;
}) {
  const centred = !aside;
  return (
    <section className="section section-first !pb-0">
      <div className="wrap">
        <div
          className="waves overflow-hidden rounded-[26px] border border-line bg-ink-2 px-[clamp(20px,5vw,72px)] py-[clamp(40px,6vw,84px)]"
          style={
            {
              '--wave': 'linear-gradient(200deg, var(--texture) 30%, var(--texture-2) 100%)',
              backgroundImage: 'radial-gradient(60% 70% at 50% 115%, var(--glow), transparent 70%)',
            } as CSSProperties
          }
        >
          <div className={aside ? 'grid items-center gap-10 lg:grid-cols-[1.25fr_1fr]' : ''}>
            <div className={`flex min-w-0 flex-col gap-5 ${centred ? 'items-center text-center' : 'items-start'}`}>
              <p className="kicker">{kicker}</p>
              <Headline as="h1" text={title} accent={accent} className="h1 max-w-[19ch] [overflow-wrap:anywhere] lg:max-w-[22ch]" />
              {children ? <div className="lede">{children}</div> : null}
              {meta ? <div className={`flex flex-wrap items-center gap-2 ${centred ? 'justify-center' : ''}`}>{meta}</div> : null}
              {actions ? <div className={`mt-2 flex flex-wrap gap-3 ${centred ? 'justify-center' : ''}`}>{actions}</div> : null}
            </div>
            {aside ? <div className="min-w-0">{aside}</div> : null}
          </div>
        </div>
      </div>
    </section>
  );
}

export function KeyTile({ icon, tone = 'ref' }: { icon: IconName; tone?: Tone }) {
  return (
    <span className={`keytile ${tone === 'plain' ? 'text-fg-2' : TEXT[tone]}`}>
      <Icon name={icon} />
    </span>
  );
}

/// Panel heading: a keycap icon, a plain title and an optional right slot.
export function PanelHead({ icon, label, title, tone = 'ref', children }: { icon: IconName; label?: ReactNode; title: ReactNode; tone?: Tone; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <KeyTile icon={icon} tone={tone} />
        <div className="min-w-0">
          {label ? <p className="label mb-1">{label}</p> : null}
          <h2 className="h3">{title}</h2>
        </div>
      </div>
      {children}
    </div>
  );
}

export function Chip({ children, tone = 'plain', title }: { children: ReactNode; tone?: Tone; title?: string }) {
  const cls = tone === 'plain' ? 'chip' : `chip chip-${tone}`;
  return (
    <span className={cls} title={title}>
      {children}
    </span>
  );
}

export function ActorChip({ actor }: { actor: string }) {
  const tone = actor === 'buyer' ? 'pip' : actor === 'seller' ? 'bolt' : actor === 'arbiter' ? 'ref' : 'plain';
  return <Chip tone={tone}>{actor}</Chip>;
}

export function Hash({ value, kind = 'plain', head = 6, tail = 4 }: { value: string; kind?: 'tx' | 'address' | 'plain'; head?: number; tail?: number }) {
  const href = kind === 'tx' ? txUrl(value) : kind === 'address' ? addressUrl(value) : null;
  const text = shortHash(value, head, tail);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-mono text-[12.5px] text-fg-2" title={value}>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-4 hover:text-fg hover:decoration-ref">
          {text}
        </a>
      ) : (
        <span>{text}</span>
      )}
      <CopyButton value={value} label={`Copy ${value}`} />
    </span>
  );
}

export function Stat({ label, value, sub, href, tone = 'plain' }: { label: string; value: ReactNode; sub?: ReactNode; href?: string; tone?: Tone }) {
  const body = (
    <>
      <p className="text-[14px] text-fg-2">{label}</p>
      <p className={`mt-2 text-[clamp(26px,2.6vw,36px)] font-semibold leading-tight tracking-[-0.03em] num ${TEXT[tone]}`}>{value}</p>
      {sub ? <p className="mt-1.5 text-[13px] text-fg-3">{sub}</p> : null}
    </>
  );
  return href ? (
    <Link href={href} className="block p-6 transition-colors hover:bg-panel-2">
      {body}
    </Link>
  ) : (
    <div className="p-6">{body}</div>
  );
}

/// A ring that fills to `value` (0 to 1).
export function Ring({ value, tone = 'ref', size = 58, children }: { value: number; tone?: Tone; size?: number; children?: ReactNode }) {
  const radius = 24;
  const length = 2 * Math.PI * radius;
  const filled = Math.max(0, Math.min(1, value)) * length;
  return (
    <span className={`relative inline-grid shrink-0 place-items-center ${TEXT[tone]}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 60 60" className="absolute inset-0 -rotate-90" fill="none" aria-hidden>
        <circle cx="30" cy="30" r={radius} strokeWidth="7" stroke="var(--color-line-2)" />
        <circle cx="30" cy="30" r={radius} strokeWidth="7" stroke="currentColor" strokeLinecap="round" strokeDasharray={`${filled} ${length}`} />
      </svg>
      {children ? <span className="relative text-[12px] font-semibold text-fg num">{children}</span> : null}
    </span>
  );
}

export function ArrowUpRight({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <path d="M5 11L11 5M6 5h5v5" />
    </svg>
  );
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1">
      {children}
      <ArrowUpRight />
    </a>
  );
}

export function Notice({ tone = 'pip', children }: { tone?: 'pip' | 'fail' | 'ref'; children: ReactNode }) {
  return (
    <div className="panel flex items-start gap-3.5 px-5 py-4 text-[14.5px] leading-relaxed text-fg-2">
      <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${tone === 'fail' ? 'bg-fail' : tone === 'ref' ? 'bg-ref' : 'bg-pip'}`} aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function StateChip({ state }: { state: string }) {
  const tone = state === 'Settled' ? 'ref' : state === 'Disputed' ? 'fail' : state === 'Refunded' || state === 'Cancelled' ? 'plain' : 'bolt';
  return (
    <Chip tone={tone}>
      <span className="square" aria-hidden />
      {state.toLowerCase()}
    </Chip>
  );
}

/// Rows of label and value, split by hairlines.
export function Rows({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <dl className={`flex flex-col divide-y divide-line ${className}`}>{children}</dl>;
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(110px,150px)_minmax(0,1fr)] items-baseline gap-x-5 gap-y-1 py-2.5 max-sm:grid-cols-1">
      <dt className="text-[14px] text-fg-3">{label}</dt>
      <dd className="min-w-0 text-[14.5px] text-fg num">{children}</dd>
    </div>
  );
}

/// Something one party said, on a speech card in that party's colour.
export function Bubble({ tone, children, className = '' }: { tone: 'pip' | 'bolt'; children: ReactNode; className?: string }) {
  const cls = tone === 'pip' ? 'rounded-tl-md border-pip-dim' : 'rounded-tr-md border-bolt-dim';
  return <div className={`rounded-2xl border bg-ink-2 px-5 py-4 text-[15px] leading-relaxed text-fg-2 ${cls} ${className}`}>{children}</div>;
}

/// Shown by any page when the engine has not written a snapshot yet.
export function NoSnapshot({ children }: { children?: ReactNode }) {
  return (
    <div className="wrap py-20">
      <Notice tone="pip">
        No snapshot on record. Run <code className="font-mono text-fg">npm run demo</code> in engine/ to write one{children ?? '.'}
      </Notice>
    </div>
  );
}
