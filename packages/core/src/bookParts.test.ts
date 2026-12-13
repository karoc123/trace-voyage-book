// Titel- und Schlussseite abschaltbar (Optionen `titlePage`, `closingPage`).

import { describe, expect, it } from 'vitest';
import { applyBookOptions, PLAIN_CLOSING_LAYOUT, regenerateBook, relayoutEntry } from './autoBook.ts';
import { BookSchema, createBook, type Book, type Page } from './book.ts';
import { getFormat, pageCountIssues, pageSide } from './formats.ts';
import { isFixedPage, movePage } from './pageOps.ts';
import type { TripDetail, TripEntry } from './trip.ts';

const quadrat = getFormat('epubli-quadrat-205');
const assets = { map: { left: 'karte-links.svg', right: 'karte-rechts.svg' } };
const opts = { now: new Date(0), assets };

// Synthetische Reise: 8 Tage mit je 4 Bildern (Hoch- und Querformat wie Handyfotos).
function entry(i: number): TripEntry {
  const date = `2030-08-${String(i + 1).padStart(2, '0')}`;
  return {
    id: `${date}-t${i}`,
    title: `Tag ${i + 1}`,
    date,
    country: 'Austria',
    location: { lon: 13 + i * 0.2, lat: 47 },
    textMd: '',
    blocks: [{ type: 'paragraph', inlines: [{ text: 'Satz mit Inhalt. '.repeat(20).trim() }] }],
    media: Array.from({ length: 4 }, (_, k) => ({
      name: `foto-${k}.jpg`,
      description: '',
      width: k % 2 ? 4000 : 3000,
      height: k % 2 ? 3000 : 4000,
      focal: { x: 0.5, y: 0.5 },
    })),
  };
}

const trip: TripDetail = {
  id: 'teilreise',
  title: 'Teilreise',
  descriptionMd: '',
  descriptionBlocks: [],
  travelers: ['Erika Muster'],
  countries: ['Austria'],
  startDate: '2030-08-01',
  endDate: '2030-08-08',
  draft: false,
  stats: { distanceKm: 400 },
  route: null,
  entries: Array.from({ length: 8 }, (_, i) => entry(i)),
  dataHash: 'x',
  warnings: [],
};

function book(options: Partial<Book['options']> = {}): Book {
  const b = createBook({ id: 'teile01', trip, now: new Date(0) });
  b.options = { ...b.options, ...options };
  return regenerateBook(b, trip, opts).book;
}

const mapLeft = (b: Book) => b.pages.findIndex((p) => p.kind === 'map');
const closing = (b: Book) => b.pages.at(-1)!;
const imagesOn = (pages: readonly Page[]) =>
  pages.flatMap((p) => Object.values(p.slots).flatMap((s) => (s.type === 'image' ? [s.media] : [])));

describe('Titelseite abschaltbar', () => {
  it('beginnt ohne Titelseite mit dem Vorspann; die Karte bleibt eine Doppelseite', () => {
    for (const travelersPage of [false, true]) {
      for (const statsPage of [false, true]) {
        const b = book({ titlePage: false, travelersPage, statsPage });
        expect(b.pages.some((p) => p.kind === 'title')).toBe(false);
        const m = mapLeft(b);
        expect(pageSide(m)).toBe('left');
        expect(b.pages[m + 1]!.kind).toBe('map');
        expect(closing(b).kind).toBe('closing');
        expect(pageCountIssues(quadrat, b.pages.length)).toEqual([]);
        expect(BookSchema.parse(b)).toEqual(b);
      }
    }
  });

  it('beginnt ohne Titel und Vorspann direkt mit dem ersten Eintrag', () => {
    const b = book({ titlePage: false, travelersPage: false, statsPage: false, overviewMap: false });
    expect(b.pages[0]!.entryId).toBe(trip.entries[0]!.id);
    // Verschieben geht bis an den Buchanfang
    const second = b.pages[1]!;
    const moved = movePage(b, second.id, -5);
    expect(moved.pages[0]!.id).toBe(second.id);
  });

  it('legt die Titelseite beim Ausschalten beiseite und holt sie samt Bildwahl zurück', () => {
    const b = book();
    const other = trip.entries[3]!.id + '/foto-2.jpg';
    // Titelbild von Hand getauscht
    const title: Page = {
      ...b.pages[0]!,
      slots: { image: { type: 'image', media: other, zoom: 1.2, offset: { x: 0.1, y: 0 } } },
    };
    const custom: Book = { ...b, pages: [title, ...b.pages.slice(1)] };

    const off = applyBookOptions(custom, trip, { ...custom.options, titlePage: false }, opts);
    expect(off.pages.some((p) => p.kind === 'title')).toBe(false);
    expect(off.parked?.title).toEqual(title);
    expect(pageSide(mapLeft(off))).toBe('left');
    expect(pageCountIssues(quadrat, off.pages.length)).toEqual([]);
    expect(BookSchema.parse(off)).toEqual(off);
    // Eintragsseiten unverändert (gespiegelt, falls sie die Seite gewechselt haben)
    const entryIds = (x: Book) => x.pages.filter((p) => p.entryId).map((p) => p.id);
    expect(entryIds(off)).toEqual(entryIds(custom));

    const on = applyBookOptions(off, trip, { ...off.options, titlePage: true }, opts);
    expect(on.pages[0]).toEqual(title);
    expect(on.parked).toBeUndefined();
    expect(pageSide(mapLeft(on))).toBe('left');
    expect(on.pages.length).toBe(custom.pages.length);
  });

  it('setzt ohne beiseitegelegte Seite eine neue Titelseite mit Bild', () => {
    const b = book({ titlePage: false });
    const on = applyBookOptions(b, trip, { ...b.options, titlePage: true }, opts);
    expect(on.pages[0]).toMatchObject({ kind: 'title', layoutId: 'auto-title' });
    expect(on.pages[0]!.slots.image?.type).toBe('image');
  });
});

describe('Schlussseite abschaltbar', () => {
  it('setzt ohne Schlussseite eine leere letzte Seite und reserviert kein Schlussbild', () => {
    const b = book({ closingPage: false });
    const last = closing(b);
    expect(last).toMatchObject({ kind: 'closing', layoutId: PLAIN_CLOSING_LAYOUT, slots: {} });
    expect(isFixedPage(last)).toBe(true);
    expect(pageSide(b.pages.length - 1)).toBe('left');
    expect(pageCountIssues(quadrat, b.pages.length)).toEqual([]);
    expect(BookSchema.parse(b)).toEqual(b);
  });

  it('schaltet aus und wieder ein: Bild zurück, solange es frei ist, sonst ein neues freies', () => {
    const b = book();
    const old = closing(b);
    const img = old.slots.image;
    expect(old.layoutId).toBe('auto-closing');
    expect(img?.type).toBe('image');
    const media = img?.type === 'image' ? img.media : '';
    expect(imagesOn(b.pages.slice(0, -1))).not.toContain(media);

    const off = applyBookOptions(b, trip, { ...b.options, closingPage: false }, opts);
    expect(closing(off)).toMatchObject({ id: old.id, kind: 'closing', layoutId: PLAIN_CLOSING_LAYOUT, slots: {} });
    expect(off.parked?.closing).toEqual(old);
    expect(off.pages.length).toBe(b.pages.length);

    // direkt wieder an: die alte Seite samt Bild
    const back = applyBookOptions(off, trip, { ...off.options, closingPage: true }, opts);
    expect(closing(back)).toEqual(old);
    expect(back.parked).toBeUndefined();

    // Eintrag neu gesetzt: das frühere Schlussbild ist nicht mehr reserviert und steht jetzt im Eintrag
    const owner = media.split('/')[0]!;
    const relaid = relayoutEntry(off, trip, owner, opts);
    expect(imagesOn(relaid.pages)).toContain(media);
    const on = applyBookOptions(relaid, trip, { ...relaid.options, closingPage: true }, opts);
    const fresh = closing(on);
    expect(fresh.layoutId).toBe('auto-closing');
    const freshImg = fresh.slots.image;
    if (freshImg?.type === 'image') {
      expect(freshImg.media).not.toBe(media);
      expect(imagesOn(on.pages.slice(0, -1))).not.toContain(freshImg.media);
    }
    expect(on.parked).toBeUndefined();
    expect(BookSchema.parse(on)).toEqual(on);
  });

  it('liest ältere Bücher ohne die neuen Optionen mit beiden Seiten', () => {
    const b = book();
    const { titlePage: _t, closingPage: _c, ...legacy } = b.options;
    const parsed = BookSchema.parse({ ...b, options: legacy });
    expect(parsed.options).toMatchObject({ titlePage: true, closingPage: true });
  });
});
