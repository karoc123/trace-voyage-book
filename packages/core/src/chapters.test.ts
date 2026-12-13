import { describe, expect, it } from 'vitest';
import { applyBookOptions, regenerateBook, relayoutEntry } from './autoBook.ts';
import { BookSchema, createBook, type Book } from './book.ts';
import { bookChapters, chapterCandidates, MIN_CHAPTER_ENTRIES } from './chapters.ts';
import { getFormat, pageCountIssues } from './formats.ts';
import type { TripDetail, TripEntry } from './trip.ts';

// Synthetische Rundreise: 16 Tage, Länder A → B → C → B → A (A und B kommen zweimal vor).
const COUNTRIES = [
  ...Array<string>(3).fill('Austria'),
  ...Array<string>(3).fill('Slovenia'),
  ...Array<string>(4).fill('Croatia'),
  ...Array<string>(3).fill('Slovenia'),
  ...Array<string>(3).fill('Austria'),
];
/** Kurze Reise wie im Beispiel: Transittage durch Nachbarländer. */
const SHORT = ['Austria', 'Austria', 'Slovenia', 'Croatia', 'Croatia', 'Croatia', 'Croatia', 'Slovenia', 'Austria'];
const quadrat = getFormat('epubli-quadrat-205');

function entry(i: number, countries = COUNTRIES): TripEntry {
  const date = `2030-07-${String(i + 1).padStart(2, '0')}`;
  return {
    id: `${date}-e${i}`,
    title: `Etappe ${i + 1}`,
    date,
    country: countries[i]!,
    location: { lon: 13 + i * 0.3, lat: 46 - i * 0.2 },
    textMd: '',
    blocks: [{ type: 'paragraph', inlines: [{ text: 'Wort '.repeat(60).trim() + '.' }] }],
    media: Array.from({ length: 4 }, (_, k) => ({
      name: `bild-${k}.jpg`,
      description: '',
      width: k % 2 ? 1440 : 1081,
      height: k % 2 ? 1081 : 1440,
      focal: { x: 0.5, y: 0.5 },
    })),
  };
}

const trip: TripDetail = {
  id: 'kapitelreise',
  title: 'Kapitelreise',
  descriptionMd: '',
  descriptionBlocks: [],
  travelers: ['Erika Muster'],
  countries: ['Austria', 'Slovenia', 'Croatia'],
  startDate: '2030-07-01',
  endDate: '2030-07-16',
  draft: false,
  stats: { distanceKm: 800 },
  route: null,
  entries: COUNTRIES.map((_, i) => entry(i)),
  dataHash: 'x',
  warnings: [],
};

function book(options: Partial<Book['options']> = {}): Book {
  const b = createBook({ id: 'kapitel01', trip, now: new Date(0) });
  b.options = { ...b.options, ...options };
  return regenerateBook(b, trip, { now: new Date(0) }).book;
}

const chapterPages = (b: Book) => b.pages.filter((p) => p.kind === 'chapter');

describe('Kapitel', () => {
  it('bildet Länderkapitel in Reihenfolge mit stabilen Schlüsseln', () => {
    const cs = chapterCandidates(trip, 'country');
    expect(cs.map((c) => c.key)).toEqual(['land-at-1', 'land-si-1', 'land-hr-1', 'land-si-2', 'land-at-2']);
    expect(cs.map((c) => c.title)).toEqual(['Österreich', 'Slowenien', 'Kroatien', 'Slowenien', 'Österreich']);
    expect(cs[2]).toMatchObject({
      start: '2030-07-07',
      entryIds: [trip.entries[6]!.id, trip.entries[7]!.id, trip.entries[8]!.id, trip.entries[9]!.id],
    });
  });

  it('bildet Wochenkapitel ab dem ersten Reisetag; ein Wochenrest geht in der Vorwoche auf', () => {
    expect(chapterCandidates(trip, 'week').map((c) => [c.key, c.entryIds.length])).toEqual([
      ['woche-1', 7],
      ['woche-2', 9],
    ]);
  });

  it('legt kurze Abschnitte mit dem Nachbarn zusammen (kurze Reise: wenige Kapitel)', () => {
    const short: TripDetail = { ...trip, entries: SHORT.map((_, i) => entry(i, SHORT)), endDate: '2030-07-09' };
    const cs = chapterCandidates(short, 'country');
    // AT AT SI | HR HR HR HR SI AT
    expect(cs.map((c) => [c.key, c.entryIds.length])).toEqual([
      ['land-at-1', 3],
      ['land-hr-1', 6],
    ]);
    expect(cs.every((c) => c.entryIds.length >= MIN_CHAPTER_ENTRIES)).toBe(true);
    // Fünf Tage in einem Land: keine Kapitel
    const tiny: TripDetail = { ...short, entries: short.entries.slice(3, 8) };
    const b = createBook({ id: 'kapitel05', trip: tiny });
    b.options.chapters = 'country';
    expect(bookChapters(b, tiny)).toEqual([]);
  });

  it('lässt Kapitel ohne eingeschlossene Einträge weg und nummeriert neu', () => {
    const b = createBook({ id: 'kapitel02', trip });
    b.options.chapters = 'country';
    for (const i of [3, 4, 5]) b.entries[trip.entries[i]!.id]!.included = false;
    const cs = bookChapters(b, trip);
    expect(cs.map((c) => [c.key, c.number])).toEqual([
      ['land-at-1', 1],
      ['land-hr-1', 2],
      ['land-si-2', 3],
      ['land-at-2', 4],
    ]);
    b.options.chapters = 'none';
    expect(bookChapters(b, trip)).toEqual([]);
  });

  it('setzt vor jedes Kapitel eine Kapitelseite mit Bild und Kapitelkarte', () => {
    const b = createBook({ id: 'kapitel03', trip, now: new Date(0) });
    b.options.chapters = 'country';
    const { book: out } = regenerateBook(b, trip, {
      now: new Date(0),
      assets: { chapters: { 'land-hr-1': 'kapitel-land-hr-1.svg' } },
    });
    expect(BookSchema.parse(out)).toEqual(out);
    expect(pageCountIssues(quadrat, out.pages.length)).toEqual([]);
    const pages = chapterPages(out);
    expect(pages.map((p) => p.chapter)).toEqual(['land-at-1', 'land-si-1', 'land-hr-1', 'land-si-2', 'land-at-2']);
    for (const p of pages) {
      const i = out.pages.indexOf(p);
      const chapter = bookChapters(out, trip).find((c) => c.key === p.chapter)!;
      expect(out.pages[i + 1]!.entryId).toBe(chapter.entryIds[0]);
      expect(p.slots.image?.type).toBe('image');
    }
    expect(pages[2]!.slots.map).toEqual({ type: 'map', asset: 'kapitel-land-hr-1.svg' });
    expect(pages[0]!.slots.map).toBeUndefined();
    // Kapitelbilder wiederholen sich nicht untereinander
    const media = pages.map((p) => (p.slots.image?.type === 'image' ? p.slots.image.media : ''));
    expect(new Set(media).size).toBe(media.length);
    // … und tauchen auf den Eintragsseiten nicht noch einmal auf (Phase 7)
    const entryMedia = out.pages
      .filter((p) => p.kind === 'entry')
      .flatMap((p) => Object.values(p.slots).flatMap((s) => (s.type === 'image' ? [s.media] : [])));
    for (const m of media) expect(entryMedia).not.toContain(m);
  });

  it('hält Kapitelseiten beim Ausblenden eines Eintrags aktuell', () => {
    const b = book({ chapters: 'country' });
    let out = b;
    for (const i of [3, 4, 5]) {
      const si = trip.entries[i]!.id;
      out = { ...out, entries: { ...out.entries, [si]: { ...out.entries[si]!, included: false } } };
      out = relayoutEntry(out, trip, si);
    }
    expect(chapterPages(out).map((p) => p.chapter)).toEqual(['land-at-1', 'land-hr-1', 'land-si-2', 'land-at-2']);
    expect(pageCountIssues(quadrat, out.pages.length)).toEqual([]);
  });
});

describe('Buchoptionen im Editor', () => {
  it('schaltet Kapitel, Statistik und Reisende um und behält Eintragsseiten', () => {
    const b = book();
    const entryPages = (x: Book) => x.pages.filter((p) => p.entryId).map((p) => [p.id, p.layoutId, p.slots.image]);
    const before = entryPages(b);
    let out = applyBookOptions(b, trip, { ...b.options, chapters: 'country' });
    expect(chapterPages(out)).toHaveLength(5);
    expect(pageCountIssues(quadrat, out.pages.length)).toEqual([]);
    // dieselben Eintragsseiten (IDs, Layouts, Bilder)
    expect(entryPages(out)).toEqual(before);

    out = applyBookOptions(out, trip, { ...out.options, statsPage: false, travelersPage: true });
    expect(out.pages.some((p) => p.kind === 'stats')).toBe(false);
    expect(out.pages[1]!.kind).toBe('travelers');
    expect(chapterPages(out)).toHaveLength(5);

    out = applyBookOptions(out, trip, { ...out.options, chapters: 'none' });
    expect(chapterPages(out)).toHaveLength(0);
    expect(pageCountIssues(quadrat, out.pages.length)).toEqual([]);
    expect(BookSchema.parse(out)).toEqual(out);
  });

  it('ändert bei reinen Darstellungsoptionen nur die Optionen', () => {
    const b = book();
    const out = applyBookOptions(b, trip, { ...b.options, pageNumbers: false, mapStyle: 'flat', mapPhotos: false });
    expect(out.pages).toBe(b.pages);
    expect(out.options.mapStyle).toBe('flat');
  });

  it('blendet Ortsmarken nach `entryLocator` ein und aus', () => {
    const id = trip.entries[0]!.id;
    const b = createBook({ id: 'kapitel04', trip, now: new Date(0) });
    const opts = { now: new Date(0), assets: { locators: { [id]: `ort-001.svg` } } };
    const withLoc = regenerateBook(b, trip, opts).book;
    const header = (x: Book) =>
      x.pages.find((p) => p.entryId === id && p.slots.header?.type === 'entryHeader')?.slots.header;
    expect(header(withLoc)).toMatchObject({ locator: 'ort-001.svg' });
    const off = applyBookOptions(withLoc, trip, { ...withLoc.options, entryLocator: false }, opts);
    expect(header(off)).not.toHaveProperty('locator');
  });
});
