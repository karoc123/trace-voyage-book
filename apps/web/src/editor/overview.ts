// Reine Ableitungen für die Buchübersicht (E1): Doppelseiten je Eintrag, Prüf-Fortschritt,
// dpi-Warnungen, Tageslabels.

import { getFormat, pageSide, type Book, type DpiLevel, type TripDetail, type TripEntry } from '@tvb/core';
import { pageSlots, type MediaLookup } from './geometry.ts';

/** Doppelseiten als Seitenindizes; Seite 1 steht allein rechts. */
export function spreadsOf(pageCount: number): [number | null, number | null][] {
  const out: [number | null, number | null][] = [[null, pageCount > 0 ? 0 : null]];
  for (let i = 1; i < pageCount; i += 2) out.push([i, i + 1 < pageCount ? i + 1 : null]);
  return out;
}

export function spreadIndexOf(pageIndex: number): number {
  return pageIndex === 0 ? 0 : Math.floor((pageIndex + 1) / 2);
}

export type OverviewSection =
  | { kind: 'front'; spreads: number[] }
  | { kind: 'entry'; entry: TripEntry; spreads: number[] }
  | { kind: 'back'; spreads: number[] };

/**
 * Gliederung nach Einträgen in Reise-Reihenfolge. Eine Doppelseite gehört zum Eintrag ihrer
 * ersten Eintragsseite; Doppelseiten ohne Eintragsseite hängen am vorigen Eintrag (Füllseiten)
 * bzw. landen im Vorspann/Abspann. Ausgeblendete Einträge erscheinen ohne Seiten, damit man sie
 * wieder einschalten kann.
 */
export function overviewSections(book: Book, trip: TripDetail): OverviewSection[] {
  const spreads = spreadsOf(book.pages.length);
  const owner: (string | null)[] = [];
  let last: string | null = null;
  let lastEntrySpread = -1;
  spreads.forEach((pair, s) => {
    const first = pair.map((i) => (i === null ? undefined : book.pages[i]?.entryId)).find((id) => !!id);
    if (first) {
      last = first;
      lastEntrySpread = s;
    }
    owner.push(first ?? last);
  });
  const front: number[] = [];
  const back: number[] = [];
  const byEntry = new Map<string, number[]>();
  owner.forEach((id, s) => {
    if (id === null) front.push(s);
    else if (s > lastEntrySpread) back.push(s);
    else byEntry.set(id, [...(byEntry.get(id) ?? []), s]);
  });
  const sections: OverviewSection[] = [];
  if (front.length) sections.push({ kind: 'front', spreads: front });
  for (const entry of trip.entries) {
    if (!book.entries[entry.id]) continue;
    sections.push({ kind: 'entry', entry, spreads: byEntry.get(entry.id) ?? [] });
  }
  if (back.length) sections.push({ kind: 'back', spreads: back });
  return sections;
}

export type ReviewProgress = { reviewed: number; total: number; nextEntryId: string | null };

/** Fortschritt über die aufgenommenen Einträge; `nextEntryId` = erster ungeprüfter nach `afterId`. */
export function reviewProgress(book: Book, trip: TripDetail, afterId?: string | null): ReviewProgress {
  const included = trip.entries.filter((e) => book.entries[e.id]?.included);
  const open = included.filter((e) => !book.entries[e.id]?.reviewed);
  const start = afterId ? included.findIndex((e) => e.id === afterId) : -1;
  const next = open.find((e) => included.indexOf(e) > start) ?? open[0] ?? null;
  return { reviewed: included.length - open.length, total: included.length, nextEntryId: next?.id ?? null };
}

export type DpiIssue = { pageIndex: number; slotId: string; media: string; dpi: number; level: DpiLevel };

export function dpiIssues(book: Book, media: MediaLookup): DpiIssue[] {
  const out: DpiIssue[] = [];
  book.pages.forEach((_, i) => {
    for (const g of pageSlots(book, i, media)) {
      if (g.level && g.level !== 'ok' && g.media && g.dpi !== undefined) {
        out.push({ pageIndex: i, slotId: g.slotId, media: g.media, dpi: g.dpi, level: g.level });
      }
    }
  });
  return out;
}

const WEEKDAY = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' });

const dayNumber = (start: string, date: string) =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;

/** „Tag 11 · Do., 12. Juni“ bzw. „Tag 12–13 · …“. */
export function dayLabel(trip: TripDetail, entry: TripEntry): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return '';
  const date = WEEKDAY.format(new Date(`${entry.date}T00:00:00Z`));
  if (!trip.startDate) return date;
  const a = dayNumber(trip.startDate, entry.date);
  const b = entry.endDate ? dayNumber(trip.startDate, entry.endDate) : a;
  if (!Number.isFinite(a) || a < 1) return date;
  return `Tag ${b > a ? `${a}–${b}` : a} · ${date}`;
}

export function dayOnly(trip: TripDetail, entry: TripEntry | undefined): string {
  return entry ? (dayLabel(trip, entry).split(' · ')[0] ?? '') : '';
}

export function formatLabel(book: Book): string {
  const f = getFormat(book.formatId);
  return `${(f.trimMm.w / 10).toLocaleString('de-DE')} × ${(f.trimMm.h / 10).toLocaleString('de-DE')} cm`;
}

const KIND_LABELS: Record<string, string> = {
  title: 'Titelseite',
  travelers: 'Reisende',
  map: 'Karte',
  stats: 'Statistik',
  chapter: 'Kapitel',
  entry: 'Eintrag',
  blank: 'Leerseite',
  closing: 'Schlussseite',
};

export function pageTitle(book: Book, trip: TripDetail, index: number): string {
  const page = book.pages[index];
  if (!page) return '';
  if (page.entryId) {
    const state = book.entries[page.entryId];
    return state?.titleOverride ?? trip.entries.find((e) => e.id === page.entryId)?.title ?? 'Eintrag';
  }
  if (page.layoutId === 'auto-moments') return 'Momente';
  return KIND_LABELS[page.kind] ?? page.kind;
}

export const sideLabel = (index: number) => (pageSide(index) === 'left' ? 'links' : 'rechts');

type AltFrame = { x: number; y: number; w: number; h: number };

/** Kurzname aus den Bildrahmen: „Ein Bild“, „Groß links · 3“, „Raster · 4“, „Mosaik · 3“. */
export function altName(frames: Record<string, AltFrame>): string {
  const list = Object.values(frames).sort((a, b) => b.w * b.h - a.w * a.h);
  const n = list.length;
  if (n <= 1) return 'Ein Bild';
  const x0 = Math.min(...list.map((f) => f.x));
  const y0 = Math.min(...list.map((f) => f.y));
  const x1 = Math.max(...list.map((f) => f.x + f.w));
  const y1 = Math.max(...list.map((f) => f.y + f.h));
  const big = list[0]!;
  const small = list[n - 1]!;
  const tol = 1; // mm
  if ((big.w * big.h) / (small.w * small.h) >= 1.6) {
    let where = '';
    if (big.h >= y1 - y0 - tol) where = big.x <= x0 + tol ? 'links' : big.x + big.w >= x1 - tol ? 'rechts' : 'Mitte';
    else if (big.w >= x1 - x0 - tol) where = big.y <= y0 + tol ? 'oben' : big.y + big.h >= y1 - tol ? 'unten' : 'Mitte';
    if (where) return `Groß ${where} · ${n}`;
    return `Mosaik · ${n}`;
  }
  return `Raster · ${n}`;
}

/** Namen für eine Liste von Alternativen; gleiche Namen werden durchnummeriert. */
export function altNames(alts: readonly { frames: Record<string, AltFrame> }[]): string[] {
  const base = alts.map((a) => altName(a.frames));
  const counts = new Map<string, number>();
  for (const b of base) counts.set(b, (counts.get(b) ?? 0) + 1);
  const seen = new Map<string, number>();
  return base.map((b) => {
    if (counts.get(b) === 1) return b;
    const k = (seen.get(b) ?? 0) + 1;
    seen.set(b, k);
    return `${b} (${k})`;
  });
}
