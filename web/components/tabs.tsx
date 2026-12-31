'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { Icon, type IconName } from './icons';

export type TabItem = { id: string; label: string; icon: IconName; panel: ReactNode };

/// Segmented pill tabs over a stack of server-rendered panels. With `auto` the
/// underline fills and moves on to the next tab; it pauses while the pointer or
/// focus is inside, and stops for good once someone picks a tab. The timing
/// lives in the CSS animation, so reduced-motion users never see it move.
export function SegTabs({
  items,
  label,
  auto = false,
  align = 'center',
  framed = false,
}: {
  items: TabItem[];
  label: string;
  auto?: boolean;
  align?: 'center' | 'start';
  framed?: boolean;
}) {
  const base = useId();
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(auto);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const pick = (index: number, focus = false) => {
    setPlaying(false);
    setActive(index);
    const button = buttons.current[index];
    if (focus) button?.focus({ preventScroll: true });
    // On a narrow screen the row scrolls sideways: bring the picked tab to the middle.
    const row = button?.parentElement;
    if (button && row) row.scrollTo({ left: button.offsetLeft - (row.clientWidth - button.clientWidth) / 2, behavior: 'smooth' });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const last = items.length - 1;
    const next =
      event.key === 'ArrowRight' ? (active === last ? 0 : active + 1)
      : event.key === 'ArrowLeft' ? (active === 0 ? last : active - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : null;
    if (next === null) return;
    event.preventDefault();
    pick(next, true);
  };

  return (
    <div className="seg-root min-w-0">
      <div className={`flex min-w-0 ${align === 'center' ? 'lg:justify-center' : ''}`}>
        <div role="tablist" aria-label={label} className="seg" onKeyDown={onKeyDown}>
          {items.map((item, index) => {
            const selected = index === active;
            return (
              <button
                key={item.id}
                ref={(node) => {
                  buttons.current[index] = node;
                }}
                type="button"
                role="tab"
                id={`${base}-tab-${item.id}`}
                aria-controls={`${base}-panel-${item.id}`}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                className="seg-tab"
                onClick={() => pick(index)}
              >
                <span className="seg-icon">
                  <Icon name={item.icon} />
                </span>
                {item.label}
                {selected ? (
                  <span
                    className="seg-bar"
                    data-auto={playing}
                    onAnimationEnd={() => setActive((current) => (current + 1) % items.length)}
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
      <div className={framed ? 'stage mt-6' : ''}>
        <div className={`seg-stack ${framed ? 'stage-in' : ''}`}>
          {items.map((item, index) => (
            <div
              key={item.id}
              role="tabpanel"
              id={`${base}-panel-${item.id}`}
              aria-labelledby={`${base}-tab-${item.id}`}
              data-active={index === active}
              className="min-w-0"
            >
              {item.panel}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
