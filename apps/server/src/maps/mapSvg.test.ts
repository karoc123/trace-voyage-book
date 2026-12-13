import { getFormat, type TripDetail } from '@tvb/core';
import { describe, expect, it } from 'vitest';
import { locatorSvg, overviewMapSpread } from './mapSvg.ts';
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
  it('liefert zwei Seitenhälften eines Bogens mit Route, Legende und Quellenangabe', () => {
    const { left, right } = overviewMapSpread(trip, layers, opts);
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

  it('wirft ohne Route und Orte', () => {
    expect(() => overviewMapSpread({ ...trip, route: null, entries: [] }, layers, opts)).toThrow();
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
