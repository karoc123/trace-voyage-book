// Erzeugt ein Buch mit dem regelbasierten Auto-Layout (Vorstufe von PLAN.md 5) aus einem Trip:
// Titel, Reise in Zahlen, Übersichtskarte, je Eintrag Tageskopf + Text + Bildmosaike, Schluss.
//
//   pnpm auto-book <tripId> [bookId] [--no-map]
//
// Karten (Übersicht als Doppelseite, Ortsmarke je Tag) entstehen als SVG aus Natural Earth (gemeinfrei, beim ersten Lauf nach CACHE_DIR geladen)
// und liegen unter books/<bookId>/assets/. Ohne Netz oder mit --no-map entfällt die Kartenseite.
// Ein vorhandenes Buch gleicher ID wird vorher gesichert und dann überschrieben.
// Danach: `pnpm export <bookId>` (PDF mit Prüfung) und `pnpm contact-sheet <bookId>`.

import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildAutoBook, getFormat, imagePlacements, isValidId, type AutoBookAssets } from '@tvb/core';
import { DEFAULT_ACCENT } from '@tvb/render/tokens';
import { BookStore } from '../books/store.ts';
import { loadConfig } from '../config.ts';
import { DataRepoReader } from '../data/reader.ts';
import { embeddedFontCss } from '../maps/fonts.ts';
import { locatorSvg, overviewMapSpread } from '../maps/mapSvg.ts';
import { loadNaturalEarth } from '../maps/naturalEarth.ts';
import { ImageService } from '../media/images.ts';
import { enrichTrip } from '../routes/trips.ts';
import { fail } from './common.ts';

export const LOCATOR_MM = 24;

try {
  const args = process.argv.slice(2);
  const withMap = !args.includes('--no-map');
  const [tripId, bookIdArg] = args.filter((a) => !a.startsWith('--'));
  if (!tripId) throw new Error('Aufruf: pnpm auto-book <tripId> [bookId] [--no-map]');
  const id = bookIdArg ?? 'autobuch';
  if (!isValidId(id)) throw new Error(`Ungültige Buch-ID ${id} (6–32 Zeichen a–z, 0–9)`);

  const config = loadConfig();
  const reader = new DataRepoReader(config.dataDir);
  const raw = await reader.readTrip(tripId);
  if (!raw) throw new Error(`Trip ${tripId} nicht gefunden`);
  const images = new ImageService({
    tripsDir: reader.tripsDir,
    cacheDir: config.cacheDir,
    concurrency: config.imageConcurrency,
  });
  const trip = await enrichTrip(raw, images);
  const store = new BookStore(config.booksDir);
  if (await store.exists(id)) await store.backup(id);

  // Karten
  const assets: AutoBookAssets = {};
  if (withMap) {
    try {
      const layers = await loadNaturalEarth(config.cacheDir, { log: (m) => console.error(m) });
      const format = getFormat('epubli-quadrat-205');
      const dir = store.assetsDir(id);
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
      // Karte als Doppelseite 2–3
      const spread = overviewMapSpread(trip, layers, {
        trimMm: format.trimMm,
        bleedMm: format.bleedMm,
        safeMm: format.safeMm,
        accent: DEFAULT_ACCENT,
        fontCss: await embeddedFontCss(),
      });
      await writeFile(path.join(dir, 'karte-links.svg'), spread.left);
      await writeFile(path.join(dir, 'karte-rechts.svg'), spread.right);
      assets.map = { left: 'karte-links.svg', right: 'karte-rechts.svg' };
      assets.locators = {};
      for (const [i, entry] of trip.entries.entries()) {
        const svg = locatorSvg(trip, entry.id, layers, { sizeMm: LOCATOR_MM, accent: DEFAULT_ACCENT });
        if (!svg) continue;
        const file = `ort-${String(i + 1).padStart(3, '0')}.svg`;
        await writeFile(path.join(dir, file), svg);
        assets.locators[entry.id] = file;
      }
    } catch (err) {
      console.error(`Karte übersprungen: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const { book, report } = buildAutoBook({ id, trip, assets });
  await store.save(book);
  const layouts = new Map<string, number>();
  for (const p of book.pages) layouts.set(p.layoutId, (layouts.get(p.layoutId) ?? 0) + 1);
  const { placements } = imagePlacements(book, trip);
  const dpi = { ok: 0, warn: 0, bad: 0, min: Math.round(Math.min(...placements.map((p) => p.dpi))) };
  for (const p of placements) dpi[p.level]++;
  console.log(
    JSON.stringify(
      {
        id: book.id,
        tripId,
        pages: report.pages,
        images: report.images,
        placedImages: report.placedImages,
        fillerPages: report.fillerPages,
        map: !!assets.map,
        dpi,
        layouts: Object.fromEntries(layouts),
      },
      null,
      2,
    ),
  );
} catch (err) {
  fail(err);
}
