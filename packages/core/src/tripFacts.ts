// Abgeleitete Angaben zu einem Trip für Tageskopf, Statistik und Titel (keine Speicherung im Buch).

import { countryNameDe } from './countries.ts';
import type { TripDetail, TripEntry } from './trip.ts';

const DAY_MS = 86_400_000;

function dayNumber(iso: string | undefined): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(t) ? null : Math.round(t / DAY_MS);
}

/** Erster und letzter Reisetag (aus Trip-Angaben, sonst aus den Einträgen). */
export function tripDateRange(trip: TripDetail): { start?: string; end?: string } {
  const dates = trip.entries.flatMap((e) => [e.date, e.endDate ?? e.date]).filter((d) => dayNumber(d) !== null);
  dates.sort();
  const start = trip.startDate ?? dates[0];
  const end = trip.endDate ?? dates.at(-1);
  return { ...(start ? { start } : {}), ...(end ? { end } : {}) };
}

/** Anzahl Reisetage (inklusive), 0 wenn unbekannt. */
export function tripDayCount(trip: TripDetail): number {
  const { start, end } = tripDateRange(trip);
  const a = dayNumber(start);
  const b = dayNumber(end);
  return a === null || b === null || b < a ? 0 : b - a + 1;
}

export type EntryDay = { day: number; lastDay: number; totalDays: number };

/** Reisetag(e) eines Eintrags, 1-basiert; `null`, wenn kein Datum bekannt ist. */
export function entryDay(trip: TripDetail, entry: TripEntry): EntryDay | null {
  const start = dayNumber(tripDateRange(trip).start);
  const d = dayNumber(entry.date);
  if (start === null || d === null) return null;
  const end = dayNumber(entry.endDate) ?? d;
  return { day: d - start + 1, lastDay: end - start + 1, totalDays: tripDayCount(trip) };
}

/** Gefahrene Kilometer an den Tagen eines Eintrags (aus `meta.json`), sonst `undefined`. */
export function entryDistanceKm(trip: TripDetail, entry: TripEntry): number | undefined {
  const byDay = trip.stats.distanceByDayKm;
  const a = dayNumber(entry.date);
  if (!byDay || a === null) return undefined;
  const b = dayNumber(entry.endDate) ?? a;
  let sum = 0;
  let found = false;
  for (let d = a; d <= b; d++) {
    const v = byDay[new Date(d * DAY_MS).toISOString().slice(0, 10)];
    if (v !== undefined) {
      sum += v;
      found = true;
    }
  }
  return found ? sum : undefined;
}

/** Titel ohne vorangestelltes „3. Tag:“ (der Tageskopf zeigt den Tag ohnehin groß). */
export function displayEntryTitle(title: string): string {
  const stripped = title.replace(/^\s*\d+\s*\.\s*(Tag|Tage|Day)\s*[:–—-]\s*/i, '').trim();
  return stripped || title;
}

/** Länder in Reihenfolge des ersten Auftretens (Einträge), deutsche Namen. */
export function tripCountriesDe(trip: TripDetail): string[] {
  const seen: string[] = [];
  for (const e of trip.entries) if (e.country && !seen.includes(e.country)) seen.push(e.country);
  for (const c of trip.countries) if (!seen.includes(c)) seen.push(c);
  return seen.map(countryNameDe);
}

export function imageCount(trip: TripDetail): number {
  return trip.entries.reduce((n, e) => n + e.media.length, 0);
}

const NUMBER = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
export function formatNumber(n: number): string {
  return NUMBER.format(n);
}
