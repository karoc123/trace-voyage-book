import { describe, expect, it } from 'vitest';
import { altName, altNames, overviewSections, reviewProgress, spreadIndexOf, spreadsOf } from './overview.ts';
import { testBook, testTrip } from './testTrip.ts';

describe('Übersicht', { timeout: 30_000 }, () => {
  it('teilt Seiten in Doppelseiten: Seite 1 rechts allein, dann Paare', () => {
    expect(spreadsOf(5)).toEqual([
      [null, 0],
      [1, 2],
      [3, 4],
    ]);
    expect(spreadsOf(4).at(-1)).toEqual([3, null]);
    expect([0, 1, 2, 3, 4].map(spreadIndexOf)).toEqual([0, 1, 1, 2, 2]);
  });

  it('ordnet jede Doppelseite genau einem Abschnitt zu, Einträge in Reise-Reihenfolge', () => {
    const book = testBook();
    const sections = overviewSections(book, testTrip);
    const all = sections.flatMap((s) => s.spreads).sort((a, b) => a - b);
    expect(all).toEqual(spreadsOf(book.pages.length).map((_, i) => i));
    const entries = sections.filter((s) => s.kind === 'entry').map((s) => s.entry.id);
    expect(entries).toEqual(testTrip.entries.map((e) => e.id));
    expect(sections[0]!.kind).toBe('front');
  });

  it('zählt geprüfte Einträge und springt zum nächsten ungeprüften', () => {
    const book = structuredClone(testBook());
    const [a, b, c] = testTrip.entries.map((e) => e.id);
    book.entries[a!]!.reviewed = true;
    expect(reviewProgress(book, testTrip)).toMatchObject({ reviewed: 1, total: 4, nextEntryId: b });
    expect(reviewProgress(book, testTrip, b).nextEntryId).toBe(c);
    book.entries[c!]!.included = false;
    expect(reviewProgress(book, testTrip).total).toBe(3);
  });

  it('benennt Layout-Alternativen nach ihren Rahmen', () => {
    const f = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
    expect(altName({ a: f(0, 0, 100, 100) })).toBe('Ein Bild');
    expect(altName({ a: f(0, 0, 60, 100), b: f(62, 0, 38, 49), c: f(62, 51, 38, 49) })).toBe('Groß links · 3');
    expect(altName({ a: f(0, 0, 100, 60), b: f(0, 62, 49, 38), c: f(51, 62, 49, 38) })).toBe('Groß oben · 3');
    expect(altName({ a: f(0, 0, 49, 49), b: f(51, 0, 49, 49), c: f(0, 51, 49, 49), d: f(51, 51, 49, 49) })).toBe(
      'Raster · 4',
    );
    const one = { frames: { a: f(0, 0, 10, 10) } };
    expect(altNames([one, one, { frames: {} }])).toEqual(['Ein Bild (1)', 'Ein Bild (2)', 'Ein Bild (3)']);
  });
});
