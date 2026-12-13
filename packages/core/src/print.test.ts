import { describe, expect, it } from 'vitest';
import { BookSchema } from './book.ts';
import { buildDemoBook, chunkSizes, DEMO_PAGE_COUNT } from './demoBook.ts';
import { emojiToHex, hexToEmoji, splitEmoji } from './emoji.ts';
import { FORMAT_PRESETS, getFormat, pageCountIssues, pageSide, pageSizeMm, pageSizePt } from './formats.ts';
import { dpiLevel, fitImage } from './imageFit.ts';
import { contentBoxMm, getLayout, imageFitFrameMm, LAYOUTS, slotFrameMm } from './layouts.ts';
import { imagePlacements } from './placements.ts';
import { blockLength, splitTextParts } from './textParts.ts';
import { inlinesToText, type TextBlock } from './text.ts';
import type { TripDetail, TripEntry } from './trip.ts';

const quadrat = getFormat('epubli-quadrat-205');

describe('Format-Presets', () => {
  it('liefern die epubli-Seitenmaße inklusive Beschnitt', () => {
    expect(pageSizeMm(quadrat)).toEqual({ w: 211, h: 211 });
    expect(pageSizePt(quadrat)).toEqual({ w: 598.11, h: 598.11 });
    expect(pageSizeMm(getFormat('epubli-bildband-300x294'))).toEqual({ w: 306, h: 300 });
  });

  it('haben einen Standard-Papiertyp aus ihrer Papierliste', () => {
    for (const f of Object.values(FORMAT_PRESETS)) {
      expect(f.papers.map((p) => p.id)).toContain(f.defaultPaper);
    }
  });

  it('prüfen die Seitenzahl', () => {
    expect(pageCountIssues(quadrat, 40)).toEqual([]);
    expect(pageCountIssues(quadrat, 34)).toEqual(['too-few', 'not-multiple']);
    expect(pageCountIssues(quadrat, 446)).toEqual(['not-multiple', 'too-many']);
  });

  it('legt Seite 1 nach rechts', () => {
    expect([0, 1, 2, 3].map(pageSide)).toEqual(['right', 'left', 'right', 'left']);
  });
});

describe('Layouts', () => {
  it('spiegeln Spalten auf linken Seiten (Spalte 0 am Bund)', () => {
    const slot = { id: 'a', kind: 'image' as const, grid: { col: 0, row: 0, cols: 6, rows: 12 } };
    const right = slotFrameMm(quadrat, slot, 'right');
    const left = slotFrameMm(quadrat, slot, 'left');
    expect(right.x).toBeCloseTo(3 + 18); // Beschnitt + Bundsteg
    expect(left.x + left.w).toBeCloseTo(211 - 3 - 18);
    expect(right.w).toBeCloseTo(left.w);
  });

  it('ziehen randabfallende Kanten bis an den Beschnitt', () => {
    const full = slotFrameMm(quadrat, getLayout('image-bleed-full')!.slots[0]!, 'left');
    expect(full).toEqual({ x: 0, y: 0, w: 211, h: 211 });
    const top = slotFrameMm(quadrat, getLayout('image-bleed-top')!.slots[0]!, 'right');
    expect(top.x).toBe(0);
    expect(top.y).toBe(0);
    expect(top.w).toBe(211);
    expect(top.h).toBeLessThan(211);
  });

  it('halten alle Slots im Satzspiegel oder an Beschnittkanten', () => {
    for (const layout of LAYOUTS.values()) {
      for (const slot of layout.slots) {
        for (const side of ['left', 'right'] as const) {
          const f = slotFrameMm(quadrat, slot, side);
          const box = contentBoxMm(quadrat, side);
          expect(f.x).toBeGreaterThanOrEqual(slot.bleed?.length ? 0 : box.x - 1e-9);
          expect(f.x + f.w).toBeLessThanOrEqual(slot.bleed?.length ? 211 : box.x + box.w + 1e-9);
        }
      }
    }
  });

  it('passen Panoramen auf die Doppelseite mit gemeinsamem Bund', () => {
    const left = imageFitFrameMm(quadrat, getLayout('panorama-left')!.slots[0]!, 'left');
    const right = imageFitFrameMm(quadrat, getLayout('panorama-right')!.slots[0]!, 'right');
    expect(left).toEqual({ x: 0, y: 0, w: 416, h: 211 });
    // Bund: links bei 3 + 205 = 208 mm, rechts bei 3 mm in Seitenkoordinaten → Versatz 205 mm.
    expect(right.x).toBe(-205);
  });
});

describe('fitImage', () => {
  it('füllt den Rahmen und zentriert den Fokuspunkt', () => {
    const fit = fitImage({
      frame: { w: 100, h: 100 },
      image: { width: 2000, height: 1000 },
      focal: { x: 0.5, y: 0.5 },
    });
    expect(fit.h).toBeCloseTo(100);
    expect(fit.w).toBeCloseTo(200);
    expect(fit.x).toBeCloseTo(-50);
    expect(fit.y).toBeCloseTo(0);
    expect(fit.dpi).toBeCloseTo(254);
  });

  it('lässt keine Ränder frei, auch bei Fokus am Bildrand', () => {
    const fit = fitImage({ frame: { w: 100, h: 100 }, image: { width: 2000, height: 1000 }, focal: { x: 0, y: 0 } });
    expect(fit.x).toBe(0);
    const right = fitImage({ frame: { w: 100, h: 100 }, image: { width: 2000, height: 1000 }, focal: { x: 1, y: 1 } });
    expect(right.x).toBeCloseTo(-100);
  });

  it('rechnet die Druckauflösung der Fixture-Formate wie im Plan (2.2)', () => {
    // Querformat 1440 px auf volle Breite 205 mm → ca. 178 dpi (Plan: ca. 173 dpi inkl. Beschnitt).
    const wide = fitImage({ frame: { w: 211, h: 100 }, image: { width: 1440, height: 810 } });
    expect(Math.round(wide.dpi)).toBe(173);
    expect(dpiLevel(wide.dpi, quadrat)).toBe('ok');
    expect(dpiLevel(120, quadrat)).toBe('warn');
    expect(dpiLevel(97, quadrat)).toBe('bad');
  });
});

const para = (text: string): TextBlock => ({ type: 'paragraph', inlines: [{ text }] });

describe('splitTextParts', () => {
  it('trennt an Blockgrenzen', () => {
    const parts = splitTextParts([para('a'.repeat(50)), para('b'.repeat(50)), para('c'.repeat(50))], [110, 1000]);
    expect(parts.map((p) => p.length)).toEqual([2, 1]);
  });

  it('teilt lange Absätze am Satzende', () => {
    const sentence = 'Das ist ein Satz mit einigen Wörtern. ';
    const parts = splitTextParts([para(sentence.repeat(40).trim())], [400, 600]);
    expect(parts.length).toBeGreaterThan(2);
    for (const part of parts) {
      const text = part.map((b) => (b.type === 'list' ? '' : inlinesToText(b.inlines))).join('');
      expect(text.length).toBeLessThanOrEqual(600);
    }
    const first = parts[0]![0];
    expect(first?.type === 'paragraph' ? inlinesToText(first.inlines) : '').toMatch(/Wörtern\.$/);
    const total = parts.flat().reduce((n, b) => n + blockLength(b), 0);
    expect(total).toBeGreaterThan(sentence.length * 40 - 100);
  });

  it('liefert für leeren Text einen leeren Abschnitt', () => {
    expect(splitTextParts([], [100])).toEqual([[]]);
  });
});

describe('Emoji', () => {
  it('zerlegt Wetterangaben in Text und Emoji', () => {
    expect(splitEmoji('☀️ 21 °C')).toEqual([
      { type: 'emoji', text: '☀️' },
      { type: 'text', text: ' 21 °C' },
    ]);
    expect(splitEmoji('🌧 12 °C')[0]).toEqual({ type: 'emoji', text: '🌧' });
    expect(splitEmoji('© 2025 – Grad°')).toEqual([{ type: 'text', text: '© 2025 – Grad°' }]);
    expect(splitEmoji('Flagge 🇭🇷!').map((r) => r.type)).toEqual(['text', 'emoji', 'text']);
  });

  it('kodiert Emoji als Hex und zurück, aber nur gültige', () => {
    expect(emojiToHex('☀️')).toBe('2600-fe0f');
    expect(hexToEmoji('2600-fe0f')).toBe('☀️');
    expect(hexToEmoji('41')).toBeNull();
    expect(hexToEmoji('../x')).toBeNull();
  });
});

function fakeEntry(i: number, images: number, textLength = 400): TripEntry {
  const id = `2025-01-${String(i + 1).padStart(2, '0')}-e${i}`;
  return {
    id,
    title: `Eintrag ${i}`,
    date: `2025-01-${String(i + 1).padStart(2, '0')}`,
    textMd: '',
    blocks: [para('Wort '.repeat(textLength / 5).trim() + '.')],
    media: Array.from({ length: images }, (_, k) => ({
      name: `img-${k}.jpg`,
      description: '',
      width: k % 3 === 1 ? 1440 : 810,
      height: k % 3 === 1 ? 810 : 1440,
      focal: { x: 0.5, y: 0.5 },
    })),
  };
}

function fakeTrip(imageCounts: number[]): TripDetail {
  return {
    id: 'testreise',
    title: 'Testreise',
    descriptionMd: '',
    descriptionBlocks: [],
    travelers: ['Erika Muster'],
    countries: [],
    draft: false,
    stats: {},
    route: null,
    entries: imageCounts.map((n, i) => fakeEntry(i, n, i === 1 ? 5000 : 400)),
    dataHash: 'x',
    warnings: [],
  };
}

describe('buildDemoBook', () => {
  it('teilt Bilder ohne Einzelreste auf', () => {
    expect(chunkSizes(0)).toEqual([]);
    expect(chunkSizes(5)).toEqual([2, 3]);
    expect(chunkSizes(7)).toEqual([3, 4]);
    expect(chunkSizes(23)).toEqual([6, 6, 6, 2, 3]);
  });

  it('erzeugt genau 40 gültige Seiten mit Titel vorn und Schlussseite hinten', () => {
    for (const counts of [[4, 0, 7, 1, 25, 4, 12], [], [60, 60, 60]]) {
      const book = buildDemoBook({ id: 'demo40abc', trip: fakeTrip(counts), now: new Date(0) });
      expect(BookSchema.parse(book)).toEqual(book);
      expect(book.pages).toHaveLength(DEMO_PAGE_COUNT);
      expect(book.pages[0]!.kind).toBe('title');
      expect(book.pages.at(-1)!.kind).toBe('closing');
      expect(new Set(book.pages.map((p) => p.id)).size).toBe(DEMO_PAGE_COUNT);
      book.pages.forEach((p, i) => {
        expect(getLayout(p.layoutId), p.layoutId).toBeDefined();
        if (p.layoutId === 'panorama-left') {
          expect(pageSide(i)).toBe('left');
          expect(book.pages[i + 1]!.layoutId).toBe('panorama-right');
        }
      });
    }
  });

  it('nutzt verschiedene Seitentypen und eine zweispaltige Textseite für lange Texte', () => {
    const trip = fakeTrip([4, 3, 7, 1, 25, 4, 12]);
    const book = buildDemoBook({ id: 'demo40abc', trip });
    const layouts = new Set(book.pages.map((p) => p.layoutId));
    for (const id of ['title-image', 'entry-text-1', 'entry-text-2', 'text-2col', 'mosaic-6', 'panorama-left']) {
      expect(layouts, id).toContain(id);
    }
    const { placements, problems } = imagePlacements(book, trip);
    expect(problems).toEqual([]);
    expect(placements.length).toBeGreaterThan(30);
  });
});
