import { describe, expect, it } from 'vitest';
import type { TripDetail, TripEntry } from './trip.ts';
import {
  countryDays,
  haversineKm,
  normalizeTransport,
  routeSegments,
  temperatureSeries,
  transportShares,
  tripDays,
  tripNumbers,
} from './tripStats.ts';

// Synthetische Reise: 5 Tage, zwei Länder, Tag 3 ohne Strecke.
function entry(i: number, country: string, temperatureC?: number): TripEntry {
  const date = `2030-06-0${i + 1}`;
  return {
    id: `${date}-e${i}`,
    title: `Etappe ${i + 1}`,
    date,
    country,
    location: { lon: 10 + i, lat: 45 },
    ...(temperatureC !== undefined ? { temperatureC } : {}),
    textMd: '',
    blocks: [],
    media: [],
  };
}

const base: TripDetail = {
  id: 'zahlenreise',
  title: 'Zahlenreise',
  descriptionMd: '',
  descriptionBlocks: [],
  travelers: [],
  countries: ['Austria', 'Italy'],
  startDate: '2030-06-01',
  endDate: '2030-06-05',
  draft: false,
  stats: {
    distanceKm: 410,
    distanceByDayKm: { '2030-06-01': 200, '2030-06-02': 120, '2030-06-04': 90 },
  },
  route: null,
  entries: [entry(0, 'Austria', 18), entry(1, 'Austria', 21), entry(3, 'Italy', 26), entry(4, 'Italy')],
  dataHash: 'x',
  warnings: [],
};

describe('Verkehrsmittel', () => {
  it('normalisiert Angaben aus den Daten', () => {
    expect(normalizeTransport('Fähre')).toBe('ferry');
    expect(normalizeTransport('walking')).toBe('foot');
    expect(normalizeTransport(undefined)).toBe('car');
    expect(normalizeTransport('Zeppelin')).toBe('other');
  });

  it('fällt ohne Route auf die Orte der Einträge zurück (nicht als echte Angabe)', () => {
    const segs = routeSegments(base);
    expect(segs).toHaveLength(1);
    expect(segs[0]!.explicit).toBe(false);
    expect(segs[0]!.points).toHaveLength(4);
    expect(transportShares(base)).toEqual([]);
  });

  it('berechnet Anteile aus Routenabschnitten mit `transport`', () => {
    const trip: TripDetail = {
      ...base,
      route: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { transport: 'car' },
            geometry: {
              type: 'LineString',
              coordinates: [
                [10, 45],
                [13, 45],
              ],
            },
          },
          {
            type: 'Feature',
            properties: { transport: 'ferry' },
            geometry: {
              type: 'LineString',
              coordinates: [
                [13, 45],
                [14, 45],
              ],
            },
          },
        ],
      },
    };
    const shares = transportShares(trip);
    expect(shares.map((s) => s.mode)).toEqual(['car', 'ferry']);
    expect(shares[0]!.share).toBeCloseTo(0.75, 2);
    expect(shares.reduce((a, s) => a + s.share, 0)).toBeCloseTo(1, 6);
  });

  it('misst Großkreisabstände', () => {
    // 1° Breite ≈ 111,2 km
    expect(haversineKm([10, 45], [10, 46])).toBeCloseTo(111.2, 0);
  });
});

describe('Reise in Zahlen', () => {
  it('liefert alle Tage samt Pausentag, Land und Temperatur', () => {
    const days = tripDays(base);
    expect(days.map((d) => d.km)).toEqual([200, 120, 0, 90, 0]);
    expect(days[2]!.country).toBe('Austria');
    expect(days.map((d) => d.starts)).toEqual([true, true, false, true, true]);
    expect(temperatureSeries(days)).toEqual([
      { day: 1, c: 18 },
      { day: 2, c: 21 },
      { day: 4, c: 26 },
    ]);
    expect(countryDays(days)).toEqual([
      { country: 'Austria', days: 3 },
      { country: 'Italy', days: 2 },
    ]);
  });

  it('schätzt Kilometer je Tag ohne meta.json aus den Orten (Ankunftstag)', () => {
    const days = tripDays({ ...base, stats: {} });
    // Orte bei 10°, 11°, 13°, 14° Länge auf 45° Breite: ≈ 78,6 km je Grad
    expect(days[0]!.km).toBe(0);
    expect(days[1]!.km).toBeCloseTo(78.6, 0);
    expect(days[2]!.km).toBe(0);
    expect(days[3]!.km).toBeCloseTo(157.2, 0);
    expect(tripNumbers({ ...base, stats: {} }).totalKm).toBeCloseTo(314.5, 0);
  });

  it('fasst Kennzahlen zusammen', () => {
    const n = tripNumbers(base);
    expect(n.totalKm).toBe(410);
    expect(n.longestDay?.day).toBe(1);
    expect(n.avgKmPerTravelDay).toBeCloseTo(410 / 3, 6);
  });

  it('kommt ohne Datum aus', () => {
    const n = tripNumbers({ ...base, startDate: undefined, endDate: undefined, entries: [] });
    expect(n.days).toEqual([]);
    expect(n.countries).toEqual([]);
  });
});
