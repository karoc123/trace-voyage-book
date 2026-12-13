import { chapterCandidates, getFormat, type TripDetail } from '@tvb/core';
import { describe, expect, it } from 'vitest';
import { chapterMapSvg, locatorSvg, overviewMapSpread, Projection, transportStyle, type ReliefFn } from './mapSvg.ts';
import { tintRelief } from './relief.ts';
import type { GeoLayers } from './naturalEarth.ts';

// Synthetische Geometrie: ein rechteckiges „Testland“ um eine erfundene Route.
const square = (x0: number, y0: number, x1: number, y1: number) => [
  [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ],
];

const layers: GeoLayers = {
  countries: [
    {
      properties: { NAME_DE: 'Testland', ISO_A2_EH: 'XX', LABEL_X: 10.5, LABEL_Y: 45.5 },
      geometry: { type: 'Polygon', coordinates: square(8, 43, 13, 48) },
    },
  ],
  lakes: [],
  rivers: [],
  places: [],
  marine: [],
};

const trip: TripDetail = {
  id: 'testreise',
  title: 'Testreise',
  descriptionMd: '',
  descriptionBlocks: [],
  travelers: [],
  countries: [],
  startDate: '2030-05-01',
  endDate: '2030-05-03',
  draft: false,
  stats: { distanceKm: 300 },
  route: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [
            [10, 47],
            [10.4, 46.2],
            [11, 45],
          ],
        },
      },
    ],
  },
  entries: ['01', '02', '03'].map((d, i) => ({
    id: `2030-05-${d}-e`,
    title: `${i + 1}. Tag: Etappe ${i + 1}`,
    date: `2030-05-${d}`,
    location: { lon: 10 + i * 0.5, lat: 47 - i },
    textMd: '',
    blocks: [],
    media: [],
  })),
  dataHash: 'x',
  warnings: [],
};

const format = getFormat('epubli-quadrat-205');
const opts = { trimMm: format.trimMm, bleedMm: format.bleedMm, safeMm: format.safeMm, accent: '#e0502b' };

describe('Übersichtskarte', () => {
  it('liefert zwei Seitenhälften eines Bogens mit Route, Legende und Quellenangabe', async () => {
    const { left, right } = await overviewMapSpread(trip, layers, opts);
    // Bogen 2 × Endformat + 2 × Beschnitt, jede Hälfte zeigt ihre Seite samt Außenbeschnitt
    const half = format.trimMm.w + format.bleedMm;
    expect(left).toContain(`viewBox="0 0 ${half} `);
    expect(right).toContain(`viewBox="${half} 0 ${half} `);
    for (const svg of [left, right]) {
      expect(svg).toContain('stroke="#e0502b"');
      expect(svg).toContain('Etappe 3');
      expect(svg).toContain('Natural Earth');
      expect(svg).not.toMatch(/opacity|rgba\(/i);
    }
  });

  it('wirft ohne Route und Orte', async () => {
    await expect(overviewMapSpread({ ...trip, route: null, entries: [] }, layers, opts)).rejects.toThrow();
  });
});

describe('Ortsmarke', () => {
  it('zeichnet die Reise mit dem Standort des Eintrags', () => {
    const svg = locatorSvg(trip, '2030-05-02-e', layers, { sizeMm: 24, accent: '#e0502b' });
    expect(svg).toMatch(/^<svg/);
    expect(svg).toContain('#e0502b');
  });

  it('liefert null ohne Ort', () => {
    expect(locatorSvg(trip, 'fehlt', layers, { sizeMm: 24, accent: '#e0502b' })).toBeNull();
  });
});

// 1×1-JPEG als Platzhalter für Relief und Fotomarken (synthetisch)
const DOT = 'data:image/jpeg;base64,AAAA';
const fakeRelief: ReliefFn = async (box) => ({ href: DOT, box });

describe('Projektion', () => {
  it('bildet die Ausdehnung in den Rahmen ab und zurück', () => {
    const pts: [number, number][] = [
      [10, 45],
      [12, 47],
    ];
    const proj = Projection.fit(pts, { x: 5, y: 5, w: 100, h: 60 });
    for (const p of pts) {
      const [x, y] = proj.p(p);
      expect(x).toBeGreaterThanOrEqual(5 - 1e-9);
      expect(x).toBeLessThanOrEqual(105 + 1e-9);
      expect(y).toBeGreaterThanOrEqual(5 - 1e-9);
      expect(y).toBeLessThanOrEqual(65 + 1e-9);
      const back = proj.inverse([x, y]);
      expect(back[0]).toBeCloseTo(p[0], 9);
      expect(back[1]).toBeCloseTo(p[1], 9);
    }
    // Norden oben
    expect(proj.p([10, 47])[1]).toBeLessThan(proj.p([10, 45])[1]);
  });
});

describe('Routen nach Verkehrsmittel', () => {
  it('unterscheidet Linienarten, Auto in Akzentfarbe', () => {
    expect(transportStyle('car', '#e0502b')).toEqual({ color: '#e0502b' });
    expect(transportStyle('ferry', '#e0502b').dash).toBeDefined();
    expect(transportStyle('foot', '#e0502b').dash).toBeDefined();
    expect(transportStyle('train', '#e0502b').color).not.toBe('#e0502b');
  });

  it('zeichnet Fähre gestrichelt und nennt sie in der Legende', async () => {
    const ferry: TripDetail = {
      ...trip,
      route: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { transport: 'car' },
            geometry: {
              type: 'LineString',
              coordinates: [
                [10, 47],
                [10.4, 46.2],
              ],
            },
          },
          {
            type: 'Feature',
            properties: { transport: 'ferry' },
            geometry: {
              type: 'LineString',
              coordinates: [
                [10.4, 46.2],
                [11, 45],
              ],
            },
          },
        ],
      },
    };
    const { left, right } = await overviewMapSpread(ferry, layers, opts);
    const both = left + right;
    expect(both).toContain(`stroke-dasharray="${transportStyle('ferry', '#e0502b').dash}"`);
    expect(both).toContain('Fähre');
  });
});

describe('Relief und Fotomarken', () => {
  it('legt das eingefärbte Relief beschnitten unter die Länder und setzt runde Fotomarken', async () => {
    const photos = { '2030-05-02-e': DOT };
    const { left, right } = await overviewMapSpread(trip, layers, { ...opts, relief: fakeRelief, photos });
    const both = left + right;
    expect(both).toMatch(/<clipPath id="[^"]+-v">/);
    expect(both).toContain(DOT);
    expect(both).not.toMatch(/opacity|rgba\(/i);
  });

  it('färbt flach = Grundton, dunkel = Schatten, hell = Licht', () => {
    const tones = { shadow: '#000000', base: '#808080', light: '#ffffff' };
    const out = tintRelief(Uint8Array.from([206, 40, 250]), tones);
    expect([...out.subarray(0, 3)]).toEqual([128, 128, 128]);
    expect([...out.subarray(3, 6)]).toEqual([0, 0, 0]);
    expect([...out.subarray(6, 9)]).toEqual([255, 255, 255]);
  });
});

describe('Kapitelkarte', () => {
  it('zeigt Land als Silhouette und den Abschnitt des Kapitels', async () => {
    const withCountry: TripDetail = { ...trip, entries: trip.entries.map((e) => ({ ...e, country: 'Testland' })) };
    const [chapter] = chapterCandidates(withCountry, 'week');
    const svg = await chapterMapSvg(withCountry, chapter!, undefined, true, layers, {
      wMm: 78,
      hMm: 74,
      accent: '#e0502b',
      relief: fakeRelief,
    });
    expect(svg).toMatch(/^<svg/);
    expect(svg).toContain('viewBox="0 0 78 74"');
    expect(svg).toContain('#e0502b');
    expect(svg).not.toMatch(/opacity|rgba\(/i);
  });
});
