/// One stroke icon set for the whole app, drawn on a 24 grid.
const PATHS = {
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.2 16.2 20.5 20.5',
  plus: 'M12 5v14M5 12h14',
  terminal: 'M4 5h16v14H4zM8 10l2.5 2L8 14M13 14.5h3.5',
  scale: 'M12 4v16M7.5 20h9M5 7.5l7-2 7 2M5 7.5 2.5 13.5a2.8 2.8 0 0 0 5 0zM19 7.5l-2.5 6a2.8 2.8 0 0 0 5 0z',
  file: 'M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12.5h6M9 16h6',
  play: 'M8 5.5v13l10.5-6.5z',
  sliders: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 5.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM9 13.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z',
  calculator: 'M6 3.5h12v17H6zM9 7h6v3H9zM9.2 13.5h.01M12 13.5h.01M14.8 13.5h.01M9.2 17h.01M12 17h.01M14.8 17h.01',
  agent: 'M6 9h12v9.5H6zM12 9V5.5M12 5.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM9.5 13v1.5M14.5 13v1.5M3.5 12.5v3M20.5 12.5v3',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  chevron: 'M7 9.5l5 5 5-5',
  shield: 'M12 3.5l7.5 3v5.2c0 4.3-3 7.4-7.5 8.8-4.5-1.4-7.5-4.5-7.5-8.8V6.500z',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.3l3 1.7',
  coins: 'M9 5.500a5 2.400 0 1 0 .01 0zM4 8v4c0 1.300 2.200 2.400 5 2.400M4 12v4c0 1.300 2.200 2.400 5 2.400M15 10.500a5 2.400 0 1 0 .01 0zM10 13v4.200c0 1.300 2.200 2.400 5 2.400s5-1.100 5-2.400V13',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3M12 14.500v2',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  menu: 'M4 7.500h16M4 12h16M4 16.500h16',
  hash: 'M9.500 4 7.500 20M16.500 4l-2 16M4.500 9h16M3.500 15h16',
  braces: 'M9 4.500c-2.500 0-3 1-3 3v2c0 1.500-.8 2.500-2.500 2.500C5.200 12 6 13 6 14.500v2c0 2 .5 3 3 3M15 4.500c2.500 0 3 1 3 3v2c0 1.500.8 2.500 2.500 2.500-1.700 0-2.500 1-2.500 2.500v2c0 2-.5 3-3 3',
  key: 'M8 11.500a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM10.900 12.700 19.500 4M15.500 8l3 3',
  list: 'M9 6.500h11M9 12h11M9 17.500h11M4.500 6.500h.01M4.500 12h.01M4.500 17.500h.01',
  globe: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM4 12h16M12 4c2.300 2.200 3.400 4.900 3.400 8s-1.100 5.800-3.400 8c-2.300-2.200-3.400-4.900-3.400-8S9.700 6.200 12 4z',
  regex: 'M15 4v8M11.500 6l7 4M18.500 6l-7 4M5 17h3.500v3H5z',
  quote: 'M5 7h5v5.500c0 2.500-1.500 4-4 4.500M14 7h5v5.500c0 2.500-1.500 4-4 4.500',
  truck: 'M3.500 6.500h10v10h-10zM13.500 10h4l3 3v3.500h-7M7 15a1.800 1.800 0 1 0 0 3.600A1.800 1.800 0 0 0 7 15zM17 15a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600z',
  activity: 'M3.500 12.500h4l2.500-7 4 13 2.500-6h4',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'h-[18px] w-[18px]' }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
