import { describe, expect, it } from 'vitest';
import { buildAutoBook } from './autoBook.ts';
import type { Book } from './book.ts';
import { estimateCoverDims } from './cover.ts';
import { getFormat } from './formats.ts';
import { blocks, isBlocking, preflight } from './preflight.ts';
import type { TripDetail, TripEntry } from './trip.ts';

// Synthetische Reise (keine echten Daten).
function entry(i: number, px = 4000): TripEntry {
  const date = `2031-07-${String(i + 1).padStart(2, '0')}`;
  return {
    id: `${date}-tag-${i + 1}`,
    title: `Tag ${i + 1}`,
    date,
    country: 'Italy',
    location: { lat: 44 + i * 0.1, lon: 11 + i * 0.1 },
    textMd: 'Kurzer Text.',
    blocks: [{ type: 'paragraph', inlines: [{ text: 'Kurzer Text.' }] }],
    media: Array.from({ length: 4 }, (_, k) => ({
      name: `bild-${k + 1}.jpg`,
      description: '',
      width: px,
      height: Math.round(px * 0.75),
      focal: { x: 0.5, y: 0.5 },
    })),
  };
}

function tripOf(px = 4000): TripDetail {
  return {
    id: 'preflightreise',
    title: 'Preflightreise',
    descriptionMd: '',
    descriptionBlocks: [],
    travelers: ['Erika Muster'],
    countries: ['Italy'],
    startDate: '2031-07-01',
    endDate: '2031-07-12',
    draft: false,
    stats: { distanceKm: 800 },
    route: null,
    entries: Array.from({ length: 12 }, (_, i) => entry(i, px)),
    dataHash: 'hash-1',
    warnings: [],
  };
}

const trip = tripOf();
const MAP = { map: { left: 'karte-links.svg', right: 'karte-rechts.svg' } };
const fresh = (): Book => buildAutoBook({ id: 'preflightbuch', trip, assets: MAP }).book;

/** Buch mit eingetragenen (passenden) Umschlagmaßen und geprüften Einträgen. */
function ready(): Book {
  const b = fresh();
  const format = getFormat(b.formatId);
  const est = estimateCoverDims(format, b.pages.length, b.paper);
  for (const e of Object.values(b.entries)) e.reviewed = true;
  b.cover.dims = { ...est, pages: b.pages.length, paper: b.paper };
  return b;
}

const codes = (b: Book, t: TripDetail = trip, overflow?: number[]) =>
  preflight({ book: b, trip: t, ...(overflow ? { textOverflowPages: overflow } : {}) }).map((i) => i.code);

describe('preflight', () => {
  it('meldet für ein frisch generiertes Buch nur Umschlagmaße und ungeprüfte Einträge', () => {
    const items = preflight({ book: fresh(), trip });
    expect(items.map((i) => i.code).sort()).toEqual(['cover-estimated', 'unreviewed']);
    expect(blocks(items, 'interior')).toBe(false);
    expect(blocks(items, 'cover')).toBe(true);
    // Fehler zuerst
    expect(items[0]!.level).toBe('error');
  });

  it('ist für ein fertiges Buch leer', () => {
    expect(codes(ready())).toEqual([]);
  });

  it('sperrt bei falscher Seitenzahl den Innenteil', () => {
    const b = ready();
    b.pages.splice(5, 1);
    const items = preflight({ book: b, trip });
    expect(items.map((i) => i.code)).toContain('page-count');
    expect(items.map((i) => i.code)).toContain('cover-mismatch');
    expect(blocks(items, 'interior')).toBe(true);
    expect(blocks(items, 'cover')).toBe(true);
    expect(items.find((i) => i.code === 'page-count')!.target).toEqual({ kind: 'overview' });
  });

  it('meldet Umschlagmaße für anderes Papier und unbekannte Seitenzahl', () => {
    const b = ready();
    b.cover.dims!.paper = '90g';
    expect(codes(b)).toContain('cover-mismatch');
    const c = ready();
    delete c.cover.dims!.pages;
    expect(codes(c)).toEqual(['cover-unknown-pages']);
  });

  it('verlangt eine Bestätigung für Bilder unter dpiBad und warnt für dpiWarn', () => {
    const low = tripOf(400);
    const b = buildAutoBook({ id: 'preflightdpi', trip: low }).book;
    const items = preflight({ book: b, trip: low });
    const bad = items.filter((i) => i.code === 'dpi-bad');
    expect(bad.length).toBeGreaterThan(0);
    expect(bad[0]!.target).toMatchObject({ kind: 'page' });
    expect(
      blocks(
        items.filter((i) => i.code === 'dpi-bad'),
        'interior',
      ),
    ).toBe(true);
    const confirmed = new Set(bad.map((i) => i.id));
    expect(bad.every((i) => !isBlocking(i, confirmed))).toBe(true);
  });

  it('übernimmt gemessenen Textüberlauf als zu bestätigenden Befund', () => {
    const items = preflight({ book: ready(), trip, textOverflowPages: [3] });
    expect(items).toEqual([
      expect.objectContaining({ code: 'text-overflow', level: 'confirm', target: { kind: 'page', pageIndex: 2 } }),
    ]);
  });

  it('weist auf eine gekürzte Kartenlegende hin, ohne den Export zu sperren', () => {
    const b = ready();
    expect(preflight({ book: b, trip, mapLegendHidden: 0 })).toEqual([]);
    const items = preflight({ book: b, trip, mapLegendHidden: 12 });
    const map = b.pages.findIndex((p) => p.kind === 'map');
    expect(map).toBeGreaterThan(0);
    expect(items).toEqual([
      expect.objectContaining({ code: 'map-legend', level: 'warn', target: { kind: 'page', pageIndex: map } }),
    ]);
    expect(items[0]!.message).toContain('… und 12 weitere');
    expect(blocks(items, 'interior')).toBe(false);
  });

  it('erkennt eine zerrissene Karten-Doppelseite nach dem Verschieben', () => {
    const b = ready();
    const left = b.pages.findIndex(
      (p) => p.layoutId === 'auto-map' && p.slots.map?.type === 'map' && /links/.test(p.slots.map.asset),
    );
    expect(left).toBeGreaterThan(0);
    expect(codes(b)).not.toContain('spread-split');
    const [moved] = b.pages.splice(left, 1);
    b.pages.splice(left + 2, 0, moved!);
    const items = preflight({ book: b, trip });
    expect(items.some((i) => i.code === 'spread-split' && i.level === 'error')).toBe(true);
    expect(blocks(items, 'interior')).toBe(true);
  });

  it('warnt bei geänderten Reisedaten und ungeprüften Einträgen mit Sprungziel', () => {
    const b = ready();
    const changed = { ...trip, dataHash: 'hash-2' };
    const items = preflight({ book: b, trip: changed });
    expect(items.map((i) => i.code)).toEqual(['data-changed']);
    expect(items[0]!.target).toEqual({ kind: 'backups' });
    const first = Object.keys(b.entries)[0]!;
    b.entries[first]!.reviewed = false;
    const unrev = preflight({ book: b, trip }).find((i) => i.code === 'unreviewed')!;
    expect(unrev.level).toBe('warn');
    expect(unrev.target).toMatchObject({ kind: 'page' });
  });

  it('spielt den Bildband durch: Seitenzahl, Umschlag und Auflösung', () => {
    const b = buildAutoBook({ id: 'preflightbb', trip, formatId: 'epubli-bildband-300x294', assets: MAP }).book;
    expect(b.formatId).toBe('epubli-bildband-300x294');
    expect(b.paper).toBe('250g');
    const items = preflight({ book: b, trip });
    expect(items.map((i) => i.code)).not.toContain('page-count');
    expect(items.map((i) => i.code)).not.toContain('barcode-zone');
  });
});
