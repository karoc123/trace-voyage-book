import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { APP_NAME, blocksToPlainText, type TripDetail, type TripSummary } from '@tvb/core';
import { apiUrl, getJson, mediaUrl, type Health } from './api.ts';
import './styles.css';

// Minimales History-Routing (Phase 1): `/` = Trip-Liste, `/trips/:tripId` = Einträge mit Miniaturen.
type Route = { name: 'trips' } | { name: 'trip'; tripId: string };

function parseRoute(pathname: string): Route {
  const m = /^\/trips\/([^/]+)\/?$/.exec(pathname);
  if (m?.[1]) {
    try {
      return { name: 'trip', tripId: decodeURIComponent(m[1]) };
    } catch {
      // kaputte Kodierung → Liste
    }
  }
  return { name: 'trips' };
}

function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return route;
}

function navigate(to: string) {
  window.history.pushState(null, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return (
    <a href={to} onClick={onClick} className={className}>
      {children}
    </a>
  );
}

type Loadable<T> = { state: 'loading' } | { state: 'error' } | { state: 'ok'; data: T };

function useJson<T>(url: string): Loadable<T> {
  const [value, setValue] = useState<{ url: string; result: Loadable<T> } | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    getJson<T>(url, ctrl.signal)
      .then((data) => setValue({ url, result: { state: 'ok', data } }))
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        console.error(err);
        setValue({ url, result: { state: 'error' } });
      });
    return () => ctrl.abort();
  }, [url]);
  return value?.url === url ? value.result : { state: 'loading' };
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

function dateRange(start?: string, end?: string): string {
  if (!start) return '';
  return end && end !== start ? `${formatDate(start)} – ${formatDate(end)}` : formatDate(start);
}

const join = (parts: (string | undefined | false)[]) => parts.filter(Boolean).join(' · ');

function HealthLine() {
  const health = useJson<Health>(apiUrl.health);
  return (
    <p className="status" data-testid="health">
      {health.state === 'loading' && 'Verbinde mit Server …'}
      {health.state === 'error' && 'Server nicht erreichbar.'}
      {health.state === 'ok' &&
        `Server: ${health.data.status} · Data-Repo ${health.data.dataDir.readable ? 'lesbar' : 'nicht gefunden'}`}
    </p>
  );
}

function TripList() {
  const trips = useJson<TripSummary[]>(apiUrl.trips);
  if (trips.state === 'loading') return <p className="status">Lade Reisen …</p>;
  if (trips.state === 'error') return <p className="status error">Reisen konnten nicht geladen werden.</p>;
  if (trips.data.length === 0) return <p className="status">Keine Reisen im Data-Repo gefunden.</p>;
  return (
    <ul className="trip-list">
      {trips.data.map((trip) => (
        <li key={trip.id}>
          <Link to={`/trips/${encodeURIComponent(trip.id)}`} className="trip-card">
            {trip.titleImage ? (
              <img src={mediaUrl(trip.id, null, trip.titleImage, 320)} alt="" loading="lazy" decoding="async" />
            ) : (
              <span className="placeholder" aria-hidden="true" />
            )}
            <span className="trip-text">
              <strong>{trip.title}</strong>
              <span className="meta">
                {join([
                  dateRange(trip.startDate, trip.endDate),
                  `${trip.entryCount} Einträge`,
                  `${trip.imageCount} Bilder`,
                  trip.draft && 'Entwurf',
                ])}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function TripView({ tripId }: { tripId: string }) {
  const trip = useJson<TripDetail>(apiUrl.trip(tripId));
  if (trip.state === 'loading') return <p className="status">Lade Reise …</p>;
  if (trip.state === 'error') return <p className="status error">Reise konnte nicht geladen werden.</p>;
  const t = trip.data;
  return (
    <>
      <h2>{t.title}</h2>
      <p className="meta">
        {join([dateRange(t.startDate, t.endDate), t.countries.join(', '), `${t.entries.length} Einträge`])}
      </p>
      {t.warnings.length > 0 && (
        <details className="warnings">
          <summary>{t.warnings.length} Hinweise beim Einlesen</summary>
          <ul>
            {t.warnings.map((w, i) => (
              <li key={i}>
                <code>{w.code}</code> {w.path}
              </li>
            ))}
          </ul>
        </details>
      )}
      <ol className="entries">
        {t.entries.map((entry) => (
          <li key={entry.id} className="entry">
            <h3>{entry.title}</h3>
            <p className="meta">{join([dateRange(entry.date, entry.endDate), entry.country, entry.weather])}</p>
            <p className="excerpt">{blocksToPlainText(entry.blocks).slice(0, 200)}</p>
            {entry.media.length > 0 && (
              <div className="thumbs">
                {entry.media.map((m) => (
                  <img
                    key={m.name}
                    src={mediaUrl(t.id, entry.id, m.name, 320)}
                    width={m.width}
                    height={m.height}
                    style={{ objectPosition: `${m.focal.x * 100}% ${m.focal.y * 100}%` }}
                    alt={m.description}
                    title={m.description || m.name}
                    loading="lazy"
                    decoding="async"
                  />
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

export function App() {
  const route = useRoute();
  return (
    <main className="app">
      <header className="app-header">
        <h1>
          <Link to="/">{APP_NAME}</Link>
        </h1>
        {route.name === 'trip' && <Link to="/">← Alle Reisen</Link>}
      </header>
      {route.name === 'trips' ? (
        <>
          <HealthLine />
          <TripList />
        </>
      ) : (
        <TripView tripId={route.tripId} />
      )}
    </main>
  );
}
