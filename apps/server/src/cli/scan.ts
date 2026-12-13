// Robustheitsprüfung des Importers gegen ein Data-Repo (nur lesend).
//
//   pnpm --filter @tvb/server scan-data <DATA_DIR> [CACHE_DIR] [--derivatives]
//
// Gibt ausschließlich aggregierte Zahlen und Warnungsarten aus, keine Titel, Texte oder Pfade,
// damit die Ausgabe auch bei echten Reisedaten gefahrlos geteilt werden kann. Bildanalysen landen
// im Cache-Verzeichnis (Standard: temporäres Verzeichnis), das Data-Repo wird nicht verändert.

import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DataRepoReader } from '../data/reader.ts';
import { ImageService } from '../media/images.ts';
import { enrichTrip } from '../routes/trips.ts';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const withDerivatives = process.argv.includes('--derivatives');
const dataDir = args[0];
if (!dataDir) {
  console.error('Aufruf: scan-data <DATA_DIR> [CACHE_DIR] [--derivatives]');
  process.exit(2);
}
const cacheDir = args[1] ?? (await mkdtemp(path.join(os.tmpdir(), 'tvb-scan-')));
const concurrency = Number(process.env.IMAGE_CONCURRENCY ?? 2);

const errorKinds = new Map<string, number>();
const count = (map: Map<string, number>, key: string, n = 1) => map.set(key, (map.get(key) ?? 0) + n);

const reader = new DataRepoReader(dataDir);
const images = new ImageService({
  tripsDir: reader.tripsDir,
  cacheDir,
  concurrency,
  onError: (err) => count(errorKinds, err instanceof Error ? err.message.split(':')[0]!.slice(0, 60) : 'unbekannt'),
});

const totals = { trips: 0, draftTrips: 0, unreadableTrips: 0, entries: 0, skippedDrafts: 0, images: 0, derivatives: 0 };
const warnings = new Map<string, number>();
const t0 = performance.now();
let readMs = 0;
let imageMs = 0;
let derivativeMs = 0;

for (const id of await reader.listTripIds()) {
  let trip;
  const r0 = performance.now();
  try {
    trip = await reader.readTrip(id);
  } catch (err) {
    totals.unreadableTrips++;
    count(errorKinds, `readTrip: ${err instanceof Error ? err.name : 'unbekannt'}`);
    continue;
  }
  readMs += performance.now() - r0;
  if (!trip) continue;
  totals.trips++;
  if (trip.draft) totals.draftTrips++;
  totals.skippedDrafts += trip.skippedDrafts;

  const i0 = performance.now();
  const detail = await enrichTrip(trip, images);
  imageMs += performance.now() - i0;
  totals.entries += detail.entries.length;
  for (const w of detail.warnings) count(warnings, w.code);

  if (withDerivatives) {
    const d0 = performance.now();
    await Promise.all(
      detail.entries.flatMap((e) =>
        e.media.map(async (m) => {
          const d = await images.derivative(detail.id, `entries/${e.id}/media/${m.name}`, { width: 320 });
          if (d) totals.derivatives++;
        }),
      ),
    );
    derivativeMs += performance.now() - d0;
  }
  totals.images += detail.entries.reduce((n, e) => n + e.media.length, 0);
}
await images.flushAll();

const sec = (ms: number) => Math.round(ms / 100) / 10;
console.log(
  JSON.stringify(
    {
      ...totals,
      warnings: Object.fromEntries([...warnings].sort()),
      imageErrors: Object.fromEntries([...errorKinds].sort()),
      seconds: {
        total: sec(performance.now() - t0),
        read: sec(readMs),
        imageInfo: sec(imageMs),
        derivatives: sec(derivativeMs),
      },
      concurrency,
    },
    null,
    2,
  ),
);
