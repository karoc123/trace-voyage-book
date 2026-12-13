// Kapitel je Land oder Woche (PLAN.md 7.3 Nr. 2, `options.chapters`).
//
// Kapitel werden aus allen Einträgen des Trips gebildet (nicht nur den eingeschlossenen), damit
// ihre Schlüssel stabil bleiben, wenn im Editor ein Eintrag aus- oder eingeblendet wird. Die
// Kapitelkarten des Servers hängen an diesen Schlüsseln. Kapitel ohne eingeschlossene Einträge
// fallen weg; bleibt nur ein Kapitel übrig, gibt es keine Kapitelseiten (es wäre die Titelseite
// noch einmal).
//
// Phase 7: Kurze Abschnitte (weniger als `MIN_CHAPTER_ENTRIES` Einträge, z. B. ein Transittag durch
// ein Nachbarland oder der Rest einer angebrochenen Woche) gehen im vorigen Kapitel auf (am Anfang
// im nächsten). Das geschieht auf allen Einträgen des Trips, die Schlüssel bleiben also stabil.

import type { Book } from './book.ts';
import { countryNameDe, findCountry } from './countries.ts';
import { entrySpan, tripDateRange } from './tripFacts.ts';
import type { TripDetail, TripEntry } from './trip.ts';

export type ChapterMode = 'country' | 'week';

export type Chapter = {
  /** Stabiler Schlüssel, z. B. `land-hr-1`, `woche-2`. */
  key: string;
  mode: ChapterMode;
  /** 1-basiert, in Buchreihenfolge (nach Wegfall leerer Kapitel). */
  number: number;
  title: string;
  /** Land (wie in den Daten) bei Länderkapiteln. */
  country?: string;
  /** Eingeschlossene Einträge des Kapitels in Trip-Reihenfolge. */
  entryIds: string[];
  /** Alle Einträge des Kapitels (auch ausgeblendete), für Karten. */
  allEntryIds: string[];
  start?: string;
  end?: string;
};

const DAY_MS = 86_400_000;
const dayNo = (iso: string | undefined) =>
  iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS) : null;

function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'x'
  );
}

type Group = { key: string; title: string; country?: string; entries: TripEntry[] };

/** Kleinste Zahl Einträge je Kapitel; kürzere Abschnitte werden mit dem Nachbarn zusammengelegt. */
export const MIN_CHAPTER_ENTRIES = 3;

function mergeShort(groups: Group[]): Group[] {
  const out = groups.map((g) => ({ ...g, entries: [...g.entries] }));
  for (;;) {
    if (out.length < 2) return out;
    let i = -1;
    let min = Infinity;
    out.forEach((g, k) => {
      if (g.entries.length < MIN_CHAPTER_ENTRIES && g.entries.length < min) {
        min = g.entries.length;
        i = k;
      }
    });
    if (i < 0) return out;
    const short = out[i]!;
    if (i === 0) {
      const next = out[1]!;
      next.entries = [...short.entries, ...next.entries];
    } else {
      out[i - 1]!.entries.push(...short.entries);
    }
    out.splice(i, 1);
  }
}

function countryGroups(trip: TripDetail): Group[] {
  const groups: Group[] = [];
  const seen = new Map<string, number>();
  for (const e of trip.entries) {
    const last = groups.at(-1);
    // Einträge ohne Land gehören zum laufenden Kapitel
    if (last && (!e.country || e.country === last.country)) {
      last.entries.push(e);
      continue;
    }
    if (!e.country) {
      groups.push({ key: 'land-unbekannt-1', title: 'Unterwegs', entries: [e] });
      continue;
    }
    const id = findCountry(e.country)?.iso.toLowerCase() ?? slug(e.country);
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    groups.push({ key: `land-${id}-${n}`, title: countryNameDe(e.country), country: e.country, entries: [e] });
  }
  return groups;
}

function weekGroups(trip: TripDetail): Group[] {
  const start = dayNo(tripDateRange(trip).start);
  const groups: Group[] = [];
  for (const e of trip.entries) {
    const d = dayNo(e.date);
    const week = start === null || d === null ? (groups.at(-1) ? null : 0) : Math.floor((d - start) / 7);
    const last = groups.at(-1);
    if (last && (week === null || last.key === `woche-${week + 1}`)) {
      last.entries.push(e);
      continue;
    }
    const w = week ?? 0;
    groups.push({ key: `woche-${w + 1}`, title: `Woche ${w + 1}`, entries: [e] });
  }
  return groups;
}

/** Alle möglichen Kapitel eines Modus, ohne Rücksicht auf ein- oder ausgeblendete Einträge. */
export function chapterCandidates(trip: TripDetail, mode: ChapterMode): Chapter[] {
  const groups = mergeShort(mode === 'country' ? countryGroups(trip) : weekGroups(trip));
  return groups.map((g, i) => {
    const spans = g.entries.map((e) => entrySpan(trip, e)).filter((s) => !!s);
    const start = spans[0]?.start;
    const end = spans.at(-1)?.end;
    return {
      key: g.key,
      mode,
      number: i + 1,
      title: g.title,
      ...(g.country ? { country: g.country } : {}),
      entryIds: g.entries.map((e) => e.id),
      allEntryIds: g.entries.map((e) => e.id),
      ...(start ? { start } : {}),
      ...(end ? { end } : {}),
    };
  });
}

/**
 * Kapitel eines Buches nach `options.chapters`: nur mit eingeschlossenen Einträgen, neu
 * durchnummeriert; leer bei `none` oder wenn weniger als zwei Kapitel übrig bleiben.
 */
export function bookChapters(book: Pick<Book, 'options' | 'entries'>, trip: TripDetail): Chapter[] {
  const mode = book.options.chapters;
  if (mode === 'none') return [];
  const included = (id: string) => book.entries[id]?.included ?? true;
  const chapters = chapterCandidates(trip, mode)
    .map((c) => ({ ...c, entryIds: c.entryIds.filter(included) }))
    .filter((c) => c.entryIds.length > 0)
    .map((c, i) => ({ ...c, number: i + 1 }));
  return chapters.length >= 2 ? chapters : [];
}

/** Kapitel, das mit diesem Eintrag beginnt (für die Seitenfolge). */
export function chapterStartingAt(chapters: Chapter[], entryId: string): Chapter | undefined {
  return chapters.find((c) => c.entryIds[0] === entryId);
}
