// Seitenbausteine des Auto-Layouts (frei berechnete Layouts `auto-*`): Tageskopf mit
// Fortschrittslinie, Titelseite, „Reise in Zahlen“, Schlussseite mit Routensignatur.
// Alles deckend, Maße in mm (PLAN.md 3.2, 7).

import type { CSSProperties, ReactNode } from 'react';
import {
  countryNameDe,
  displayEntryTitle,
  entryDay,
  entryDistanceKm,
  entrySpan,
  formatNumber,
  imageCount,
  tripCountriesDe,
  tripDateRange,
  tripDayCount,
  type Book,
  type FormatPreset,
  type RectMm,
  type TripDetail,
  type TripEntry,
} from '@tvb/core';
import { Flag } from './flags.tsx';
import { mm } from './units.ts';

const rectStyle = (r: RectMm): CSSProperties => ({ left: mm(r.x), top: mm(r.y), width: mm(r.w), height: mm(r.h) });

const LONG_DATE = new Intl.DateTimeFormat('de-DE', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const DAY_MONTH = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat('de-DE', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const toDate = (iso: string | undefined) =>
  iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : null;

/** „27. März – 3. April 2026“ */
export function formatDateRange(start?: string, end?: string): string {
  const a = toDate(start);
  const b = toDate(end);
  if (!a) return '';
  if (!b || b.getTime() === a.getTime()) return DAY_MONTH_YEAR.format(a);
  const sameYear = a.getUTCFullYear() === b.getUTCFullYear();
  return `${sameYear ? DAY_MONTH.format(a) : DAY_MONTH_YEAR.format(a)} – ${DAY_MONTH_YEAR.format(b)}`;
}

// ---------------------------------------------------------------------------------------------
// Symbole (Strich, keine Füllung)

const ICONS: Record<string, ReactNode> = {
  temp: (
    <>
      <path d="M10 3.5a2 2 0 0 1 4 0v9.2a4 4 0 1 1-4 0z" />
      <path d="M12 9v6" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="18" r="2.2" />
      <circle cx="18" cy="6" r="2.2" />
      <path d="M8 18h6.5a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7H16" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8h3l1.6-2.5h6.8L17 8h3v11H4z" />
      <circle cx="12" cy="13" r="3.4" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="1.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  flag: (
    <>
      <path d="M6 21V4" />
      <path d="M6 4.5h11l-2.5 4 2.5 4H6" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.3" />
    </>
  ),
};

export function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className="tvb-icon" viewBox="0 0 24 24" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

// ---------------------------------------------------------------------------------------------
// Tageskopf

type CountrySpan = { country: string; from: number; to: number };

/** Länderabschnitte über die Reisetage (1-basiert, inklusive). */
function countrySpans(trip: TripDetail, total: number): CountrySpan[] {
  const byDay: (string | undefined)[] = Array(total + 1).fill(undefined);
  for (const e of trip.entries) {
    const d = entryDay(trip, e);
    if (!d || !e.country) continue;
    for (let i = d.day; i <= Math.min(total, d.lastDay); i++) byDay[i] = e.country;
  }
  let last: string | undefined = trip.entries.find((e) => e.country)?.country;
  for (let i = 1; i <= total; i++) {
    byDay[i] = byDay[i] ?? last;
    last = byDay[i];
  }
  const spans: CountrySpan[] = [];
  for (let i = 1; i <= total; i++) {
    const c = byDay[i];
    if (!c) continue;
    const prev = spans.at(-1);
    if (prev && prev.country === c && prev.to === i - 1) prev.to = i;
    else spans.push({ country: c, from: i, to: i });
  }
  return spans;
}

function ProgressLine({ trip, day, total, accent }: { trip: TripDetail; day: number; total: number; accent: string }) {
  const pos = (d: number) => `${((d - 0.5) / total) * 100}%`;
  const edge = (d: number) => `${((d - 1) / total) * 100}%`;
  const spans = countrySpans(trip, total);
  return (
    <div className="tvb-progress" style={{ color: accent }}>
      <div className="tvb-progress-track" />
      <div className="tvb-progress-done" style={{ width: pos(day) }} />
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`tvb-progress-tick${i + 1 <= day ? ' done' : ''}`} style={{ left: pos(i + 1) }} />
      ))}
      {spans.map((s, i) => {
        const width = (s.to - s.from + 1) / total;
        const current = day >= s.from && day <= s.to;
        return (
          <span key={`c${i}`}>
            {i > 0 && <span className="tvb-progress-border" style={{ left: edge(s.from) }} />}
            {(width >= 0.14 || current) && (
              <span
                className={`tvb-progress-label${current ? ' current' : ''}`}
                style={{ left: edge(s.from), maxWidth: `${Math.max(width, 0.14) * 100}%` }}
              >
                {countryNameDe(s.country)}
              </span>
            )}
          </span>
        );
      })}
      <span className="tvb-progress-now" style={{ left: pos(day) }} />
    </div>
  );
}

export type DayHeaderProps = {
  book: Book;
  trip: TripDetail;
  entry: TripEntry;
  frame: RectMm;
  locatorUrl?: string | undefined;
  /** Text mit Emoji-Bildern. */
  renderText: (text: string) => ReactNode;
};

export function DayHeader({ book, trip, entry, frame, locatorUrl, renderText }: DayHeaderProps) {
  const day = entryDay(trip, entry);
  const title = book.entries[entry.id]?.titleOverride ?? displayEntryTitle(entry.title);
  const km = entryDistanceKm(trip, entry);
  const show = book.options.entryHeader;
  const span = entrySpan(trip, entry);
  const date = toDate(span?.start);
  const end = toDate(span?.end);
  const dateText = date
    ? end && end.getTime() !== date.getTime()
      ? `${DAY_MONTH.format(date)} – ${LONG_DATE.format(end)}`
      : LONG_DATE.format(date)
    : '';
  const titleSize = title.length > 44 ? 'xs' : title.length > 26 ? 's' : 'm';
  const images = entry.media.length;
  return (
    <div className="tvb-slot tvb-dayhead" style={rectStyle(frame)} data-slot="header">
      {day && day.totalDays > 1 && (
        <ProgressLine trip={trip} day={day.day} total={day.totalDays} accent={book.theme.accent} />
      )}
      <div className="tvb-dayhead-main">
        {day && (
          <div className="tvb-daybadge" style={{ color: book.theme.accent }}>
            <span className="n">{day.lastDay > day.day ? `${day.day}–${day.lastDay}` : day.day}</span>
            <span className="of">
              {day.lastDay > day.day ? 'Tage' : 'Tag'}
              <br />
              von {day.totalDays}
            </span>
          </div>
        )}
        <div className="tvb-dayhead-text">
          <p className="tvb-kicker" style={{ color: book.theme.accent }}>
            {show.date && dateText}
            {show.place && entry.country && (
              <>
                {show.date && dateText ? <span className="sep" /> : null}
                <Flag country={entry.country} heightMm={2.4} />
                <span className="ink">{countryNameDe(entry.country)}</span>
              </>
            )}
          </p>
          <h2 className={`tvb-daytitle ${titleSize}`}>{renderText(title)}</h2>
          <div className="tvb-metarow">
            {show.weather && (entry.weather || entry.temperatureC !== undefined) && (
              <span>
                {entry.weather ? <span className="wx">{renderText(entry.weather)}</span> : <Icon name="temp" />}
                {entry.temperatureC !== undefined && !entry.weather?.includes('°') && (
                  <b>{Math.round(entry.temperatureC)} °C</b>
                )}
              </span>
            )}
            {km !== undefined && km >= 1 && (
              <span>
                <Icon name="route" />
                <b>{formatNumber(km)} km</b> unterwegs
              </span>
            )}
            {images > 0 && (
              <span>
                <Icon name="camera" />
                <b>{images}</b> {images === 1 ? 'Foto' : 'Fotos'}
              </span>
            )}
          </div>
        </div>
        {locatorUrl && <img className="tvb-locator" src={locatorUrl} alt="" />}
      </div>
      <div className="tvb-dayhead-rule" />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Titelseite (Text unter dem randabfallenden Bild)

export function TitleBlock({
  book,
  trip,
  format,
  top,
}: {
  book: Book;
  trip: TripDetail;
  format: FormatPreset;
  top: number;
}) {
  const { bleedMm: b, safeMm: s, trimMm: t } = format;
  const range = tripDateRange(trip);
  const days = tripDayCount(trip);
  const countries = [...new Set(trip.entries.map((e) => e.country).filter((c): c is string => !!c))];
  const size = book.title.length > 30 ? 'm' : 'l';
  const style: CSSProperties = { left: mm(b + s.inner), width: mm(t.w - s.inner - s.outer), top: mm(top + 9) };
  return (
    <div className="tvb-titleblock" style={style}>
      <p className="tvb-kicker" style={{ color: book.theme.accent }}>
        {formatDateRange(range.start, range.end)}
        {days > 0 && (
          <>
            <span className="sep" />
            {days} Tage
          </>
        )}
      </p>
      <h1 className={`tvb-booktitle ${size}`}>{book.title}</h1>
      {book.subtitle && <p className="tvb-subtitle">{book.subtitle}</p>}
      <div className="tvb-titlemeta">
        {book.travelers.length > 0 && <span>{book.travelers.map((tr) => tr.name).join(' & ')}</span>}
        <span className="flags">
          {countries.map((c) => (
            <Flag key={c} country={c} heightMm={3.4} />
          ))}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Reise in Zahlen

export function StatsPage({
  book,
  trip,
  format,
  side,
  renderText,
}: {
  book: Book;
  trip: TripDetail;
  format: FormatPreset;
  side: 'left' | 'right';
  renderText: (text: string) => ReactNode;
}) {
  const { bleedMm: b, safeMm: s, trimMm: t } = format;
  const left = b + (side === 'right' ? s.inner : s.outer);
  const width = t.w - s.inner - s.outer;
  const accent = book.theme.accent;
  const days = tripDayCount(trip);
  const countries = tripCountriesDe(trip);
  const countryRaw = [
    ...new Set([...trip.entries.map((e) => e.country), ...trip.countries].filter((c): c is string => !!c)),
  ];
  const photos = imageCount(trip);
  const km = trip.stats.distanceKm;
  const range = tripDateRange(trip);

  // Balken je Reisetag
  const perDay: { day: number; km: number; entry?: TripEntry }[] = [];
  if (days > 0 && range.start) {
    const start = Date.parse(`${range.start}T00:00:00Z`);
    for (let d = 0; d < days; d++) {
      const iso = new Date(start + d * 86_400_000).toISOString().slice(0, 10);
      const entry = trip.entries.find((e) => e.date === iso);
      perDay.push({ day: d + 1, km: trip.stats.distanceByDayKm?.[iso] ?? 0, ...(entry ? { entry } : {}) });
    }
  }
  const maxKm = Math.max(1, ...perDay.map((p) => p.km));
  const showBars = perDay.some((p) => p.km > 0) && perDay.length <= 40;
  const barArea = { h: 62 };

  const figures: { value: string; label: string; icon: keyof typeof ICONS }[] = [
    { value: String(days), label: days === 1 ? 'Tag' : 'Tage', icon: 'calendar' },
    { value: String(countries.length), label: countries.length === 1 ? 'Land' : 'Länder', icon: 'flag' },
    { value: String(trip.entries.length), label: trip.entries.length === 1 ? 'Etappe' : 'Etappen', icon: 'pin' },
    { value: formatNumber(photos), label: 'Fotos', icon: 'camera' },
  ];

  return (
    <div className="tvb-stats" style={{ left: mm(left), top: mm(b + s.top + 2), width: mm(width) }}>
      <p className="tvb-kicker" style={{ color: accent }}>
        Die Reise in Zahlen
      </p>
      {km !== undefined ? (
        <div className="tvb-hero-figure">
          <span className="v">{formatNumber(km)}</span>
          <span className="u">Kilometer</span>
        </div>
      ) : (
        <div className="tvb-hero-figure">
          <span className="v">{days}</span>
          <span className="u">Tage unterwegs</span>
        </div>
      )}
      <div className="tvb-figures">
        {figures.map((f) => (
          <div key={f.label} className="tvb-figure">
            <Icon name={f.icon} />
            <span className="v">{f.value}</span>
            <span className="l">{f.label}</span>
          </div>
        ))}
      </div>
      {showBars && (
        <div className="tvb-bars">
          <p className="tvb-kicker muted">Kilometer pro Tag</p>
          <div className="tvb-bars-row" style={{ height: mm(barArea.h + 14) }}>
            {perDay.map((p) => (
              <div key={p.day} className="tvb-bar-col">
                <span className="km">{p.km >= 1 ? formatNumber(p.km) : ''}</span>
                <span
                  className="bar"
                  style={{ height: mm(Math.max(0.6, (p.km / maxKm) * barArea.h)), background: accent }}
                />
                <span className="d">{p.day}</span>
                <span className="wx">
                  {p.entry?.weather ? renderText(p.entry.weather) : null}
                  {p.entry?.temperatureC !== undefined && !p.entry.weather?.includes('°')
                    ? ` ${Math.round(p.entry.temperatureC)}°`
                    : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {countryRaw.length > 0 && (
        <div className="tvb-countries">
          {countryRaw.map((c) => (
            <span key={c}>
              <Flag country={c} heightMm={3.2} />
              {countryNameDe(c)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Routensignatur (aus `trip.route`, einfache Projektion)

type Pt = [number, number];

function routeLines(trip: TripDetail): Pt[][] {
  const lines: Pt[][] = [];
  for (const f of trip.route?.features ?? []) {
    const g = f.geometry as { type: string; coordinates?: unknown } | null;
    if (!g) continue;
    if (g.type === 'LineString') lines.push(g.coordinates as Pt[]);
    else if (g.type === 'MultiLineString') lines.push(...(g.coordinates as Pt[][]));
  }
  if (lines.length === 0) {
    const pts = trip.entries.flatMap((e) => (e.location ? [[e.location.lon, e.location.lat] as Pt] : []));
    if (pts.length > 1) lines.push(pts);
  }
  return lines;
}

export function RouteSignature({ trip, box, accent }: { trip: TripDetail; box: RectMm; accent: string }) {
  const lines = routeLines(trip);
  const all = lines.flat();
  if (all.length < 2) return null;
  const lat0 = (all.reduce((s, p) => s + p[1], 0) / all.length) * (Math.PI / 180);
  const proj = (p: Pt): Pt => [p[0] * Math.cos(lat0), -p[1]];
  const projected = all.map(proj);
  const xs = projected.map((p) => p[0]);
  const ys = projected.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min(box.w / Math.max(1e-6, x1 - x0), box.h / Math.max(1e-6, y1 - y0));
  const ox = (box.w - (x1 - x0) * scale) / 2;
  const oy = (box.h - (y1 - y0) * scale) / 2;
  const toXY = (p: Pt): Pt => {
    const [x, y] = proj(p);
    return [ox + (x - x0) * scale, oy + (y - y0) * scale];
  };
  const d = lines
    .map((line) => {
      const step = Math.max(1, Math.floor(line.length / 800));
      const pts = line.filter((_, i) => i % step === 0 || i === line.length - 1).map(toXY);
      return pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(' ');
    })
    .join(' ');
  const first = toXY(all[0]!);
  const last = toXY(all.at(-1)!);
  const stops = trip.entries.flatMap((e) => (e.location ? [toXY([e.location.lon, e.location.lat])] : []));
  return (
    <svg className="tvb-signature" style={rectStyle(box)} viewBox={`0 0 ${box.w} ${box.h}`} aria-hidden="true">
      <path d={d} fill="none" stroke="#1d1c1a" strokeWidth={0.55} strokeLinejoin="round" strokeLinecap="round" />
      {stops.map((p, i) => (
        <circle key={i} cx={p[0]} cy={p[1]} r={0.9} fill="#1d1c1a" />
      ))}
      <circle cx={first[0]} cy={first[1]} r={1.7} fill={accent} stroke="#ffffff" strokeWidth={0.6} />
      <circle cx={last[0]} cy={last[1]} r={1.7} fill="#ffffff" stroke={accent} strokeWidth={0.7} />
    </svg>
  );
}

// ---------------------------------------------------------------------------------------------
// Schlussseite

export function ClosingAuto({
  book,
  trip,
  format,
  side,
  mode,
  imageBottom,
}: {
  book: Book;
  trip: TripDetail;
  format: FormatPreset;
  side: 'left' | 'right';
  mode: 'print' | 'screen';
  /** Unterkante des randabfallenden Schlussbildes (mm), falls vorhanden. */
  imageBottom?: number | undefined;
}) {
  const { bleedMm: b, safeMm: s, trimMm: t, barcodeZoneInteriorMm: zone } = format;
  const left = b + (side === 'right' ? s.inner : s.outer);
  const width = t.w - s.inner - s.outer;
  const range = tripDateRange(trip);
  const days = tripDayCount(trip);
  const km = trip.stats.distanceKm;
  const countries = tripCountriesDe(trip);
  const zoneRect: RectMm = { x: b + t.w - zone.w, y: b + t.h - zone.h, w: zone.w, h: zone.h };
  const facts = [
    days > 0 ? `${days} Tage` : '',
    km !== undefined ? `${formatNumber(km)} km` : '',
    countries.length > 0 ? `${countries.length} ${countries.length === 1 ? 'Land' : 'Länder'}` : '',
    `${formatNumber(imageCount(trip))} Fotos`,
  ].filter(Boolean);
  const text = (
    <>
      <p className="tvb-kicker" style={{ color: book.theme.accent }}>
        Ende der Reise
      </p>
      <h2 className="tvb-closing-title">{book.title}</h2>
      <p className="tvb-closing-line">{formatDateRange(range.start, range.end)}</p>
      {countries.length > 0 && <p className="tvb-closing-line muted">{countries.join(' – ')}</p>}
      {book.travelers.length > 0 && (
        <p className="tvb-closing-line">{book.travelers.map((tr) => tr.name).join(' & ')}</p>
      )}
    </>
  );
  const imprint = (
    <div className="tvb-imprint" style={{ left: mm(left), width: mm(width - zone.w), top: mm(b + t.h - s.bottom - 9) }}>
      Gesetzt aus der Figtree.{' '}
      {book.pages.some((p) => p.kind === 'map') ? 'Kartengrundlage: Natural Earth (gemeinfrei). ' : ''}
      Erstellt mit TraceVoyage Book.
    </div>
  );
  const barcode = mode === 'screen' && (
    <div className="tvb-barcode-zone" style={rectStyle(zoneRect)} title="Barcode-Zone" />
  );
  if (imageBottom !== undefined) {
    // Bild oben, darunter Routensignatur links und Text mit Kennzahlen rechts
    const top = imageBottom + 10;
    const sigW = width * 0.4;
    const sig: RectMm = { x: left, y: top, w: sigW, h: Math.min(62, b + t.h - s.bottom - 16 - top) };
    return (
      <>
        <RouteSignature trip={trip} box={sig} accent={book.theme.accent} />
        <div
          className="tvb-closing-auto side"
          style={{ left: mm(left + sigW + 8), width: mm(width - sigW - 8), top: mm(top) }}
        >
          {text}
          {facts.length > 0 && (
            <div className="tvb-closing-facts">
              {facts.map((f) => {
                const [v, ...l] = f.split(' ');
                return (
                  <span key={f}>
                    <b>{v}</b> {l.join(' ')}
                  </span>
                );
              })}
            </div>
          )}
        </div>
        {imprint}
        {barcode}
      </>
    );
  }
  const sig: RectMm = { x: left + width * 0.2, y: b + s.top + 14, w: width * 0.6, h: 86 };
  return (
    <>
      <RouteSignature trip={trip} box={sig} accent={book.theme.accent} />
      <div className="tvb-closing-auto" style={{ left: mm(left), width: mm(width), top: mm(sig.y + sig.h + 10) }}>
        {text}
        {facts.length > 0 && <p className="tvb-closing-line">{facts.join(' · ')}</p>}
      </div>
      {imprint}
      {barcode}
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Reisende (nur mit Profilbildern)

export function TravelersPage({
  book,
  format,
  side,
  avatarUrl,
}: {
  book: Book;
  format: FormatPreset;
  side: 'left' | 'right';
  avatarUrl: (file: string) => string | undefined;
}) {
  const { bleedMm: b, safeMm: s, trimMm: t } = format;
  const left = b + (side === 'right' ? s.inner : s.outer);
  const width = t.w - s.inner - s.outer;
  const n = book.travelers.length;
  const size = n <= 2 ? 52 : n <= 4 ? 40 : 30;
  return (
    <div className="tvb-travelers" style={{ left: mm(left), width: mm(width), top: mm(b + t.h * 0.3) }}>
      <p className="tvb-kicker" style={{ color: book.theme.accent }}>
        Ein Reisebuch von
      </p>
      <div className="tvb-travelers-row">
        {book.travelers.map((tr) => {
          const url = tr.avatarAsset ? avatarUrl(tr.avatarAsset) : undefined;
          return (
            <figure key={tr.name} className="tvb-traveler">
              {url ? (
                <img className="tvb-avatar" src={url} alt="" style={{ width: mm(size), height: mm(size) }} />
              ) : (
                <span
                  className="tvb-avatar initials"
                  style={{
                    width: mm(size),
                    height: mm(size),
                    background: book.theme.accent,
                    fontSize: mm(size * 0.36),
                  }}
                >
                  {tr.name
                    .split(/\s+/)
                    .map((w) => w[0])
                    .join('')
                    .slice(0, 2)}
                </span>
              )}
              <figcaption>{tr.name}</figcaption>
            </figure>
          );
        })}
      </div>
    </div>
  );
}
