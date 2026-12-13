// Phase 3 (PLAN.md 5): Bewertung, Rangliste und Regeln des Auto-Layouts mit synthetischen Daten.

import { describe, expect, it } from 'vitest';
import {
  applyAlternative,
  buildAutoBook,
  entryImages,
  layoutBook,
  pageAlternatives,
  regenerateBook,
  relayoutEntry,
  targetPageCount,
} from './autoBook.ts';
import { BookSchema, type Book, type Page } from './book.ts';
import { getFormat, pageCountIssues, pageSide, pageSizeMm } from './formats.ts';
import { cropLoss, focalMargin, rankMosaics, scoreFrames, type MosaicImage } from './mosaic.ts';
import { imagePlacements } from './placements.ts';
import type { TextBlock } from './text.ts';
import {
  BODY_TEXT,
  columnHeightMm,
  estimateMeasure,
  lineHeightMm,
  metricMeasure,
  type FontMetrics,
} from './textMeasure.ts';
import type { TripDetail, TripEntry } from './trip.ts';
import { entrySpan } from './tripFacts.ts';

const quadrat = getFormat('epubli-quadrat-205');
const size = pageSizeMm(quadrat);
const para = (text: string): TextBlock => ({ type: 'paragraph', inlines: [{ text }] });
const PORTRAIT = { width: 1500, height: 2000 };
const LANDSCAPE = { width: 2000, height: 1500 };
const opts = { area: { x: 0, y: 0, w: 211, h: 211 }, gutterMm: 2, dpiWarn: 150, dpiBad: 100 };

function entry(i: number, media: { width: number; height: number }[], text = 400, date?: string): TripEntry {
  const d = date ?? `2030-06-${String(i * 2 + 1).padStart(2, '0')}`;
  return {
    id: `${d}-e${i}`,
    title: `Etappe ${i + 1}`,
    date: d,
    country: 'Croatia',
    textMd: '',
    blocks: text > 0 ? [para('Wort '.repeat(Math.round(text / 5)).trim() + '.')] : [],
    media: media.map((m, k) => ({ name: `b${k}.jpg`, description: '', focal: { x: 0.5, y: 0.5 }, ...m })),
  };
}

function trip(entries: TripEntry[], travelers: string[] = ['Erika Muster']): TripDetail {
  return {
    id: 'phase3reise',
    title: 'Phase-3-Reise',
    descriptionMd: '',
    descriptionBlocks: [],
    travelers,
    countries: ['Croatia'],
    startDate: entries[0]?.date ?? '2030-06-01',
    endDate: entries.at(-1)?.date ?? '2030-06-01',
    draft: false,
    stats: {},
    route: null,
    entries,
    dataHash: 'x',
    warnings: [],
  };
}

const mixed = (n: number, seed = 0) =>
  Array.from({ length: n }, (_, k) => ((k + seed) % 3 === 1 ? LANDSCAPE : PORTRAIT));

function imageFrames(page: Page) {
  return Object.entries(page.frames ?? {}).filter(([id]) => page.slots[id]?.type === 'image');
}

function checkBook(book: Book, t: TripDetail) {
  expect(BookSchema.parse(book)).toEqual(book);
  expect(pageCountIssues(quadrat, book.pages.length)).toEqual([]);
  expect(new Set(book.pages.map((p) => p.id)).size).toBe(book.pages.length);
  const { problems, placements } = imagePlacements(book, t);
  expect(problems).toEqual([]);
  expect(placements.filter((p) => p.level === 'bad')).toEqual([]);
  for (const p of book.pages) {
    for (const f of Object.values(p.frames ?? {})) {
      expect(f.x).toBeGreaterThanOrEqual(-0.01);
      expect(f.y).toBeGreaterThanOrEqual(-0.01);
      expect(f.x + f.w).toBeLessThanOrEqual(size.w + 0.01);
      expect(f.y + f.h).toBeLessThanOrEqual(size.h + 0.01);
    }
  }
}

describe('Bewertung (scoreFrames)', () => {
  it('bestraft schmale Streifen aus Hochformaten', () => {
    const imgs = [PORTRAIT, PORTRAIT, PORTRAIT];
    const fair = [
      { x: 0, y: 0, w: 69, h: 92 },
      { x: 71, y: 0, w: 69, h: 92 },
      { x: 142, y: 0, w: 69, h: 92 },
    ];
    const strips = [
      { x: 0, y: 0, w: 150, h: 92 },
      { x: 152, y: 0, w: 29, h: 92 },
      { x: 183, y: 0, w: 28, h: 92 },
    ];
    const o = { ...opts, area: { x: 0, y: 0, w: 211, h: 92 }, minSideMm: 40 };
    expect(scoreFrames(imgs, strips, o).score).toBeGreaterThan(scoreFrames(imgs, fair, o).score + 1);
  });

  it('bestraft einen Fokuspunkt am Rand des Ausschnitts', () => {
    const face = { ...LANDSCAPE, focal: { x: 0.01, y: 0.5 } };
    const centred = { ...LANDSCAPE, focal: { x: 0.5, y: 0.5 } };
    const frame = [{ x: 0, y: 0, w: 60, h: 120 }];
    expect(focalMargin(face, frame[0]!).x).toBeLessThan(0.1);
    expect(scoreFrames([face], frame, opts).score).toBeGreaterThan(scoreFrames([centred], frame, opts).score);
  });

  it('will das Hauptbild im größten Rahmen', () => {
    const imgs: MosaicImage[] = [LANDSCAPE, { ...LANDSCAPE, hero: true }];
    const frames = [
      { x: 0, y: 0, w: 211, h: 140 },
      { x: 0, y: 142, w: 100, h: 69 },
    ];
    const swapped = [frames[1]!, frames[0]!];
    expect(scoreFrames(imgs, frames, opts).score).toBeGreaterThan(scoreFrames(imgs, swapped, opts).score);
  });

  it('meidet Auflösung unter dpiBad', () => {
    const tiny = { width: 400, height: 300 };
    expect(scoreFrames([tiny], [{ x: 0, y: 0, w: 211, h: 158 }], opts).score).toBeGreaterThan(100);
  });
});

describe('Rangliste (rankMosaics)', () => {
  it('liefert verschiedene Aufteilungen, beste zuerst', () => {
    const ranked = rankMosaics(mixed(4), opts, 6);
    expect(ranked.length).toBeGreaterThan(3);
    expect(new Set(ranked.map((r) => r.signature)).size).toBe(ranked.length);
    for (let i = 1; i < ranked.length; i++) expect(ranked[i]!.score).toBeGreaterThanOrEqual(ranked[i - 1]!.score);
  });

  it('setzt kein Bild als schmalen Streifen', () => {
    for (const n of [3, 4, 5, 6]) {
      const best = rankMosaics(mixed(n, n), { ...opts, minSideMm: 45 }, 1)[0]!;
      for (const f of best.frames) {
        expect(Math.min(f.w, f.h), `n=${n}`).toBeGreaterThanOrEqual(40);
        expect(Math.max(f.w / f.h, f.h / f.w), `n=${n}`).toBeLessThan(2.6);
      }
    }
  });

  it('legt das Hauptbild in den größten Rahmen', () => {
    const imgs: MosaicImage[] = [LANDSCAPE, LANDSCAPE, { ...PORTRAIT, hero: true }, LANDSCAPE];
    const best = rankMosaics(imgs, opts, 1)[0]!;
    const areas = best.frames.map((f) => f.w * f.h);
    expect(areas[2]).toBeGreaterThanOrEqual(Math.max(...areas) * 0.97);
  });

  it('rastet Kanten auf das 12er-Raster der Fläche ein', () => {
    const best = rankMosaics(mixed(3), opts, 1)[0]!;
    const unit = (211 + 2) / 12;
    for (const f of best.frames) {
      const k = f.x / unit;
      expect(Math.abs(k - Math.round(k))).toBeLessThan(0.01);
    }
  });

  it('wechselt bei gleicher Vorseite die Aufteilung', () => {
    const first = rankMosaics(mixed(4), opts, 1)[0]!;
    const next = rankMosaics(mixed(4), { ...opts, avoidSignatures: [first.signature] }, 1)[0]!;
    expect(next.signature).not.toBe(first.signature);
  });
});

describe('Textmessung', () => {
  const blocks = [para('Wort '.repeat(300).trim())];

  it('misst zweispaltig etwa die halbe Höhe', () => {
    const one = estimateMeasure(blocks, 80, BODY_TEXT);
    const two = columnHeightMm(estimateMeasure, blocks, 80, 2);
    expect(two).toBeLessThan(one * 0.6 + 2 * lineHeightMm(BODY_TEXT));
    expect(two).toBeGreaterThan(one * 0.45);
  });

  it('misst mit Schriftbreiten (metricMeasure) monoton in der Breite', () => {
    const font: FontMetrics = { unitsPerEm: 1000, advances: { 32: 250 }, defaultAdvance: 520 };
    const m = metricMeasure({ regular: font });
    const narrow = m(blocks, 50, BODY_TEXT);
    const wide = m(blocks, 100, BODY_TEXT);
    expect(narrow).toBeGreaterThan(wide * 1.8);
    expect(m([para('kurz')], 80, BODY_TEXT)).toBeCloseTo(lineHeightMm(BODY_TEXT));
  });
});

describe('Datumsbereich', () => {
  it('reicht bis zum nächsten Eintrag (1–2 Tage), sonst endDate oder ein Tag', () => {
    const t = trip([
      entry(0, [], 0, '2030-06-01'),
      entry(1, [], 0, '2030-06-03'),
      entry(2, [], 0, '2030-06-09'),
      { ...entry(3, [], 0, '2030-06-10'), endDate: '2030-06-12' },
    ]);
    expect(entrySpan(t, t.entries[0]!)).toEqual({ start: '2030-06-01', end: '2030-06-03' });
    expect(entrySpan(t, t.entries[1]!)).toEqual({ start: '2030-06-03', end: '2030-06-03' });
    expect(entrySpan(t, t.entries[3]!)).toEqual({ start: '2030-06-10', end: '2030-06-12' });
  });
});

describe('Auto-Layout (layoutBook)', () => {
  const base = () =>
    trip([entry(0, mixed(7)), entry(1, mixed(5, 1), 2500), entry(2, mixed(9, 2), 150), entry(3, mixed(4))]);

  it('erzeugt ein gültiges Buch: alle Bilder, Vielfaches von 4, Schluss mit Bild', () => {
    const t = base();
    const { book, report } = buildAutoBook({ id: 'phase3abc', trip: t, now: new Date(0) });
    checkBook(book, t);
    expect(report.placedImages).toBe(25);
    const closing = book.pages.at(-1)!;
    expect(closing.layoutId).toBe('auto-closing');
    expect(closing.slots.image?.type).toBe('image');
  });

  it('setzt kurzen Text eng über das Mosaik (kein Weißraum)', () => {
    const t = trip([entry(0, mixed(6), 150)]);
    const { book } = buildAutoBook({ id: 'phase3abc', trip: t });
    const opener = book.pages.find((p) => p.layoutId === 'auto-day')!;
    const text = opener.frames!.text!;
    const top = Math.min(...imageFrames(opener).map(([, f]) => f.y));
    expect(text.h).toBeLessThan(20);
    expect(top - (text.y + text.h)).toBeLessThan(12);
  });

  it('lässt ausgeschlossene Einträge und Bilder weg und respektiert das Hauptbild', () => {
    const t = base();
    const draft = buildAutoBook({ id: 'phase3abc', trip: t }).book;
    const e0 = t.entries[0]!.id;
    const e1 = t.entries[1]!.id;
    draft.entries[e0] = { ...draft.entries[e0]!, excludedMedia: ['b0.jpg', `${e0}/b1.jpg`], heroMedia: 'b4.jpg' };
    draft.entries[e1] = { ...draft.entries[e1]!, included: false };
    const { book } = layoutBook(draft, t);
    checkBook(book, t);
    const used = new Set(
      book.pages.flatMap((p) => Object.values(p.slots).flatMap((s) => (s.type === 'image' ? [s.media] : []))),
    );
    expect(used.has(`${e0}/b0.jpg`)).toBe(false);
    expect(used.has(`${e0}/b1.jpg`)).toBe(false);
    expect(book.pages.some((p) => p.entryId === e1)).toBe(false);
    // Hauptbild im größten Rahmen seiner Seite
    const heroPage = book.pages.find((p) =>
      Object.values(p.slots).some((s) => s.type === 'image' && s.media === `${e0}/b4.jpg`),
    )!;
    const frames = imageFrames(heroPage);
    const heroId = Object.entries(heroPage.slots).find(([, s]) => s.type === 'image' && s.media === `${e0}/b4.jpg`)![0];
    const area = (id: string) => heroPage.frames![id]!.w * heroPage.frames![id]!.h;
    expect(area(heroId)).toBeGreaterThanOrEqual(Math.max(...frames.map(([id]) => area(id))) * 0.97);
    expect(entryImages(book, t.entries[0]!).find((m) => m.hero)?.name).toBe('b4.jpg');
  });

  it('steuert Bilder je Seite über das Gewicht', () => {
    const t = trip([entry(0, mixed(12), 200), entry(1, mixed(12, 1), 200)]);
    const draft = buildAutoBook({ id: 'phase3abc', trip: t }).book;
    const count = (b: Book, id: string) => b.pages.filter((p) => p.entryId === id).length;
    const id = t.entries[0]!.id;
    const compact = layoutBook(
      { ...draft, entries: { ...draft.entries, [id]: { ...draft.entries[id]!, weight: 'compact' } } },
      t,
    ).book;
    const generous = layoutBook(
      { ...draft, entries: { ...draft.entries, [id]: { ...draft.entries[id]!, weight: 'generous' } } },
      t,
    ).book;
    expect(count(generous, id)).toBeGreaterThan(count(compact, id));
  });

  it('kommt mit null Bildern, 25 Bildern und sehr langem Text zurecht', () => {
    const t = trip([entry(0, [], 300), entry(1, mixed(25), 300), entry(2, mixed(3), 14000)]);
    const { book, report } = buildAutoBook({ id: 'phase3abc', trip: t });
    checkBook(book, t);
    expect(report.placedImages).toBe(28);
    expect(book.pages.filter((p) => p.layoutId === 'auto-text').length).toBeGreaterThanOrEqual(2);
    // Eintrag ohne Bilder: nur Auftakt mit Text
    expect(book.pages.filter((p) => p.entryId === t.entries[0]!.id)).toHaveLength(1);
  }, 60_000);

  it('füllt bis zur Mindestseitenzahl mit einer Momente-Seite und Leerseiten', () => {
    const t = trip([entry(0, mixed(3)), entry(1, mixed(3, 1)), entry(2, mixed(3, 2))]);
    const { book } = buildAutoBook({ id: 'phase3abc', trip: t });
    checkBook(book, t);
    expect(book.pages).toHaveLength(36);
    expect(book.pages.filter((p) => p.layoutId === 'auto-moments')).toHaveLength(1);
  });

  it('lässt am Bund keinen weißen Steg: Bildseiten laufen auf beiden Seiten bis in den Bund', () => {
    const t = trip([entry(0, mixed(20)), entry(1, mixed(14, 1))]);
    const { book } = buildAutoBook({ id: 'phase3abc', trip: t });
    let checked = 0;
    book.pages.forEach((page, i) => {
      const frames = imageFrames(page);
      if (page.layoutId !== 'auto-photos' || frames.length === 0) return;
      // Abstand der Bilder zum Bund (in Koordinaten der jeweiligen Seite)
      const gap = Math.min(...frames.map(([, f]) => (pageSide(i) === 'right' ? f.x : size.w - f.x - f.w)));
      // entweder randabfallend am Bund oder ein Einzelbild mit Rand rundum (Satzspiegel)
      expect(gap <= 0.01 || (frames.length === 1 && gap > 15), `Seite ${i + 1}: ${gap} mm`).toBe(true);
      checked++;
    });
    expect(checked).toBeGreaterThan(4);
  });

  it('setzt eine Reisende-Seite nur mit Profilbildern', () => {
    const t = trip([entry(0, mixed(4))], ['Erika Muster', 'Max Probe']);
    const without = buildAutoBook({ id: 'phase3abc', trip: t }).book;
    expect(without.pages.some((p) => p.kind === 'travelers')).toBe(false);
    const withAvatars = buildAutoBook({
      id: 'phase3abc',
      trip: t,
      avatars: { 'Erika Muster': 'reisende-erika-muster.jpg' },
      assets: { map: { left: 'l.svg', right: 'r.svg' } },
    }).book;
    expect(withAvatars.pages.map((p) => p.kind).slice(0, 5)).toEqual(['title', 'travelers', 'stats', 'map', 'map']);
    expect(withAvatars.travelers[0]!.avatarAsset).toBe('reisende-erika-muster.jpg');
    // Karte liegt auf einer Doppelseite (links gerade Seitenzahl)
    const mapAt = withAvatars.pages.findIndex((p) => p.kind === 'map');
    expect(pageSide(mapAt)).toBe('left');
  });
});

describe('Editor-Schnittstellen', { timeout: 30_000 }, () => {
  const t = trip([0, 1, 2, 3, 4, 5].map((i) => entry(i, mixed(20, i))));
  const proposal = () => buildAutoBook({ id: 'phase3abc', trip: t }).book;

  it('setzt nur die Seiten eines Eintrags neu und hält die Seitenzahl gültig', () => {
    const book = proposal();
    const id = t.entries[1]!.id;
    const before = book.pages.filter((p) => p.entryId !== id);
    const changed: Book = { ...book, entries: { ...book.entries, [id]: { ...book.entries[id]!, weight: 'generous' } } };
    const next = relayoutEntry(changed, t, id);
    checkBook(next, t);
    expect(next.pages.filter((p) => p.entryId === id).length).toBeGreaterThan(
      book.pages.filter((p) => p.entryId === id).length,
    );
    // Seiten anderer Einträge bleiben erhalten (bis auf Spiegelung), IDs bleiben stabil
    for (const p of before.filter((p) => p.kind === 'entry')) {
      const q = next.pages.find((x) => x.id === p.id)!;
      expect(q.entryId).toBe(p.entryId);
      expect(Object.keys(q.slots)).toEqual(Object.keys(p.slots));
    }
  });

  it('nimmt Einträge heraus und wieder hinein', () => {
    const book = proposal();
    const id = t.entries[2]!.id;
    const out = relayoutEntry(
      { ...book, entries: { ...book.entries, [id]: { ...book.entries[id]!, included: false } } },
      t,
      id,
    );
    checkBook(out, t);
    expect(out.pages.some((p) => p.entryId === id)).toBe(false);
    const back = relayoutEntry(
      { ...out, entries: { ...out.entries, [id]: { ...out.entries[id]!, included: true } } },
      t,
      id,
    );
    checkBook(back, t);
    const order = back.pages.flatMap((p) => (p.entryId && p.kind === 'entry' ? [p.entryId] : []));
    expect([...new Set(order)]).toEqual(t.entries.map((e) => e.id));
  });

  it('bietet Alternativen für Bildseiten an und übernimmt eine', () => {
    const book = proposal();
    const page = book.pages.find((p) => p.layoutId === 'auto-photos' && imageFrames(p).length >= 3)!;
    const alts = pageAlternatives(book, t, page.id);
    expect(alts.length).toBeGreaterThan(2);
    expect(alts[0]!.rank).toBe(0);
    expect(new Set(alts.map((a) => a.signature)).size).toBe(alts.length);
    const applied = applyAlternative(book, page.id, alts[2]!);
    const q = applied.pages.find((p) => p.id === page.id)!;
    expect(q.manual).toBe(true);
    expect(q.frames).toMatchObject(alts[2]!.frames);
    checkBook(applied, t);
    expect(pageAlternatives(book, t, book.pages[0]!.id)).toEqual([]);
  });

  it('„Neu generieren“ verwirft alle Anpassungen', () => {
    const book = proposal();
    const id = t.entries[0]!.id;
    const edited: Book = {
      ...book,
      title: 'Eigener Titel',
      entries: { ...book.entries, [id]: { ...book.entries[id]!, weight: 'compact', excludedMedia: ['b1.jpg'] } },
      media: { [`${id}/b0.jpg`]: { focal: { x: 0.1, y: 0.1 } } },
      pages: book.pages.map((p) => ({ ...p, manual: true })),
    };
    const { book: fresh } = regenerateBook(edited, t);
    expect(fresh.title).toBe('Eigener Titel');
    expect(fresh.entries[id]).toEqual({ included: true, reviewed: false, weight: 'normal', excludedMedia: [] });
    expect(fresh.media).toEqual({});
    expect(fresh.pages.every((p) => !p.manual)).toBe(true);
    expect(fresh.pages.length).toBe(targetPageCount(quadrat, fresh.pages.length));
  });

  it('nutzt den Fokuspunkt aus dem Buch', () => {
    const book = proposal();
    const key = `${t.entries[0]!.id}/b0.jpg`;
    const withFocal = { ...book, media: { [key]: { focal: { x: 0.9, y: 0.2 } } } };
    expect(entryImages(withFocal, t.entries[0]!)[0]!.focal).toEqual({ x: 0.9, y: 0.2 });
    expect(cropLoss(PORTRAIT, { w: 3, h: 4 })).toBeCloseTo(0);
  });
});
