import { describe, expect, it } from 'vitest';
import { buildAutoBook } from './autoBook.ts';
import type { Book } from './book.ts';
import { pageSide } from './formats.ts';
import { insertPage, movePage, removePage } from './pageOps.ts';
import type { TripDetail, TripEntry } from './trip.ts';

const PORTRAIT = { width: 1500, height: 2000 };
const LANDSCAPE = { width: 2000, height: 1500 };

function entry(i: number, n: number): TripEntry {
  const d = `2030-07-${String(i * 2 + 1).padStart(2, '0')}`;
  return {
    id: `${d}-e${i}`,
    title: `Etappe ${i + 1}`,
    date: d,
    country: 'Croatia',
    textMd: '',
    blocks: [{ type: 'paragraph', inlines: [{ text: 'Wort '.repeat(60).trim() }] }],
    media: Array.from({ length: n }, (_, k) => ({
      name: `b${k}.jpg`,
      description: '',
      focal: { x: 0.5, y: 0.5 },
      ...(k % 3 === 1 ? LANDSCAPE : PORTRAIT),
    })),
  };
}

const trip: TripDetail = {
  id: 'seitenreise',
  title: 'Seitenreise',
  descriptionMd: '',
  descriptionBlocks: [],
  travelers: ['Erika Muster'],
  countries: ['Croatia'],
  startDate: '2030-07-01',
  endDate: '2030-07-09',
  draft: false,
  stats: {},
  route: null,
  entries: [0, 1, 2, 3, 4].map((i) => entry(i, 6 + i)),
  dataHash: 'x',
  warnings: [],
};

const book = buildAutoBook({ id: 'seitenbuch1', trip }).book;

function valid(b: Book) {
  expect(b.pages.length % 4).toBe(0);
  expect(b.pages.length).toBeGreaterThanOrEqual(36);
  expect(new Set(b.pages.map((p) => p.id)).size).toBe(b.pages.length);
  expect(b.pages[0]!.kind).toBe('title');
  expect(b.pages.at(-1)!.kind).toBe('closing');
}

describe('Seiten-Operationen', () => {
  it('fügt eine Bildseite ein und gleicht die Seitenzahl aus', () => {
    const ref = book.pages.find((p) => p.kind === 'entry')!;
    const next = insertPage(book, trip, ref.id, 'image');
    valid(next);
    const at = next.pages.findIndex((p) => p.id === ref.id) + 1;
    const inserted = next.pages[at]!;
    expect(inserted).toMatchObject({ layoutId: 'image-bleed-full', manual: true, entryId: ref.entryId });
    expect(book.pages.some((p) => p.id === inserted.id)).toBe(false);
    // Vorhandene Seiten behalten ihre IDs
    for (const p of book.pages.slice(0, at)) expect(next.pages.some((q) => q.id === p.id)).toBe(true);
  });

  it('löscht Seiten, aber nie Titel oder Schluss', () => {
    const victim = book.pages.find((p) => p.kind === 'entry')!;
    const next = removePage(book, victim.id);
    valid(next);
    expect(next.pages.some((p) => p.id === victim.id)).toBe(false);
    expect(removePage(book, book.pages[0]!.id)).toBe(book);
    expect(removePage(book, book.pages.at(-1)!.id)).toBe(book);
  });

  it('verschiebt eine Seite und spiegelt sie beim Seitenwechsel', () => {
    const idx = book.pages.findIndex((p) => p.layoutId === 'auto-photos');
    const page = book.pages[idx]!;
    const next = movePage(book, page.id, 1);
    valid(next);
    expect(next.pages.length).toBe(book.pages.length);
    const moved = next.pages[idx + 1]!;
    expect(moved.id).toBe(page.id);
    expect(moved.manual).toBe(true);
    expect(pageSide(idx + 1)).not.toBe(pageSide(idx));
    const [id, f] = Object.entries(page.frames!)[0]!;
    const g = moved.frames![id]!;
    // gespiegelt: Abstand zum linken Rand wird Abstand zum rechten Rand
    expect(g.x + g.w).toBeCloseTo(211 - f.x, 1);
    // Nicht über den Titel hinaus und nicht hinter den Schluss
    expect(movePage(book, book.pages[1]!.id, -5).pages[0]!.kind).toBe('title');
    const before = book.pages.at(-2)!;
    expect(movePage(book, before.id, 3).pages.at(-1)!.kind).toBe('closing');
  });
});
