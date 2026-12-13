// Seitenbausteine des Auto-Layouts (frei berechnete Layouts `auto-*`): Tageskopf mit
// Fortschrittslinie, Titelseite, „Reise in Zahlen“, Schlussseite mit Routensignatur.
// Alles deckend, Maße in mm (PLAN.md 3.2, 7).

import type { CSSProperties, ReactNode } from 'react';
import {
  bookChapters,
  countryNameDe,
  displayEntryTitle,
  entryDay,
  entryDays,
  entryDistanceKm,
  entrySpan,
  formatNumber,
  imageCount,
  tripCountriesDe,
  tripDateRange,
  tripDayCount,
  tripNumbers,
  TRANSPORT_LABELS,
  type Book,
  type DayStat,
  type TemperaturePoint,
  type TransportMode,
  type FormatPreset,
  type RectMm,
  type TripDetail,
  type TripEntry,
} from '@tvb/core';
import { Flag } from './flags.tsx';
import { THEME_TOKENS } from './tokens.ts';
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

const WEEKDAY_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const;
const MONTH_LONG = new Intl.DateTimeFormat('de-DE', { month: 'long', timeZone: 'UTC' });

/**
 * Tagesspanne mehrtägiger Einträge kompakt: „Mo 2. – Di 3. Juni 2025“, über den Monatswechsel
 * „Mo 30. Juni – Di 1. Juli 2025“, über den Jahreswechsel mit beiden Jahren.
 */
export function formatDayRange(start: string, end: string): string {
  const a = toDate(start);
  const b = toDate(end);
  if (!a) return '';
  const wd = (d: Date) => WEEKDAY_SHORT[d.getUTCDay()]!;
  const full = (d: Date) => `${wd(d)} ${d.getUTCDate()}. ${MONTH_LONG.format(d)} ${d.getUTCFullYear()}`;
  if (!b || b.getTime() === a.getTime()) return full(a);
  if (a.getUTCFullYear() !== b.getUTCFullYear()) return `${full(a)} – ${full(b)}`;
  if (a.getUTCMonth() !== b.getUTCMonth()) {
    return `${wd(a)} ${a.getUTCDate()}. ${MONTH_LONG.format(a)} – ${full(b)}`;
  }
  return `${wd(a)} ${a.getUTCDate()}. – ${full(b)}`;
}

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
  const days = entryDays(trip);
  for (const e of trip.entries) {
    const d = days.get(e.id);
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
      ? formatDayRange(span!.start, span!.end)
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
// Reise in Zahlen (Mockup 05-statistik, auf eine Seite verdichtet): große Kilometerzahl,
// Kennzahlen, Kilometer pro Tag mit Pausentagen, Temperaturkurve, Verkehrsmittel (nur mit
// Daten) und Tage je Land. Diagramme als SVG in mm, alle Flächen deckend.

const COUNTRY_TONES = ['#14262d', '#22414b', '#4d7480', '#a9c0c6', '#cfdcdf'];
const TRANSPORT_COLOR = (mode: TransportMode) => THEME_TOKENS.color[`transport-${mode}`] ?? '#8c8479';
const tone = (i: number, n: number) => COUNTRY_TONES[n <= 2 ? i * 2 : i % COUNTRY_TONES.length]!;
const darkTone = (hex: string) => COUNTRY_TONES.indexOf(hex) < 3;

function KmChart({ days, width, height, accent }: { days: DayStat[]; width: number; height: number; accent: string }) {
  const max = Math.max(1, ...days.map((d) => d.km));
  const base = height - 5;
  const top = 4;
  const gap = days.length > 20 ? 0.6 : 1.6;
  const col = width / days.length;
  const bw = col - gap;
  const step = max > 400 ? 200 : max > 150 ? 100 : max > 60 ? 50 : 20;
  const grid = Array.from({ length: Math.floor(max / step) }, (_, i) => (i + 1) * step);
  const y = (km: number) => base - (km / max) * (base - top);
  const labelEvery = days.length > 16 ? Math.ceil(days.length / 16) : 1;
  return (
    <svg className="tvb-chart" viewBox={`0 0 ${width} ${height}`} style={{ width: mm(width), height: mm(height) }}>
      {grid.map((g) => (
        <g key={g}>
          <line x1={0} x2={width} y1={y(g)} y2={y(g)} stroke="#dcd6cd" strokeWidth={0.2} />
          <text x={0} y={y(g) - 0.8} fontSize={2.3} fill="#76706a">
            {formatNumber(g)}
          </text>
        </g>
      ))}
      {days.map((d, i) => {
        const x = i * col + gap / 2;
        const cx = x + bw / 2;
        const label = (i + 1) % labelEvery === 0 || i === 0;
        return (
          <g key={d.day}>
            {d.km >= 1 ? (
              <>
                <rect x={x} y={y(d.km)} width={bw} height={base - y(d.km)} fill={accent} />
                {days.length <= 20 && (
                  <text x={cx} y={y(d.km) - 1} fontSize={2.5} fontWeight={700} textAnchor="middle" fill="#1d1c1a">
                    {formatNumber(d.km)}
                  </text>
                )}
              </>
            ) : (
              <>
                <line x1={x} x2={x + bw} y1={base} y2={base} stroke="#bdb5aa" strokeWidth={0.6} />
                {days.length <= 20 && bw >= 6 && (
                  <text x={cx} y={base - 1.4} fontSize={2.2} textAnchor="middle" fill="#76706a">
                    Pause
                  </text>
                )}
              </>
            )}
            {label && (
              <text x={cx} y={height - 0.8} fontSize={2.5} textAnchor="middle" fill="#76706a">
                {d.day}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function TemperatureChart({
  points,
  total,
  width,
  height,
  accent,
}: {
  points: TemperaturePoint[];
  total: number;
  width: number;
  height: number;
  accent: string;
}) {
  const cs = points.map((p) => p.c);
  const lo = Math.floor(Math.min(...cs) / 5) * 5;
  const hi = Math.max(lo + 5, Math.ceil(Math.max(...cs) / 5) * 5);
  const col = width / total;
  const x = (day: number) => (day - 0.5) * col;
  const y = (c: number) => 3.5 + (1 - (c - lo) / (hi - lo)) * (height - 7);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(2)} ${y(p.c).toFixed(2)}`).join(' ');
  const maxP = points.reduce((m, p) => (p.c > m.c ? p : m), points[0]!);
  const minP = points.reduce((m, p) => (p.c < m.c ? p : m), points[0]!);
  return (
    <svg className="tvb-chart" viewBox={`0 0 ${width} ${height}`} style={{ width: mm(width), height: mm(height) }}>
      {[lo, hi].map((g) => (
        <g key={g}>
          <line x1={0} x2={width} y1={y(g)} y2={y(g)} stroke="#dcd6cd" strokeWidth={0.2} />
          <text x={0} y={y(g) - 0.8} fontSize={2.3} fill="#76706a">
            {g}°
          </text>
        </g>
      ))}
      <path d={d} fill="none" stroke={accent} strokeWidth={0.7} strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p) => (
        <circle key={p.day} cx={x(p.day)} cy={y(p.c)} r={0.9} fill={accent} stroke="#f6f1ea" strokeWidth={0.4} />
      ))}
      {[maxP, ...(minP.day !== maxP.day ? [minP] : [])].map((p) => (
        <text
          key={`l${p.day}`}
          x={x(p.day)}
          y={p === maxP ? y(p.c) - 1.8 : y(p.c) + 3.8}
          fontSize={2.6}
          fontWeight={700}
          textAnchor="middle"
          fill="#1d1c1a"
        >
          {Math.round(p.c)}°
        </text>
      ))}
    </svg>
  );
}

function StackBar({
  parts,
  width,
  height,
}: {
  parts: { key: string; share: number; fill: string; top?: string; bottom?: string; dark?: boolean }[];
  width: number;
  height: number;
}) {
  const gap = 0.6;
  const usable = width - gap * (parts.length - 1);
  const widths = parts.map((p) => Math.max(0.6, p.share * usable));
  const starts = widths.map((_, i) => widths.slice(0, i).reduce((a, w) => a + w + gap, 0));
  return (
    <svg className="tvb-chart" viewBox={`0 0 ${width} ${height}`} style={{ width: mm(width), height: mm(height) }}>
      {parts.map((p, i) => {
        const w = widths[i]!;
        const at = starts[i]!;
        const ink = p.dark ? '#ffffff' : '#1d1c1a';
        const fits = w >= 16;
        return (
          <g key={p.key}>
            <rect x={at} y={0} width={w} height={height} fill={p.fill} />
            {fits && p.top && (
              <text x={at + 2.2} y={height / 2 - 0.6} fontSize={2.9} fontWeight={700} fill={ink}>
                {p.top}
              </text>
            )}
            {fits && p.bottom && (
              <text x={at + 2.2} y={height / 2 + 3.2} fontSize={2.6} fill={ink}>
                {p.bottom}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function StatsPage({
  book,
  trip,
  format,
  side,
}: {
  book: Book;
  trip: TripDetail;
  format: FormatPreset;
  side: 'left' | 'right';
}) {
  const { bleedMm: b, safeMm: s, trimMm: t } = format;
  const left = b + (side === 'right' ? s.inner : s.outer);
  const width = t.w - s.inner - s.outer;
  const accent = book.theme.accent;
  const n = tripNumbers(trip);
  const days = tripDayCount(trip);
  const countries = tripCountriesDe(trip);
  const photos = imageCount(trip);
  const km = n.totalKm;
  const driving = n.days.filter((d) => d.km >= 1);
  const showBars = driving.length > 0 && n.days.length <= 60;
  const showTemp = n.temperature.length >= 2 && n.days.length <= 60;
  const showTransport = n.transport.length > 0;
  const showCountries = n.countries.length > 0;
  // Höhe des Tagesdiagramms nach dem verbleibenden Platz
  const free = t.h - s.top - s.bottom - 62 - (showTemp ? 27 : 0) - (showTransport ? 22 : 0) - (showCountries ? 19 : 0);
  const barH = Math.max(28, Math.min(62, free - 8));

  const figures: { value: string; label: string; icon: keyof typeof ICONS }[] = [
    { value: String(days), label: days === 1 ? 'Tag' : 'Tage', icon: 'calendar' },
    { value: String(countries.length), label: countries.length === 1 ? 'Land' : 'Länder', icon: 'flag' },
    { value: String(trip.entries.length), label: trip.entries.length === 1 ? 'Etappe' : 'Etappen', icon: 'pin' },
    { value: formatNumber(photos), label: 'Fotos', icon: 'camera' },
  ];
  const pauses = n.days.length - driving.length;
  const lead =
    km !== undefined && n.avgKmPerTravelDay !== undefined
      ? `Durchschnittlich ${formatNumber(n.avgKmPerTravelDay)} km an ${driving.length === 1 ? 'einem Fahrtag' : `${driving.length} Fahrtagen`}${
          pauses > 0 ? `, ${pauses === 1 ? 'ein Tag' : `${pauses} Tage`} ohne Strecke` : ''
        }${n.longestDay ? ` – am weitesten am ${n.longestDay.day}. Tag mit ${formatNumber(n.longestDay.km)} km` : ''}.`
      : '';
  const totalDays = n.countries.reduce((x, c) => x + c.days, 0);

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
      {lead && <p className="tvb-stats-lead">{lead}</p>}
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
        <div className="tvb-chart-block">
          <p className="tvb-chart-title">Kilometer pro Tag</p>
          <KmChart days={n.days} width={width} height={barH} accent={accent} />
        </div>
      )}
      {showTemp && (
        <div className="tvb-chart-block">
          <p className="tvb-chart-title">Temperatur am Tag</p>
          <TemperatureChart points={n.temperature} total={n.days.length} width={width} height={19} accent={accent} />
        </div>
      )}
      {showTransport && (
        <div className="tvb-chart-block">
          <p className="tvb-chart-title">Unterwegs mit</p>
          <StackBar
            width={width}
            height={6}
            parts={n.transport.map((x) => ({ key: x.mode, share: x.share, fill: TRANSPORT_COLOR(x.mode) }))}
          />
          <div className="tvb-modes">
            {n.transport.map((x) => (
              <span key={x.mode}>
                <i style={{ background: TRANSPORT_COLOR(x.mode) }} />
                <b>{TRANSPORT_LABELS[x.mode]}</b> {formatNumber(x.km)} km
              </span>
            ))}
          </div>
        </div>
      )}
      {showCountries && (
        <div className="tvb-chart-block">
          <p className="tvb-chart-title">Tage je Land</p>
          <StackBar
            width={width}
            height={11}
            parts={n.countries.map((c, i) => {
              const fill = tone(i, n.countries.length);
              return {
                key: c.country,
                share: c.days / Math.max(1, totalDays),
                fill,
                dark: darkTone(fill),
                top: `${c.days} ${c.days === 1 ? 'Tag' : 'Tage'}`,
                bottom: countryNameDe(c.country),
              };
            })}
          />
          <div className="tvb-countries">
            {n.countries.map((c) => (
              <span key={c.country}>
                <Flag country={c.country} heightMm={3.2} />
                {countryNameDe(c.country)}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Kapitelseite (Mockup 06-kapitel, auf eine Seite verdichtet): Bild randabfallend oben, darunter
// dunkle Fläche mit Kapitelnummer, Titel, Flagge und Zeitraum, Kennzahlen und Kapitelkarte.

const DAY_MS = 86_400_000;

export function ChapterPage({
  book,
  trip,
  format,
  side,
  chapterKey,
  imageBottom,
  mapUrl,
}: {
  book: Book;
  trip: TripDetail;
  format: FormatPreset;
  side: 'left' | 'right';
  chapterKey: string | undefined;
  /** Unterkante des Kapitelbildes (mm); ohne Bild beginnt die Fläche oben. */
  imageBottom: number | undefined;
  mapUrl: string | undefined;
}) {
  const chapters = bookChapters(book, trip);
  const chapter = chapters.find((c) => c.key === chapterKey);
  if (!chapter) return null;
  const { bleedMm: b, safeMm: s, trimMm: t } = format;
  const left = b + (side === 'right' ? s.inner : s.outer);
  const width = t.w - s.inner - s.outer;
  const accent = book.theme.accent;
  const entries = trip.entries.filter((e) => chapter.entryIds.includes(e.id));
  const startMs = chapter.start ? Date.parse(`${chapter.start}T00:00:00Z`) : NaN;
  const endMs = chapter.end ? Date.parse(`${chapter.end}T00:00:00Z`) : NaN;
  const days = Number.isFinite(startMs)
    ? Math.round(((Number.isFinite(endMs) ? endMs : startMs) - startMs) / DAY_MS) + 1
    : 0;
  const km = entries.reduce((n, e) => n + (entryDistanceKm(trip, e) ?? 0), 0);
  const photos = entries.reduce((n, e) => n + e.media.length, 0);
  const figures = [
    days > 0 ? { v: String(days), l: days === 1 ? 'Tag' : 'Tage' } : null,
    { v: String(entries.length), l: entries.length === 1 ? 'Eintrag' : 'Einträge' },
    km >= 1 ? { v: formatNumber(km), l: 'km unterwegs' } : null,
    { v: formatNumber(photos), l: 'Fotos' },
  ].filter((f): f is { v: string; l: string } => !!f);

  const top = (imageBottom ?? b + s.top) + (imageBottom !== undefined ? 8 : 20);
  const bottom = b + t.h - s.bottom;
  const mapW = mapUrl ? Math.min(66, width * 0.4) : 0;
  const mapH = mapUrl ? Math.min(bottom - top, mapW * (74 / 78)) : 0;
  const textW = width - (mapUrl ? mapW + 7 : 0);
  const titleSize = chapter.title.length > 18 ? 's' : 'm';
  return (
    <>
      <div className="tvb-chapter" style={{ left: mm(left), top: mm(top), width: mm(textW), height: mm(bottom - top) }}>
        <p className="tvb-kicker">
          Kapitel {chapter.number} von {chapters.length}
        </p>
        <div className="tvb-chapter-head">
          <span className="n" style={{ color: accent }}>
            {chapter.number}
          </span>
          <div>
            <h2 className={`tvb-chapter-title ${titleSize}`}>{chapter.title}</h2>
            <p className="tvb-chapter-meta">
              {chapter.country && <Flag country={chapter.country} heightMm={3.4} />}
              <span>{formatDateRange(chapter.start, chapter.end)}</span>
            </p>
          </div>
        </div>
        <div className="tvb-chapter-figures">
          {figures.map((f) => (
            <div key={f.l}>
              <span className="v">{f.v}</span>
              <span className="l">{f.l}</span>
            </div>
          ))}
        </div>
      </div>
      {mapUrl && (
        <img
          className="tvb-chapter-map"
          src={mapUrl}
          alt=""
          style={{ left: mm(left + width - mapW), top: mm(top), width: mm(mapW), height: mm(mapH) }}
        />
      )}
    </>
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

/** Quellenangabe für Karten (Übersicht, Kapitelkarten, Ortsmarken), sonst leer. */
export function mapCredit(book: Book): string {
  const maps = book.pages.some(
    (p) =>
      p.kind === 'map' ||
      p.slots.map?.type === 'map' ||
      Object.values(p.slots).some((s) => s.type === 'entryHeader' && !!s.locator),
  );
  if (!maps) return '';
  return book.options.mapStyle === 'relief'
    ? 'Kartengrundlage und Relief: Natural Earth (gemeinfrei). '
    : 'Kartengrundlage: Natural Earth (gemeinfrei). ';
}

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
        {formatDateRange(range.start, range.end)}
      </p>
      <h2 className="tvb-closing-title">{book.title}</h2>
      {countries.length > 0 && <p className="tvb-closing-line muted">{countries.join(' – ')}</p>}
      {book.travelers.length > 0 && (
        <p className="tvb-closing-line">{book.travelers.map((tr) => tr.name).join(' & ')}</p>
      )}
    </>
  );
  const imprint = (
    <div className="tvb-imprint" style={{ left: mm(left), width: mm(width - zone.w), top: mm(b + t.h - s.bottom - 9) }}>
      Gesetzt aus der Figtree. {mapCredit(book)}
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
        Unterwegs waren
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
