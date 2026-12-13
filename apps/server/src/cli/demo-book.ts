// Legt das feste Beispielbuch für den Durchstich Druck an (PLAN.md 10, Phase 2).
//
//   pnpm demo-book [tripId] [bookId]
//
// Standard: erster Trip im Data-Repo (die synthetischen Fixtures), Buch-ID `durchstich40`.
// Ein vorhandenes Buch gleicher ID wird vorher gesichert und dann überschrieben.

import { buildDemoBook } from '@tvb/core';
import { BookStore } from '../books/store.ts';
import { loadConfig } from '../config.ts';
import { DataRepoReader } from '../data/reader.ts';
import { ImageService } from '../media/images.ts';
import { enrichTrip } from '../routes/trips.ts';
import { fail } from './common.ts';

export const DEMO_BOOK_ID = 'durchstich40';

try {
  const config = loadConfig();
  const reader = new DataRepoReader(config.dataDir);
  const tripId = process.argv[2] ?? (await reader.listTripIds())[0];
  if (!tripId) throw new Error(`Kein Trip unter ${config.dataDir} – vorher \`pnpm fixtures\` ausführen.`);
  const raw = await reader.readTrip(tripId);
  if (!raw) throw new Error(`Trip ${tripId} nicht gefunden`);
  const images = new ImageService({
    tripsDir: reader.tripsDir,
    cacheDir: config.cacheDir,
    concurrency: config.imageConcurrency,
  });
  const trip = await enrichTrip(raw, images);
  const store = new BookStore(config.booksDir);
  const id = process.argv[3] ?? DEMO_BOOK_ID;
  if (await store.exists(id)) await store.backup(id);
  const book = await store.save(buildDemoBook({ id, trip }));
  const layouts = new Map<string, number>();
  for (const p of book.pages) layouts.set(p.layoutId, (layouts.get(p.layoutId) ?? 0) + 1);
  console.log(
    JSON.stringify({ id: book.id, tripId, pages: book.pages.length, layouts: Object.fromEntries(layouts) }, null, 2),
  );
} catch (err) {
  fail(err);
}
