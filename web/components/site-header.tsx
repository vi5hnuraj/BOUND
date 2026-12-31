'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { Icon, type IconName } from './icons';
import { Wordmark } from './ui';

type Item = { href: string; label: string; note: string; icon: IconName };

const GROUPS: { label: string; items: Item[] }[] = [
  {
    label: 'Jobs',
    items: [
      { href: '/dashboard', label: 'Dashboard', note: 'Every job, account and balance', icon: 'grid' },
      { href: '/explorer', label: 'Explorer', note: 'Every step and its transaction hash', icon: 'search' },
      { href: '/dashboard/new', label: 'Open a job', note: 'Write the terms and pick the checks', icon: 'plus' },
    ],
  },
  {
    label: 'Disputes',
    items: [
      { href: '/cases', label: 'Cases', note: 'Evidence in, ruling out', icon: 'file' },
      { href: '/arbiters', label: 'Arbiters', note: 'Who rules, and what bounds them', icon: 'scale' },
    ],
  },
  {
    label: 'Try it',
    items: [
      { href: '/play', label: 'Sandbox', note: 'Try to break the guardrail', icon: 'sliders' },
      { href: '/quote', label: 'Quote', note: 'What a job pays, what a dispute pays', icon: 'calculator' },
    ],
  },
];

const LINKS = [
  { href: '/agents', label: 'Agents' },
  { href: '/console', label: 'Console' },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [floating, setFloating] = useState(false);
  const [deep, setDeep] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [sheet, setSheet] = useState(false);
  const header = useRef<HTMLElement | null>(null);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointer = useRef('mouse');

  // Float once the page moves, and re-tone while a forest section is underneath.
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      setFloating(window.scrollY > 16);
      const line = 44;
      setDeep(
        [...document.querySelectorAll('[data-deep-zone]')].some((zone) => {
          const box = zone.getBoundingClientRect();
          return box.top <= line && box.bottom >= line;
        }),
      );
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [pathname]);

  useEffect(() => {
    setOpen(null);
    setSheet(false);
  }, [pathname]);

  useEffect(() => {
    if (open === null && !sheet) return;
    const close = () => {
      setOpen(null);
      setSheet(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    const onDown = (event: PointerEvent) => {
      if (!header.current?.contains(event.target as Node)) close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open, sheet]);

  const hold = () => {
    if (closing.current) clearTimeout(closing.current);
  };
  const leave = () => {
    hold();
    closing.current = setTimeout(() => setOpen(null), 140);
  };

  const row = (item: Item) => (
    <Link
      key={item.href}
      href={item.href}
      aria-current={pathname === item.href ? 'page' : undefined}
      className="group flex items-center gap-3.5 rounded-2xl p-2.5 transition-colors hover:bg-panel-2"
    >
      <span className="keytile">
        <Icon name={item.icon} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-[15px] font-medium text-fg">{item.label}</span>
        <span className="text-[13px] text-fg-3">{item.note}</span>
      </span>
    </Link>
  );

  return (
    <header ref={header} className={`site-header ${deep && !sheet ? 'deep' : ''}`} data-floating={floating || sheet}>
      <div className="nav-pill">
        <div className="flex h-[62px] items-center gap-3 pl-5 pr-3.5 sm:pl-7">
          <Link href="/" aria-label="Bound home" className="mr-3 shrink-0 text-fg">
            <Wordmark size={21} />
          </Link>

          <nav aria-label="Main" className="hidden items-center gap-0.5 lg:flex">
            {GROUPS.map((group, index) => (
              <div
                key={group.label}
                className="relative"
                onPointerEnter={(event) => {
                  pointer.current = event.pointerType;
                  if (event.pointerType !== 'mouse') return;
                  hold();
                  setOpen(index);
                }}
                onPointerLeave={(event) => {
                  if (event.pointerType === 'mouse') leave();
                }}
              >
                <button
                  type="button"
                  className="nav-item"
                  aria-expanded={open === index}
                  aria-controls={`menu-${index}`}
                  onClick={(event) => {
                    // A mouse has already opened the menu by hovering; keys and touch toggle it.
                    if (event.detail > 0 && pointer.current === 'mouse') setOpen(index);
                    else setOpen((current) => (current === index ? null : index));
                  }}
                >
                  {group.label}
                  <Icon name="chevron" className={`h-4 w-4 text-fg-3 transition-transform ${open === index ? 'rotate-180' : ''}`} />
                </button>
                {open === index ? (
                  <div id={`menu-${index}`} className="absolute left-0 top-full pt-3">
                    <div className="nav-menu flex w-[340px] flex-col gap-0.5 p-2">{group.items.map(row)}</div>
                  </div>
                ) : null}
              </div>
            ))}
            {LINKS.map((item) => (
              <Link key={item.href} href={item.href} className="nav-item" aria-current={pathname === item.href ? 'page' : undefined}>
                {item.label}
              </Link>
            ))}
            <Link href="/demo" className="nav-item !text-ref" aria-current={pathname === '/demo' ? 'page' : undefined}>
              Demo
              <sup className="-ml-0.5 text-[10px] font-semibold">REC</sup>
            </Link>
          </nav>

          <div className="ml-auto flex items-center gap-2.5 pt-[3px]">
            <Link href="/play" className="btn btn-sm hidden sm:inline-flex">
              Sandbox
            </Link>
            <Link href="/dashboard/new" className="btn btn-primary btn-sm hidden sm:inline-flex">
              Open a job
            </Link>
            <button
              type="button"
              className="btn btn-sm !w-[42px] !px-0 lg:hidden"
              aria-label={sheet ? 'Close menu' : 'Open menu'}
              aria-expanded={sheet}
              aria-controls="site-sheet"
              onClick={() => setSheet((value) => !value)}
            >
              <Icon name={sheet ? 'x' : 'menu'} />
            </button>
          </div>
        </div>
      </div>

      {sheet ? (
        <div className="absolute inset-x-0 top-full px-3 pt-2 lg:hidden">
          <nav id="site-sheet" aria-label="Mobile" className="nav-menu flex max-h-[calc(100vh-110px)] flex-col gap-5 overflow-y-auto p-4">
            {GROUPS.map((group) => (
              <div key={group.label} className="flex flex-col gap-1">
                <p className="label px-2.5">{group.label}</p>
                {group.items.map(row)}
              </div>
            ))}
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              {[...LINKS, { href: '/demo', label: 'Demo' }].map((item) => (
                <Link key={item.href} href={item.href} className="btn btn-sm flex-1">
                  {item.label}
                </Link>
              ))}
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
