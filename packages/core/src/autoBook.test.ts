import { describe, expect, it } from 'vitest';
import { buildAutoBook, estimateTextHeightMm } from './autoBook.ts';
import { BookSchema } from './book.ts';
import { countryNameDe, findCountry } from './countries.ts';
import { getFormat, pageCountIssues, pageSizeMm } from './formats.ts';
import { pageLayout } from './layouts.ts';
import { bestMosaic, cropLoss, mosaicTrees } from './mosaic.ts';
import { imagePlacements } from './placements.ts';
import type { TextBlock } from './text.ts';
import type { TripDetail, TripEntry } from './trip.ts';
import { displayEntryTitle, entryDay, entryDays, entryDistanceKm } from './tripFacts.ts';

const quadrat = getFormat('epubli-quadrat-205');
const para = (text: string): TextBlock => ({ type: 'paragraph', inlines: [{ text }] });

// Synthetische Testreise: Bildmaße wie Handyfotos (3:4 hoch, 4:3 quer, gelegentlich Panorama).
const SIZES = [
  [1081, 1440],
  [1440, 1081],
  [1081, 1440],
  [1440, 1080],
  [1920, 600],
] as const;

function entry(i: number, images: number, textLength: number): TripEntry {
  const date = `2030-05-${String(i + 1).padStart(2, '0')}`;
  return {
    id: `${date}-e${i}`,
    title: `${i + 1}. Tag: Etappe ${i + 1}`,
    date,
    country: i < 2 ? 'Germany' : 'Croatia',
    textMd: '',
    blocks: textLength > 0 ? [para('Wort '.repeat(textLength / 5).trim() + '.')] : [],
    media: Array.from({ length: images }, (_, k) => {
      const [width, height] = SIZES[(i + k) % SIZES.length]!;
      return { name: `bild-${k}.jpg`, description: '', width, height, focal: { x: 0.5, y: 0.4 } };
    }),
  };
}

function trip(counts: number[], textLengths: number[] = []): TripDetail {
  return {
    id: 'testreise',
    title: 'Testreise',
    descriptionMd: '',
    descriptionBlocks: [],
    travelers: ['Erika Muster'],
    countries: ['Germany', 'Croatia'],
    startDate: '2030-05-01',
    endDate: `2030-05-${String(counts.length).padStart(2, '0')}`,
    draft: false,
    stats: { distanceKm: 900, distanceByDayKm: { '2030-05-01': 120.5, '2030-05-02': 300 } },
    route: null,
    entries: counts.map((n, i) => entry(i, n, textLengths[i] ?? 500)),
    dataHash: 'x',
    warnings: [],
  };
}

describe('Mosaik-Engine', () => {
  it('zählt Guillotine-Aufteilungen auf', () => {
    expect(mosaicTrees(1)).toHaveLength(1);
    expect(mosaicTrees(2)).toHaveLength(2);
    expect(mosaicTrees(3)).toHaveLength(6);
  });

  it('stellt zwei Hochformate nebeneinander und füllt die Fläche lückenlos', () => {
    const area = { x: 0, y: 0, w: 200, h: 133 };
    const r = bestMosaic(
      [
        { width: 750, height: 1000 },
        { width: 750, height: 1000 },
      ],
      { area, gutterMm: 2, dpiWarn: 150, dpiBad: 100 },
    )!;
    expect(r.signature).toBe('R(i,i)');
    const [a, b] = r.frames as [{ x: number; y: number; w: number; h: number }, (typeof r.frames)[0]];
    expect(a.h).toBeCloseTo(133);
    expect(a.w + b!.w + 2).toBeCloseTo(200);
    expect(r.maxCropLoss).toBeLessThan(0.01);
  });

  it('meidet Rahmen mit zu geringer Auflösung', () => {
    const r = bestMosaic([{ width: 400, height: 300 }], {
      area: { x: 0, y: 0, w: 211, h: 211 },
      gutterMm: 2,
      dpiWarn: 150,
      dpiBad: 100,
    })!;
    expect(r.score).toBeGreaterThan(100);
    expect(cropLoss({ width: 400, height: 300 }, { w: 4, h: 3 })).toBeCloseTo(0);
  });
});

describe('buildAutoBook', () => {
  it('erzeugt ein gültiges Buch mit Mindestseitenzahl, alle Bilder platziert', () => {
    const t = trip([6, 9, 14, 3, 0, 17]);
    const { book, report } = buildAutoBook({
      id: 'auto12345',
      trip: t,
      now: new Date(0),
      assets: { map: { left: 'karte-l.svg', right: 'karte-r.svg' } },
    });
    expect(BookSchema.parse(book)).toEqual(book);
    expect(pageCountIssues(quadrat, book.pages.length)).toEqual([]);
    expect(book.pages[0]!.kind).toBe('title');
    expect(book.pages[1]!.kind).toBe('map');
    expect(book.pages[2]!.kind).toBe('map');
    expect(book.pages[3]!.kind).toBe('stats');
    expect(book.pages.at(-1)!.kind).toBe('closing');
    expect(report.placedImages).toBe(49);
    expect(report.fillerPages).toBe(0);
    const { placements, problems } = imagePlacements(book, t);
    expect(problems).toEqual([]);
    // 49 Bilder (eines davon nur als Schlussbild) plus Titelbild (ohne eigenes Trip-Titelbild aus den Einträgen)
    expect(placements).toHaveLength(50);
    // Das Schlussbild steht nicht noch einmal im Innenteil (Phase 7)
    const closing = book.pages.at(-1)!.slots.image;
    expect(closing?.type).toBe('image');
    const closingKey = closing?.type === 'image' ? closing.media : '';
    expect(placements.filter((p) => p.media === closingKey)).toHaveLength(1);
    expect(placements.filter((p) => p.level === 'bad')).toEqual([]);
    // Jede Seite hat ein auflösbares Layout, alle Rahmen liegen auf der Seite.
    const size = pageSizeMm(quadrat);
    for (const p of book.pages) {
      const layout = pageLayout(p);
      expect(layout, p.layoutId).toBeDefined();
      for (const f of Object.values(p.frames ?? {})) {
        expect(f.x).toBeGreaterThanOrEqual(-0.01);
        expect(f.y).toBeGreaterThanOrEqual(-0.01);
        expect(f.x + f.w).toBeLessThanOrEqual(size.w + 0.01);
        expect(f.y + f.h).toBeLessThanOrEqual(size.h + 0.01);
      }
    }
  });

  it('wächst mit vielen Bildern über die Mindestseitenzahl, in Viererschritten', () => {
    const { book, report } = buildAutoBook({ id: 'auto12345', trip: trip([40, 40, 40, 40]) });
    expect(book.pages.length).toBeGreaterThan(36);
    expect(book.pages.length % 4).toBe(0);
    expect(report.placedImages).toBe(160);
  }, 60_000);

  it('setzt lange Texte auf eigene Textseiten', () => {
    const { book } = buildAutoBook({ id: 'auto12345', trip: trip([4, 4], [9000, 300]) });
    const textPages = book.pages.filter((p) => p.layoutId === 'auto-text');
    expect(textPages.length).toBeGreaterThan(0);
    const opener = book.pages.find((p) => p.layoutId === 'auto-day')!;
    expect(opener.slots.text).toMatchObject({ type: 'text', part: 0 });
  });
});

describe('Trip-Angaben', () => {
  it('liefert Tag, Kilometer, Titel und Länder', () => {
    const t = trip([1, 1, 1]);
    // Tägliche Einträge reichen bis zum nächsten Eintrag (wie in FindPenguins), der letzte bleibt ein Tag.
    expect(entryDay(t, t.entries[1]!)).toEqual({ day: 2, lastDay: 3, totalDays: 3 });
    expect(entryDay(t, t.entries[2]!)).toEqual({ day: 3, lastDay: 3, totalDays: 3 });
    expect(entryDistanceKm(t, t.entries[1]!)).toBe(300);
    expect(entryDistanceKm(t, t.entries[2]!)).toBeUndefined();
    expect(displayEntryTitle('3. Tag: Am Meer')).toBe('Am Meer');
    expect(displayEntryTitle('Am Meer')).toBe('Am Meer');
    expect(countryNameDe('Croatia')).toBe('Kroatien');
    expect(findCountry('si')?.de).toBe('Slowenien');
    expect(countryNameDe('Atlantis')).toBe('Atlantis');
  });

  it('berechnet alle Reisetage auf einmal wie entryDay je Eintrag', () => {
    const t = trip([1, 1, 1, 1, 1, 1]);
    // Lücken, eigenes Enddatum, rückwärtiges Enddatum und fehlendes Datum
    const dates: [string, string | undefined][] = [
      ['2030-05-01', undefined],
      ['2030-05-02', '2030-05-03'],
      ['2030-05-06', undefined],
      ['kein-datum', undefined],
      ['2030-05-08', '2030-05-07'],
      ['2030-05-09', undefined],
    ];
    const odd = {
      ...t,
      entries: t.entries.map((e, i) => {
        const { endDate: _, ...rest } = e;
        const [date, endDate] = dates[i]!;
        return { ...rest, date, ...(endDate ? { endDate } : {}) };
      }),
    };
    const all = entryDays(odd);
    for (const e of odd.entries) expect(all.get(e.id) ?? null).toEqual(entryDay(odd, e));
    expect(all.size).toBe(5);
  });

  it('schätzt Texthöhen monoton', () => {
    const short = estimateTextHeightMm([para('a '.repeat(100))], 84, 2);
    const long = estimateTextHeightMm([para('a '.repeat(1000))], 84, 2);
    expect(long).toBeGreaterThan(short);
  });
});
