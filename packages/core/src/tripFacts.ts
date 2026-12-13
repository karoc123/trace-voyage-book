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

/**
 * Zeitraum eines Eintrags für die Anzeige: `endDate` aus den Daten, sonst bis zum Datum des nächsten
 * Eintrags, wenn der ein oder zwei Tage später liegt (Tagesberichte reichen bis zur nächsten
 * Übernachtung, wie im Fotobuch-Vorbild „Tag 1–2, 27.–28. März“). Der letzte Eintrag bleibt ein Tag.
 */
export function entrySpan(trip: TripDetail, entry: TripEntry): { start: string; end: string } | null {
  const a = dayNumber(entry.date);
  if (a === null) return null;
  if (entry.endDate && (dayNumber(entry.endDate) ?? a) >= a) return { start: entry.date, end: entry.endDate };
  const i = trip.entries.findIndex((e) => e.id === entry.id);
  const next = i >= 0 ? trip.entries.slice(i + 1).find((e) => dayNumber(e.date) !== null) : undefined;
  const b = next ? dayNumber(next.date)! : a;
  return { start: entry.date, end: b - a >= 1 && b - a <= 2 ? next!.date : entry.date };
}

export type EntryDay = { day: number; lastDay: number; totalDays: number };

/** Reisetag(e) eines Eintrags (Zeitraum wie `entrySpan`), 1-basiert; `null` ohne Datum. */
export function entryDay(trip: TripDetail, entry: TripEntry): EntryDay | null {
  const start = dayNumber(tripDateRange(trip).start);
  const span = entrySpan(trip, entry);
  if (start === null || !span) return null;
  const d = dayNumber(span.start)!;
  const end = dayNumber(span.end) ?? d;
  return { day: d - start + 1, lastDay: end - start + 1, totalDays: tripDayCount(trip) };
}

/**
 * `entryDay` für alle Einträge auf einmal (nach Eintrags-ID), in linearer Zeit – für Karten und
 * Listen über lange Reisen, wo `entryDay` je Eintrag quadratisch würde.
 */
export function entryDays(trip: TripDetail): Map<string, EntryDay> {
  const out = new Map<string, EntryDay>();
  const start = dayNumber(tripDateRange(trip).start);
  if (start === null) return out;
  const totalDays = tripDayCount(trip);
  let next: number | null = null;
  for (let i = trip.entries.length - 1; i >= 0; i--) {
    const e = trip.entries[i]!;
    const a = dayNumber(e.date);
    if (a === null) continue;
    let end = a;
    const own = e.endDate ? (dayNumber(e.endDate) ?? a) : null;
    if (own !== null && own >= a) end = own;
    else if (next !== null && next - a >= 1 && next - a <= 2) end = next;
    // bei doppelter ID gilt wie in `entrySpan` der erste Eintrag (rückwärts: zuletzt gesetzt)
    out.set(e.id, { day: a - start + 1, lastDay: end - start + 1, totalDays });
    next = a;
  }
  return out;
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
