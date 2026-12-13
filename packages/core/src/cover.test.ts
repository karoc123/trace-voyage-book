import { describe, expect, it } from 'vitest';
import { buildAutoBook } from './autoBook.ts';
import { BookSchema, migrateBook, type Book } from './book.ts';
import {
  COVER_ESTIMATE,
  coverDimsIssues,
  coverGeometry,
  effectiveCoverDims,
  estimateCoverDims,
  estimateSpineMm,
  intersects,
  resolveCover,
  suggestBlurb,
} from './cover.ts';
import { getFormat } from './formats.ts';
import type { TripDetail, TripEntry } from './trip.ts';

const quadrat = getFormat('epubli-quadrat-205');
const bildband = getFormat('epubli-bildband-300x294');

// Synthetische Reise (keine echten Daten).
function entry(i: number): TripEntry {
  const date = `2031-06-${String(i + 1).padStart(2, '0')}`;
  return {
    id: `${date}-etappe-${i + 1}`,
    title: `Etappe ${i + 1}`,
    date,
    country: i < 3 ? 'Austria' : 'Slovenia',
    location: { lat: 46 + i * 0.1, lon: 13 + i * 0.2 },
    textMd: '',
    blocks: [],
    media: Array.from({ length: 3 }, (_, k) => ({
      name: `bild-${k + 1}.jpg`,
      description: '',
      width: k === 0 ? 4000 : 1500,
      height: k === 0 ? 3000 : 2000,
      focal: { x: 0.5, y: 0.5 },
    })),
  };
}

const trip: TripDetail = {
  id: 'coverreise',
  title: 'Coverreise',
  descriptionMd: '',
  descriptionBlocks: [
    {
      type: 'paragraph',
      inlines: [{ text: 'Zehn Tage über die Pässe. 🏔️ Mit Zelt, Fähre und viel Regen. Am Ende das Meer.' }],
    },
  ],
  travelers: ['Erika Muster', 'Max Beispiel'],
  countries: ['Austria', 'Slovenia'],
  startDate: '2031-06-01',
  endDate: '2031-06-10',
  draft: false,
  stats: { distanceKm: 1234 },
  route: null,
  entries: Array.from({ length: 10 }, (_, i) => entry(i)),
  dataHash: 'synthetisch',
  warnings: [],
};

const book = (): Book => buildAutoBook({ id: 'coverbuch1', trip }).book;

describe('Covermaße', () => {
  it('schätzt den Rücken aus Seitenzahl und Papier', () => {
    expect(estimateSpineMm(100, '170g')).toBe(15); // 50 × 0,18 + 6
    expect(estimateSpineMm(36, '90g')).toBe(8); // 18 × 0,1 + 6 = 7,8 → 8
    expect(estimateSpineMm(36, 'unbekannt')).toBe(estimateSpineMm(36, '170g'));
  });

  it('schätzt den Bogen für Quadrat und Bildband (Hardcover, 18 mm Einschlag)', () => {
    expect(estimateCoverDims(quadrat, 100, '170g')).toEqual({ totalWmm: 461, totalHmm: 241, spineMm: 15, bleedMm: 18 });
    const bb = estimateCoverDims(bildband, 60, '250g');
    expect(bb.bleedMm).toBe(COVER_ESTIMATE.turnInMm);
    expect(bb.totalHmm).toBe(294 + 36);
    expect(bb.totalWmm).toBe(600 + bb.spineMm + 36);
  });

  it('teilt den Bogen in Rückseite, Rücken und Vorderseite', () => {
    const g = coverGeometry({ totalWmm: 460, totalHmm: 241, spineMm: 14, bleedMm: 18 }, quadrat);
    expect(g.panel).toEqual({ w: 205, h: 205 });
    expect(g.folds).toEqual([18, 223, 237, 442]);
    expect(g.spine).toEqual({ x: 223, y: 18, w: 14, h: 205 });
    expect(g.front.x).toBe(237);
    // Barcode-Zone wie im Mockup 01: unten links auf der Rückseite, 12 mm vom Rand
    expect(g.barcode).toEqual({ x: 30, y: 176, w: 50, h: 35 });
    expect(g.bandTop).toBeCloseTo(145.1, 5);
    expect(intersects(g.barcode, g.spine)).toBe(false);
  });

  it('meldet unplausible Maße', () => {
    expect(coverDimsIssues({ totalWmm: 460, totalHmm: 241, spineMm: 14, bleedMm: 18 }, quadrat)).toEqual([]);
    expect(coverDimsIssues({ totalWmm: 300, totalHmm: 241, spineMm: 14, bleedMm: 18 }, quadrat)[0]).toMatch(
      /Deckelbreite/,
    );
  });

  it('nimmt eingetragene Maße statt der Schätzung', () => {
    const b = book();
    expect(effectiveCoverDims(b).estimated).toBe(true);
    const dims = { totalWmm: 470.5, totalHmm: 246, spineMm: 16.5, bleedMm: 18 };
    expect(effectiveCoverDims({ ...b, cover: { ...b.cover, dims } })).toEqual({ dims, estimated: false });
  });
});

describe('Cover-Vorschlag', () => {
  it('nimmt für den Streifen kein sehr dunkles Hauptbild, wenn der Eintrag Besseres hat', () => {
    const dark: TripDetail = {
      ...trip,
      entries: trip.entries.map((e) => ({
        ...e,
        media: e.media.map((m, k) => ({ ...m, luma: k === 0 ? 0.05 : 0.5, contrast: 0.25 })),
      })),
    };
    const plan = resolveCover(buildAutoBook({ id: 'coverbuch2', trip: dark }).book, dark);
    expect(plan.thumbs.length).toBeGreaterThanOrEqual(5);
    expect(plan.thumbs.filter((k) => k.endsWith('/bild-1.jpg'))).toEqual([]);
  });

  it('wählt ein Querformat als Titelbild, andere Bilder für den Streifen und Kennzahlen', () => {
    const plan = resolveCover(book(), trip);
    expect(plan.estimated).toBe(true);
    expect(plan.front.media).toBeDefined();
    expect(plan.thumbs.length).toBeGreaterThanOrEqual(5);
    expect(plan.thumbs).not.toContain(plan.front.media);
    expect(new Set(plan.thumbs).size).toBe(plan.thumbs.length);
    expect(plan.front.strip).toHaveLength(plan.thumbs.length);
    expect(plan.front.dpi).toBeGreaterThan(100);
    expect(plan).not.toHaveProperty('kicker');
    expect(plan.travelers).toBe('Erika Muster & Max Beispiel');
    expect(plan.back.stats.map((s) => s.label)).toEqual(['Tage', 'Länder', 'unterwegs']);
    expect(plan.back.stats[2]!.value).toBe('1.234');
    expect(plan.back.text).toBe('Zehn Tage über die Pässe. Mit Zelt, Fähre und viel Regen. Am Ende das Meer.');
  });

  it('setzt den Bildstreifen aus gleich großen Quadraten bis zur Beschnittkante, den Einschlag füllt das Band', () => {
    const plan = resolveCover(book(), trip);
    const g = plan.geometry;
    const strip = plan.front.strip;
    expect(strip.length).toBeGreaterThan(1);
    for (const f of strip) {
      expect(f.w).toBeCloseTo(f.h, 6);
      expect(f.w).toBeCloseTo(strip[0]!.w, 6);
      expect(f.y).toBeCloseTo(strip[0]!.y, 6);
    }
    expect(strip[0]!.x).toBeCloseTo(g.front.x, 6);
    const last = strip.at(-1)!;
    expect(last.x + last.w).toBeCloseTo(g.front.x + g.panel.w, 6);
    const wrap = plan.front.stripWrap!;
    expect(wrap.x).toBeCloseTo(g.front.x + g.panel.w, 6);
    expect(wrap.x + wrap.w).toBeCloseTo(g.sheet.w, 6);
    expect(wrap.y).toBeCloseTo(g.bandTop, 6);
    expect(wrap.y + wrap.h).toBeCloseTo(plan.front.band.y, 6);
  });

  it('zeigt den Rückentext erst ab der Mindestbreite', () => {
    const b = book();
    const wide = { ...b, cover: { ...b.cover, dims: { totalWmm: 460, totalHmm: 241, spineMm: 14, bleedMm: 18 } } };
    expect(resolveCover(wide, trip).spine.show).toBe(true);
    const thin = { ...wide, cover: { ...wide.cover, dims: { ...wide.cover.dims, spineMm: 5, totalWmm: 451 } } };
    expect(resolveCover(thin, trip).spine.show).toBe(false);
    expect(resolveCover({ ...thin, cover: { ...thin.cover, spineMinMm: 4 } }, trip).spine.show).toBe(true);
  });

  it('übernimmt Einstellungen aus dem Buch', () => {
    const b = book();
    const key = `${trip.entries[4]!.id}/bild-2.jpg`;
    const custom: Book = {
      ...b,
      cover: {
        ...b.cover,
        frontMedia: key,
        thumbStrip: false,
        spineText: 'Rücken',
        back: { kind: 'plain', text: 'Eigener Text' },
      },
    };
    const plan = resolveCover(custom, trip);
    expect(plan.front.media).toBe(key);
    expect(plan.thumbs).toEqual([]);
    expect(plan.spine.text).toBe('Rücken');
    expect(plan.back).toMatchObject({ kind: 'plain', text: 'Eigener Text' });
    expect(plan.back.frame.h).toBe(0);
  });

  it('kürzt lange Beschreibungen an Satzgrenzen', () => {
    const long = {
      ...trip,
      descriptionBlocks: [{ type: 'paragraph' as const, inlines: [{ text: 'Ein Satz mit Inhalt. '.repeat(30) }] }],
    };
    const text = suggestBlurb(long, 100);
    expect(text.length).toBeLessThanOrEqual(100);
    expect(text.endsWith('.')).toBe(true);
  });

  it('bleibt mit alten Büchern ohne neue Felder lesbar', () => {
    const b = book();
    const { frontCrop: _c, spineMinMm: _s, ...oldCover } = b.cover;
    expect(migrateBook({ ...b, cover: oldCover }).cover).toEqual(oldCover);
    expect(() =>
      BookSchema.parse({ ...b, cover: { ...b.cover, frontCrop: { zoom: 1.4, offset: { x: 0.1, y: 0 } } } }),
    ).not.toThrow();
  });
});
