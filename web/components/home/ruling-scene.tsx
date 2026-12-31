'use client';

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

import { Icon, type IconName } from '../icons';

const TILES: { label: string; icon: IconName; x: number; y: number }[] = [
  { label: 'json', icon: 'braces', x: -430, y: -190 },
  { label: 'jsonKeys', icon: 'key', x: 330, y: -215 },
  { label: 'count', icon: 'list', x: -500, y: 60 },
  { label: 'language', icon: 'globe', x: 480, y: 20 },
  { label: 'regex', icon: 'regex', x: -250, y: 215 },
  { label: 'contains', icon: 'quote', x: 290, y: 205 },
  { label: 'terms hash', icon: 'hash', x: -120, y: -110 },
  { label: 'evidence', icon: 'file', x: 90, y: 60 },
];

export type SceneRow = { id: string; text: string; check: string | null; weight: number; earned: number; full: boolean };

/// The checks drift around an empty table, then collapse into one ruling as the
/// section scrolls past. Scroll position drives a single custom property; small
/// screens and reduced motion get the finished card straight away.
export function RulingScene({
  above,
  below,
  title,
  rows,
  band,
  offers,
  awardBps,
}: {
  above: ReactNode;
  below: ReactNode;
  title: string;
  rows: SceneRow[];
  band: { lowBps: number; highBps: number };
  offers: { lowBps: number; highBps: number };
  awardBps: number;
}) {
  const root = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const live = window.matchMedia('(min-width: 1024px) and (prefers-reduced-motion: no-preference)');
    let frame = 0;
    const read = () => {
      frame = 0;
      if (!live.matches) {
        element.style.removeProperty('--p');
        return;
      }
      const box = element.getBoundingClientRect();
      const travel = Math.max(1, box.height - window.innerHeight);
      element.style.setProperty('--p', Math.max(0, Math.min(1, -box.top / travel)).toFixed(4));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  return (
    <section ref={root} className="scene relative border-t border-line max-lg:py-16">
      <div className="wrap flex flex-col items-center justify-center gap-[clamp(20px,4.5vh,52px)] text-center lg:sticky lg:top-0 lg:h-screen lg:pt-[72px]">
        {above}
        <div className="relative w-full max-w-[470px]">
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-1/2 h-[540px] w-[820px] max-w-[96vw] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ background: 'radial-gradient(closest-side, var(--glow), transparent)' }}
          />
          <div aria-hidden className="hidden lg:block">
            {TILES.map((tile, index) => (
              <div
                key={tile.label}
                className="scene-tile"
                style={{ '--x': `${tile.x}px`, '--y': `${tile.y}px`, '--i': index } as CSSProperties}
              >
                <div className="flex flex-col items-center gap-2">
                  <span className="keytile keytile-ref !h-[52px] !w-[52px] !rounded-2xl">
                    <Icon name={tile.icon} className="h-6 w-6" />
                  </span>
                  <span className="font-mono text-[12px] text-fg-2">{tile.label}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="scene-card stage relative text-left">
            <div className="stage-in">
              <div className="flex items-center justify-between gap-3 border-b border-line bg-panel px-5 py-3.5">
                <p className="min-w-0 truncate text-[14.5px] font-medium">{title}</p>
                <Icon name="scale" className="h-[18px] w-[18px] text-ref" />
              </div>
              <ul className="flex flex-col divide-y divide-line px-5">
                {rows.map((row, index) => (
                  <li key={row.id} className="scene-row flex items-center gap-3 py-3" style={{ '--at': 0.4 + index * 0.11 } as CSSProperties}>
                    <span className={`node ${row.full ? 'node-ref' : ''}`}>
                      {row.full ? <Icon name="check" className="h-3 w-3" /> : <span className={`h-[2px] w-2.5 rounded ${row.check ? 'bg-pip' : 'bg-fg-3'}`} />}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[14px] leading-snug">{row.text}</span>
                      <span className="text-[12.5px] text-fg-3">{row.check ? `checked by ${row.check}` : 'no check, split at the midpoint'}</span>
                    </span>
                    <span className={`text-[14px] num ${row.full ? 'text-ref' : row.check ? 'text-pip' : 'text-fg-2'}`}>
                      {row.earned}
                      <span className="text-fg-3">/{row.weight}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="scene-end flex items-center justify-between gap-4 border-t border-line bg-panel px-5 py-4">
                <p className="text-[13px] leading-snug text-fg-3">
                  Band {band.lowBps / 100} to {band.highBps / 100}%
                  <br />
                  Offers {offers.lowBps / 100} to {offers.highBps / 100}%
                </p>
                <p className="text-right">
                  <span className="grad text-[34px] font-semibold leading-none tracking-[-0.04em] num">{awardBps / 100}%</span>
                  <span className="mt-1 block text-[13px] text-fg-2">to the seller</span>
                </p>
              </div>
            </div>
          </div>
        </div>
        {below}
      </div>
    </section>
  );
}
