// Strich-Icons des Editors (nach den Mockups der Phase 2b), viewBox 24.

const PATHS = {
  back: <path d="M15 5l-7 7 7 7" />,
  next: <path d="M9 5l7 7-7 7" />,
  undo: (
    <>
      <path d="M9 7L4.5 11.5 9 16" />
      <path d="M5 11.5h9.5a5 5 0 0 1 0 10H12" />
    </>
  ),
  redo: (
    <>
      <path d="M15 7l4.5 4.5L15 16" />
      <path d="M19 11.5H9.5a5 5 0 0 0 0 10H12" />
    </>
  ),
  export: (
    <>
      <path d="M12 15V3.5" />
      <path d="M7.5 8L12 3.5 16.5 8" />
      <path d="M5 13v6.5h14V13" />
    </>
  ),
  warn: (
    <>
      <path d="M12 3.5l9 16H3z" />
      <path d="M12 10v4.5" />
      <path d="M12 17.3v.2" />
    </>
  ),
  download: (
    <>
      <path d="M12 3.5V15" />
      <path d="M7.5 10.5L12 15l4.5-4.5" />
      <path d="M5 13v6.5h14V13" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  pages: (
    <>
      <rect x="3.5" y="5" width="8" height="14" rx="1" />
      <rect x="12.5" y="5" width="8" height="14" rx="1" />
    </>
  ),
  single: <rect x="6.5" y="4" width="11" height="16" rx="1" />,
  cover: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="1" />
      <path d="M12 6v12" />
    </>
  ),
  layout: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="1.5" />
      <path d="M4 11h16M11 11v9" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="1.5" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M4 17l5-4.5 3.5 3 3-2.5L20 17" />
    </>
  ),
  text: <path d="M5 6h14M5 10h14M5 14h9M5 18h11" />,
  page: (
    <>
      <path d="M6 3.5h8.5L19 8v12.5H6z" />
      <path d="M14.5 3.5V8H19" />
    </>
  ),
  sync: (
    <>
      <path d="M19.5 9A8 8 0 0 0 5 7.5" />
      <path d="M4.5 15A8 8 0 0 0 19 16.5" />
      <path d="M5 3.5v4h4M19 20.5v-4h-4" />
    </>
  ),
  swap: (
    <>
      <path d="M7 4l-3 3 3 3" />
      <path d="M4 7h12" />
      <path d="M17 14l3 3-3 3" />
      <path d="M20 17H8" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  restore: (
    <>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
      <path d="M4.5 4v4h4" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V4.5h5V7" />
      <path d="M6.5 7l1 13h9l1-13" />
    </>
  ),
  crop: (
    <>
      <path d="M7 3v14h14" />
      <path d="M3 7h14v14" />
    </>
  ),
  jump: (
    <>
      <path d="M5 12h13" />
      <path d="M13 6.5l5.5 5.5-5.5 5.5" />
    </>
  ),
  star: <path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  pen: (
    <>
      <path d="M4.5 19.5l1-4.5L15.8 4.7a2.1 2.1 0 0 1 3 3L8.5 18z" />
      <path d="M13.8 6.7l3 3" />
    </>
  ),
  focus: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
    </>
  ),
  options: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  book: (
    <>
      <path d="M4 5.5A2 2 0 0 1 6 4h13v14H6a2 2 0 0 0-2 2z" />
      <path d="M4 20a2 2 0 0 1 2-2h13v2.5H6" />
    </>
  ),
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, small }: { name: IconName; small?: boolean }) {
  return (
    <span className={small ? 'ui-icon s' : 'ui-icon'} aria-hidden="true">
      <svg viewBox="0 0 24 24">{PATHS[name]}</svg>
    </span>
  );
}
