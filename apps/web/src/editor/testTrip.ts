// Synthetische Reise für die Editor-Tests (keine echten Daten).

import { buildAutoBook, type Book, type TripDetail, type TripEntry } from '@tvb/core';

const PORTRAIT = { width: 1500, height: 2000 };
const LANDSCAPE = { width: 2400, height: 1600 };

function entry(i: number, n: number): TripEntry {
  const d = `2031-05-${String(i * 2 + 1).padStart(2, '0')}`;
  return {
    id: `${d}-etappe-${i + 1}`,
    title: `Etappe ${i + 1}`,
    date: d,
    country: 'Croatia',
    textMd: '',
    blocks: [{ type: 'paragraph', inlines: [{ text: 'Ein kurzer Absatz über den Tag. '.repeat(6).trim() }] }],
    media: Array.from({ length: n }, (_, k) => ({
      name: `bild-${k + 1}.jpg`,
      description: '',
      focal: { x: 0.5, y: 0.5 },
      ...(k % 3 === 1 ? LANDSCAPE : PORTRAIT),
    })),
  };
}

export const testTrip: TripDetail = {
  id: 'testreise',
  title: 'Testreise',
  descriptionMd: '',
  descriptionBlocks: [],
  travelers: ['Erika Muster'],
  countries: ['Croatia'],
  startDate: '2031-05-01',
  endDate: '2031-05-07',
  draft: false,
  stats: {},
  route: null,
  entries: [0, 1, 2, 3].map((i) => entry(i, 14 + 2 * i)),
  dataHash: 'synthetisch',
  warnings: [],
};

let cached: Book | undefined;

/** Vorschlag des Auto-Layouts für die Testreise (einmal berechnet, eingefroren). */
export function testBook(): Book {
  cached ??= Object.freeze(buildAutoBook({ id: 'testbuch01', trip: testTrip }).book);
  return cached;
}
