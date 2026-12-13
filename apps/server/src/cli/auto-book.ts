// Erzeugt ein Buch mit dem Auto-Layout (PLAN.md 5, Phase 3) aus einem Trip – derselbe Vorschlag wie
// `POST /api/books`: Titel, (Reisende), Reise in Zahlen, Übersichtskarte, je Eintrag Tageskopf +
// Text + Bildmosaike, (Momente), Schluss.
//
//   pnpm auto-book <tripId> [bookId] [--no-map] [--chapters=country|week] [--flat] [--no-title] [--no-closing]
//
// Karten (Übersicht als Doppelseite, Ortsmarke je Tag) entstehen als SVG aus Natural Earth (gemeinfrei, beim ersten Lauf nach CACHE_DIR geladen)
// und liegen unter books/<bookId>/assets/. Ohne Netz, mit MAP_DOWNLOAD=0 (und leerem Cache) oder
// mit --no-map entfällt die Kartenseite. --chapters setzt Kapitelseiten je Land bzw. Woche,
// --flat zeichnet die Karten ohne Relief, --no-title/--no-closing schalten Titel- bzw. Schlussseite ab.
// Ein vorhandenes Buch gleicher ID wird vorher gesichert und dann überschrieben.
// Danach: `pnpm export <bookId>` (PDF mit Prüfung) und `pnpm contact-sheet <bookId>`.

import { imagePlacements, isValidId } from '@tvb/core';
import { BookGenerator } from '../books/generate.ts';
import { BookStore } from '../books/store.ts';
import { loadConfig } from '../config.ts';
import { DataRepoReader } from '../data/reader.ts';
import { ImageService } from '../media/images.ts';
import { fail } from './common.ts';

try {
  const args = process.argv.slice(2);
  const withMap = !args.includes('--no-map');
  const chapters = args.find((a) => a.startsWith('--chapters='))?.slice('--chapters='.length);
  if (chapters && chapters !== 'country' && chapters !== 'week') throw new Error('--chapters=country|week');
  const flat = args.includes('--flat');
  const noTitle = args.includes('--no-title');
  const noClosing = args.includes('--no-closing');
  const [tripId, bookIdArg] = args.filter((a) => !a.startsWith('--'));
  if (!tripId) throw new Error('Aufruf: pnpm auto-book <tripId> [bookId] [--no-map]');
  const id = bookIdArg ?? 'autobuch';
  if (!isValidId(id)) throw new Error(`Ungültige Buch-ID ${id} (6–32 Zeichen a–z, 0–9)`);

  const config = loadConfig();
  const reader = new DataRepoReader(config.dataDir);
  const images = new ImageService({
    tripsDir: reader.tripsDir,
    cacheDir: config.cacheDir,
    concurrency: config.imageConcurrency,
  });
  const store = new BookStore(config.booksDir);
  const generator = new BookGenerator({
    reader,
    images,
    store,
    cacheDir: config.cacheDir,
    mapDownload: config.mapDownload,
    log: (m) => console.error(m),
  });
  const trip = await generator.trip(tripId);
  if (!trip) throw new Error(`Trip ${tripId} nicht gefunden`);
  if (await store.exists(id)) await store.backup(id);

  const { book: proposal, report } = await generator.create({ id, trip });
  let book = proposal;
  if (!withMap || chapters || flat || noTitle || noClosing) {
    const options = { ...book.options };
    if (!withMap) Object.assign(options, { overviewMap: false, entryLocator: false });
    if (chapters === 'country' || chapters === 'week') options.chapters = chapters;
    if (flat) options.mapStyle = 'flat';
    if (noTitle) options.titlePage = false;
    if (noClosing) options.closingPage = false;
    book = (await generator.regenerate({ ...book, options }, trip)).book;
  }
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
        pages: book.pages.length,
        images: report.images,
        placedImages: placements.length,
        fillerPages: book.pages.filter((p) => p.kind === 'blank').length,
        map: book.pages.some((p) => p.kind === 'map'),
        travelers: book.pages.some((p) => p.kind === 'travelers'),
        chapters: book.pages.filter((p) => p.kind === 'chapter').length,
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
