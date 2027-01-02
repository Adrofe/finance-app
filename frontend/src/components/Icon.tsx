import type { ReactNode } from 'react';

const PATHS = {
  alert: <><path d="M12 4 2.8 19.5h18.4L12 4Z" /><path d="M12 10v4.5M12 17v.2" /></>,
  'arrow-right': <path d="M5 12h14M13 6l6 6-6 6" />,
  bank: <><path d="M3.5 9.5 12 4l8.5 5.5h-17Z" /><path d="M6 10v7M10 10v7M14 10v7M18 10v7M3.5 20h17" /></>,
  briefcase: <><rect x="3" y="7.5" width="18" height="12" rx="1.5" /><path d="M9 7.5V5h6v2.5M3 12.5h18" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15" rx="1.5" /><path d="M3.5 9.5h17M8 3v4M16 3v4" /></>,
  chart: <path d="M4 4v16h16M8 15l3.5-4 3 2.5L20 7" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  'chevron-down': <path d="m6 9.5 6 6 6-6" />,
  'chevron-up': <path d="m6 14.5 6-6 6 6" />,
  clipboard: <><rect x="5" y="4.5" width="14" height="16" rx="1.5" /><path d="M9 3h6v3H9zM8.5 11h7M8.5 15h4.5" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  coins: <><ellipse cx="9" cy="7" rx="5.5" ry="2.8" /><path d="M3.5 7v5c0 1.5 2.5 2.8 5.5 2.8M14.5 7v2.5" /><ellipse cx="15" cy="13" rx="5.5" ry="2.8" /><path d="M9.5 13v4.5c0 1.5 2.5 2.8 5.5 2.8s5.5-1.3 5.5-2.8V13" /></>,
  edit: <path d="M4 20h4L19.5 8.5l-4-4L4 16v4ZM13 7l4 4" />,
  exchange: <path d="M4 8.5h15M15 4.5l4 4-4 4M20 15.5H5M9 11.5l-4 4 4 4" />,
  external: <path d="M9 5H5v14h14v-4M13 5h6v6M19 5l-9 9" />,
  filter: <path d="M4 6h16M7 12h10M10 18h4" />,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.4 3.6 5.2 3.6 8.5s-1.100 6.100-3.600 8.500c-2.500-2.400-3.600-5.200-3.600-8.500s1.100-6.100 3.600-8.500Z" /></>,
  history: <path d="M4 5v4.500h4.500M4.300 9.500A8.300 8.300 0 1 1 3.700 13M12 7.500V12l3.200 2" />,
  import: <path d="M12 4v11M7.500 10.500 12 15l4.500-4.500M4 17v3h16v-3" />,
  layers: <path d="m12 4 8.500 4.500L12 13 3.500 8.500 12 4ZM3.500 12.500 12 17l8.500-4.500M3.500 16.500 12 21l8.500-4.500" />,
  link: <path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1" />,
  logout: <path d="M10 4H5v16h5M9.500 12H20M16 8l4 4-4 4" />,
  note: <path d="M5 4h14v11l-5 5H5V4ZM14 20v-5h5M8.500 8.500h7M8.500 12h4" />,
  percent: <><path d="M18.500 5.500l-13 13" /><circle cx="7.500" cy="7.500" r="2.500" /><circle cx="16.500" cy="16.500" r="2.500" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  receipt: <path d="M6 3.500v17l2-1.300 2 1.300 2-1.300 2 1.300 2-1.300 2 1.300v-17l-2 1.300-2-1.300-2 1.300-2-1.300-2 1.300-2-1.300ZM9 10h6M9 14h6" />,
  refresh: <path d="M20 5v4.500h-4.500M4 19v-4.500h4.500M19.300 9.500A7.800 7.800 0 0 0 5.500 8M4.700 14.500A7.800 7.800 0 0 0 18.500 16" />,
  save: <path d="M4.500 4.500H16l3.500 3.500v11.500h-15v-15ZM8 4.500V9h7V4.500M8 19.500V14h8v5.500" />,
  search: <><circle cx="10.500" cy="10.500" r="6" /><path d="m15 15 5 5" /></>,
  'sector-technology': <><rect x="7" y="7" width="10" height="10" rx="1.5" /><path d="M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5" /></>,
  'sector-financial': <><rect x="3" y="6.5" width="18" height="11" rx="1.5" /><circle cx="12" cy="12" r="2.6" /><path d="M6 12v.1M18 12v.1" /></>,
  'sector-healthcare': <path d="M12 20s-8-4.7-8-10.5A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 8 1.9C20 15.3 12 20 12 20ZM6.5 12.5H9l1.5-2.5 2 4.5 1.5-2h3.5" />,
  'sector-cyclical': <path d="M5.5 8h13l-1 12.5h-11L5.5 8ZM9 10.5V7a3 3 0 0 1 6 0v3.5" />,
  'sector-defensive': <path d="M3.5 10h17l-1.8 9.5H5.3L3.5 10ZM8 10l3-5.5M16 10l-3-5.5M9 13.5V16M12 13.5V16M15 13.5V16" />,
  'sector-industrials': <path d="M3 20h18M4.5 20V10l5 3.5V10l5 3.5v-9H19V20" />,
  'sector-communication': <><circle cx="12" cy="9" r="1.8" /><path d="M12 11v9.5M9 20.5h6M7.8 13.2a6 6 0 0 1 0-8.4M16.2 4.8a6 6 0 0 1 0 8.4" /></>,
  'sector-energy': <path d="M12 3.5c1 3.5 6 6 6 11a6 6 0 0 1-12 0c0-2.5 1.5-4.5 3-5.5 0 2 .8 3 2 3.5-.5-3.5 0-6.5 1-9Z" />,
  'sector-materials': <path d="m12 3.5 8 4.5v8l-8 4.5L4 16V8l8-4.5ZM4 8l8 4.5L20 8M12 12.5v8" />,
  'sector-utilities': <path d="M9.5 15.5c0-1.9-3-2.9-3-6.500a5.5 5.5 0 0 1 11 0c0 3.600-3 4.600-3 6.500h-5ZM9.5 18h5M10.5 20.500h3" />,
  'sector-real-estate': <path d="M3.5 20.5h17M5.5 20.5v-11L12 4l6.5 5.500v11M10 20.5V15h4v5.500" />,
  store: <path d="M4 9.500 5.500 4h13L20 9.500M4 9.500c0 3 4 3 4 0 0 3 4 3 4 0 0 3 4 3 4 0 0 3 4 3 4 0M5.500 12v8h13v-8M10 20v-4.500h4V20" />,
  tag: <><path d="M4 4h8l8 8-8 8-8-8V4Z" /><path d="M8 8v.1" /></>,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5.500M14 11v5.500" />,
  wallet: <path d="M17 7V4.500H5.500a1.500 1.500 0 0 0 0 3H20v12H5.500A1.500 1.500 0 0 1 4 18V6M16 13.500h.2" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

type IconProps = {
  name: IconName;
  /** Rotates the icon while something is in progress. */
  spin?: boolean;
};

/** Decorative line icon that takes its size and colour from the surrounding text. */
export function Icon({ name, spin = false }: IconProps) {
  return (
    <svg
      className={spin ? 'icon icon--spin' : 'icon'}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
