// Iconos de línea (24×24, trazo 1.7) de las páginas de hosting.
import type { IconKey } from '@/content/hosting';

const P: Record<IconKey, React.ReactNode> = {
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2" /></>,
  backup: <><path d="M4 12a8 8 0 1 0 2.4-5.7" /><path d="M4 4.5V8h3.5M12 8v4l2.5 1.5" /></>,
  move: <><rect x="3" y="5" width="7" height="14" rx="2" /><rect x="14" y="5" width="7" height="14" rx="2" /><path d="M8.5 12h7M13 9.5l2.5 2.5-2.5 2.5" /></>,
  server: <><rect x="4" y="4" width="16" height="7" rx="2" /><rect x="4" y="13" width="16" height="7" rx="2" /><path d="M8 7.5h.01M8 16.5h.01M12 7.5h4M12 16.5h4" /></>,
  speed: <><path d="M4.5 17a8 8 0 1 1 15 0" /><path d="m12 13 4-4M12 13h.01" /></>,
  support: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.2" /><path d="m6.3 6.3 3.4 3.4M14.3 14.3l3.4 3.4M17.7 6.3l-3.4 3.4M9.7 14.3l-3.4 3.4" /></>,
  infinity: <path d="M7.5 15.5c-2 0-3.5-1.6-3.5-3.5s1.5-3.5 3.5-3.5c3.5 0 5.5 7 9 7 2 0 3.5-1.6 3.5-3.5S18.5 8.5 16.5 8.5c-3.5 0-5.5 7-9 7Z" />,
  chip: <><rect x="6" y="6" width="12" height="12" rx="2" /><rect x="9.5" y="9.5" width="5" height="5" rx="1" /><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" /></>,
  gpu: <><rect x="3" y="6" width="18" height="11" rx="2" /><circle cx="9" cy="11.5" r="2.6" /><circle cx="15.5" cy="11.5" r="2.6" /><path d="M6 17v2.5M10 17v2.5M14 17v2.5" /></>,
  shield: <><path d="M12 3.5 5 6v5.5c0 4.2 3 7.6 7 9 4-1.4 7-4.8 7-9V6l-7-2.5Z" /><path d="m9 12 2 2 4-4" /></>,
  disk: <><ellipse cx="12" cy="6.5" rx="7" ry="2.8" /><path d="M5 6.5v11c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-11M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8" /></>,
  terminal: <><rect x="3" y="4.5" width="18" height="15" rx="2.5" /><path d="m7 10 3 2.5L7 15M12.5 15.5H17" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.2-3.4-8.5s1.1-6.1 3.4-8.5Z" /></>,
  cart: <><path d="M3.5 4.5h2.2l2.1 10.2a1.5 1.5 0 0 0 1.5 1.2h7.6a1.5 1.5 0 0 0 1.5-1.1l1.6-6.3H6.6" /><circle cx="9.5" cy="19.5" r="1.2" /><circle cx="17" cy="19.5" r="1.2" /></>,
  code: <><path d="m8.5 8-4 4 4 4M15.5 8l4 4-4 4M13.5 5.5l-3 13" /></>,
  api: <><path d="M8 7.5 3.5 12 8 16.5M16 7.5l4.5 4.5-4.5 4.5" /><circle cx="12" cy="12" r="1.6" /></>,
  database: <><ellipse cx="12" cy="6" rx="7" ry="2.6" /><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6" /><path d="M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6" /></>,
  gauge: <><path d="M3.5 15.5a8.5 8.5 0 1 1 17 0" /><path d="M12 15.5 15.5 10M7 15.5h.01M17 15.5h.01" /><path d="M3.5 19.5h17" /></>,
  wrench: <path d="M14.7 6.3a4 4 0 0 0-5.2 5.2l-5.3 5.3a1.6 1.6 0 1 0 2.3 2.3l5.3-5.3a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.3-.4-.4-2.3 2.6-2.6Z" />,
  spark: <><path d="M12 3.5 13.8 9l5.7 1.5-5.7 1.6L12 17.5l-1.8-5.4-5.7-1.6L10.2 9 12 3.5Z" /><path d="M18.5 16.5v4M16.5 18.5h4" /></>,
};

export function Icon({ name, size = 22 }: { name: IconKey; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name]}
    </svg>
  );
}

export const Arrow = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
