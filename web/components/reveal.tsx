'use client';

import { createElement, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

type Tag = 'div' | 'section' | 'article' | 'li' | 'h1' | 'h2' | 'h3';

/// Brings content in as it is scrolled to. Only elements that start below the
/// fold are ever hidden, and only once this script runs, so nothing flashes on
/// load and the page is complete without JavaScript.
export function Reveal({
  as = 'div',
  kind = 'up',
  delay = 0,
  className,
  children,
}: {
  as?: Tag;
  kind?: 'up' | 'words';
  delay?: number;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (element.getBoundingClientRect().top < window.innerHeight * 0.95) return;
    element.dataset['reveal'] = 'wait';
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          element.dataset['reveal'] = 'in';
          observer.disconnect();
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      delete element.dataset['reveal'];
    };
  }, []);

  return createElement(
    as,
    { ref, className, 'data-kind': kind, style: delay ? ({ '--d': `${delay}ms` } as CSSProperties) : undefined },
    children,
  );
}
