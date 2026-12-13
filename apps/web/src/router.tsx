// Minimales History-Routing ohne Bibliothek. Seiten des Editors (PLAN.md 6):
//   /                              Start: Bücher und Reisen
//   /new?trip=<id>                 Buch anlegen
//   /books/:id                     Buchübersicht
//   /books/:id/pages/:pageId       Seiteneditor
//   /books/:id/export              Export
//   /books/:id/cover               Cover (Phase 6, Platzhalter)
//   /books/:id/backups             Sicherungen und „Neu generieren“
//   /books/:id/options             Buchoptionen (Karten, Kapitel, Zahlen, Reisende)
//   /trips/:id                     Reise ansehen (Phase 1)

import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'new'; tripId: string | null }
  | { name: 'trip'; tripId: string }
  | { name: 'book'; bookId: string }
  | { name: 'page'; bookId: string; pageId: string }
  | { name: 'export'; bookId: string }
  | { name: 'cover'; bookId: string }
  | { name: 'backups'; bookId: string }
  | { name: 'options'; bookId: string };

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

export function parseRoute(pathname: string, search = ''): Route {
  const parts = pathname.split('/').filter(Boolean).map(decode);
  if (parts.some((p) => p === null)) return { name: 'home' };
  const [a, b, c, d] = parts as string[];
  if (a === 'new' && parts.length === 1) return { name: 'new', tripId: new URLSearchParams(search).get('trip') };
  if (a === 'trips' && b && parts.length === 2) return { name: 'trip', tripId: b };
  if (a === 'books' && b) {
    if (parts.length === 2) return { name: 'book', bookId: b };
    if (c === 'pages' && d && parts.length === 4) return { name: 'page', bookId: b, pageId: d };
    if (parts.length === 3 && (c === 'export' || c === 'cover' || c === 'backups' || c === 'options'))
      return { name: c, bookId: b };
  }
  return { name: 'home' };
}

export const paths = {
  home: '/',
  newBook: (tripId?: string) => (tripId ? `/new?trip=${encodeURIComponent(tripId)}` : '/new'),
  trip: (id: string) => `/trips/${encodeURIComponent(id)}`,
  book: (id: string) => `/books/${encodeURIComponent(id)}`,
  page: (id: string, pageId: string) => `/books/${encodeURIComponent(id)}/pages/${encodeURIComponent(pageId)}`,
  exportView: (id: string) => `/books/${encodeURIComponent(id)}/export`,
  cover: (id: string) => `/books/${encodeURIComponent(id)}/cover`,
  backups: (id: string) => `/books/${encodeURIComponent(id)}/backups`,
  options: (id: string) => `/books/${encodeURIComponent(id)}/options`,
};

const current = () => parseRoute(window.location.pathname, window.location.search);

export function useRoute(): Route {
  const [route, setRoute] = useState(current);
  useEffect(() => {
    const onPop = () => setRoute(current());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return route;
}

/** Navigiert im Client; `replace` ersetzt den History-Eintrag (Blättern im Seiteneditor). */
export function navigate(to: string, opts: { replace?: boolean; state?: unknown } = {}) {
  if (opts.replace) window.history.replaceState(opts.state ?? null, '', to);
  else window.history.pushState(opts.state ?? null, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function Link({
  to,
  children,
  className,
  replace,
  ...rest
}: {
  to: string;
  children: ReactNode;
  className?: string;
  replace?: boolean;
  'aria-label'?: string;
  'data-testid'?: string;
}) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to, replace ? { replace } : {});
  };
  return (
    <a href={to} onClick={onClick} className={className} {...rest}>
      {children}
    </a>
  );
}
