// Reise ansehen (aus Phase 1): Einträge mit Text-Auszug und Miniaturen, Lese-Hinweise.

import { useEffect, useState } from 'react';
import { blocksToPlainText, type TripDetail } from '@tvb/core';
import { api, mediaUrl } from '../api.ts';
import { navigate, paths } from '../router.tsx';
import { Icon } from './icons.tsx';
import { AppBar } from './Shell.tsx';

const f = (iso: string) => iso.split('-').reverse().join('.');
const range = (a?: string, b?: string) => (!a ? '' : b && b !== a ? `${f(a)} – ${f(b)}` : f(a));
const join = (parts: (string | undefined | false)[]) => parts.filter(Boolean).join(' · ');

export function TripView({ tripId }: { tripId: string }) {
  const [trip, setTrip] = useState<{ id: string; v: TripDetail | 'error' } | null>(null);
  useEffect(() => {
    let stop = false;
    api
      .trip(tripId)
      .then((t) => !stop && setTrip({ id: tripId, v: t }))
      .catch(() => !stop && setTrip({ id: tripId, v: 'error' }));
    return () => {
      stop = true;
    };
  }, [tripId]);
  const t = trip?.id === tripId ? trip.v : null;
  return (
    <div className="app">
      <AppBar title={t && t !== 'error' ? t.title : 'Reise'} back={paths.home}>
        <button className="btn small primary" onClick={() => navigate(paths.newBook(tripId))}>
          <Icon name="plus" small /> Buch
        </button>
      </AppBar>
      <div className="scroll tripview">
        {!t && <p className="empty">Lade Reise …</p>}
        {t === 'error' && <p className="empty">Reise konnte nicht geladen werden.</p>}
        {t && t !== 'error' && (
          <>
            <p className="meta pad">
              {join([range(t.startDate, t.endDate), t.countries.join(', '), `${t.entries.length} Einträge`])}
            </p>
            {t.warnings.length > 0 && (
              <details className="card">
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
            {t.entries.map((entry) => (
              <article key={entry.id} className="card">
                <h2>{entry.title}</h2>
                <p className="meta">{join([range(entry.date, entry.endDate), entry.country, entry.weather])}</p>
                <p>{blocksToPlainText(entry.blocks).slice(0, 200)}</p>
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
                        loading="lazy"
                        decoding="async"
                      />
                    ))}
                  </div>
                )}
              </article>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
