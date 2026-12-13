// Buchvorschlag aus dem Auto-Layout (PLAN.md 5, Phase 3): gemeinsam für `POST /api/books`,
// „Neu generieren“, die Editor-Schnittstellen (Eintrag neu setzen, Alternativen) und
// `pnpm auto-book`.
//
// Dazu gehören die erzeugten Dateien unter books/<id>/assets/: Übersichtskarte als Doppelseite und
// Ortsmarken je Eintrag (SVG aus Natural Earth, siehe maps/) sowie Profilbilder der Reisenden,
// falls das Data-Repo sie unter trips/<tripId>/travelers/<name>.{jpg,jpeg,png} mitbringt.

import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  AUTO_ACCENT,
  chapterCandidates,
  coverGeometry,
  createBook,
  effectiveCoverDims,
  entryImages,
  getFormat,
  layoutBook,
  regenerateBook,
  type AutoBookAssets,
  type AutoBookReport,
  type Book,
  type LayoutContext,
  type LayoutOptions,
  type TextMeasure,
  type TripDetail,
} from '@tvb/core';
import type { DataRepoReader } from '../data/reader.ts';
import { isImageName, isSafeSegment } from '../data/reader.ts';
import { embeddedFontCss } from '../maps/fonts.ts';
import sharp from 'sharp';
import {
  CHAPTER_MAP_MM,
  chapterMapSvg,
  coverMapSvg,
  locatorSvg,
  overviewMapSpread,
  type ReliefFn,
} from '../maps/mapSvg.ts';
import { loadNaturalEarth, type GeoLayers } from '../maps/naturalEarth.ts';
import { ensureRelief, reliefImage } from '../maps/relief.ts';
import type { ImageService } from '../media/images.ts';
import { enrichTrip } from '../routes/trips.ts';
import { figtreeFontSet, figtreeMeasure } from '../text/fontMetrics.ts';
import type { BookStore } from './store.ts';

export const LOCATOR_MM = 24;

/** Dateiname-Kürzel eines Namens: „Jörg Müller“ → „joerg-mueller“. */
export function travelerSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export type GeneratorDeps = {
  reader: DataRepoReader;
  images: ImageService;
  store: BookStore;
  cacheDir: string;
  /** Natural Earth bei Bedarf aus dem Netz laden (sonst nur aus dem Cache). */
  mapDownload: boolean;
  log?: (msg: string) => void;
};

export class BookGenerator {
  private layers: Promise<GeoLayers | null> | undefined;
  private reliefFile: Promise<string | null> | undefined;

  constructor(private readonly deps: GeneratorDeps) {}

  measure(): Promise<TextMeasure> {
    return figtreeMeasure(this.deps.log);
  }

  async trip(tripId: string): Promise<TripDetail | null> {
    const raw = await this.deps.reader.readTrip(tripId);
    return raw ? enrichTrip(raw, this.deps.images) : null;
  }

  private naturalEarth(): Promise<GeoLayers | null> {
    this.layers ??= loadNaturalEarth(this.deps.cacheDir, {
      offline: !this.deps.mapDownload,
      ...(this.deps.log ? { log: this.deps.log } : {}),
    }).catch((err: unknown) => {
      this.deps.log?.(`Karte übersprungen: ${err instanceof Error ? err.message : String(err)}`);
      this.layers = undefined;
      return null;
    });
    return this.layers;
  }

  /** Natural-Earth-Schummerung (einmal je Prozess gesucht/geladen); `null` = ohne Relief. */
  private relief(): Promise<ReliefFn | null> {
    this.reliefFile ??= ensureRelief(this.deps.cacheDir, {
      offline: !this.deps.mapDownload,
      ...(this.deps.log ? { log: this.deps.log } : {}),
    }).then((file) => {
      if (!file) this.reliefFile = undefined;
      return file;
    });
    return this.reliefFile.then((file) => (file ? (box, w, h, tones) => reliefImage(file, box, w, h, tones) : null));
  }

  /** Runde Fotomarken: Hauptbild je Eintrag als kleines, quadratisches JPEG (Daten-URL). */
  private async pinPhotos(book: Book, trip: TripDetail): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const entry of trip.entries) {
      if (!(book.entries[entry.id]?.included ?? true) || !entry.location) continue;
      const img = entryImages(book, entry).find((i) => i.hero);
      if (!img) continue;
      const d = await this.deps.images.derivative(trip.id, `entries/${entry.id}/media/${img.name}`, { width: 640 });
      if (!d) continue;
      try {
        const { data, info } = await sharp(await readFile(d.file))
          .rotate()
          .flatten({ background: '#ffffff' })
          .toBuffer({ resolveWithObject: true });
        const side = Math.min(info.width, info.height);
        const left = Math.round(Math.min(info.width - side, Math.max(0, img.focal.x * info.width - side / 2)));
        const top = Math.round(Math.min(info.height - side, Math.max(0, img.focal.y * info.height - side / 2)));
        const jpeg = await sharp(data)
          .extract({ left, top, width: side, height: side })
          .resize(260, 260)
          .removeAlpha()
          .jpeg({ quality: 84 })
          .toBuffer();
        out[entry.id] = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
      } catch (err) {
        this.deps.log?.(`Fotomarke ${entry.id} übersprungen: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return out;
  }

  /**
   * Karten, Ortsmarken und Kapitelkarten für ein Buch nach books/<id>/assets/ schreiben (nach
   * den aktuellen Optionen: Stil, Fotomarken, Kapitelmodus).
   */
  async mapAssets(book: Book, trip: TripDetail): Promise<AutoBookAssets> {
    const o = book.options;
    const layers = await this.naturalEarth();
    if (!layers) return {};
    const format = getFormat(book.formatId);
    const dir = this.deps.store.assetsDir(book.id);
    await mkdir(dir, { recursive: true });
    const assets: AutoBookAssets = {};
    const accent = book.theme.accent;
    const relief = o.mapStyle === 'relief' ? await this.relief() : null;
    // Karte der Umschlag-Rückseite (Phase 6): Seitenverhältnis aus den (ggf. geschätzten) Maßen
    const g = coverGeometry(effectiveCoverDims(book).dims, format);
    const coverSvg = await coverMapSvg(trip, layers, {
      wMm: g.backBleed.w,
      hMm: g.bandTop,
      bleedMm: g.bleed,
      accent,
      relief,
    });
    if (coverSvg) {
      await writeFile(path.join(dir, COVER_MAP_FILE), coverSvg);
      assets.coverMap = COVER_MAP_FILE;
    }
    if (!o.overviewMap && !o.entryLocator && o.chapters === 'none') return assets;
    const spread = await overviewMapSpread(trip, layers, {
      trimMm: format.trimMm,
      bleedMm: format.bleedMm,
      safeMm: format.safeMm,
      accent,
      fontCss: await embeddedFontCss(),
      relief,
      photos: o.mapPhotos ? await this.pinPhotos(book, trip) : undefined,
      legendGroups: o.chapters === 'none' ? undefined : o.chapters,
    });
    await writeFile(path.join(dir, 'karte-links.svg'), spread.left);
    await writeFile(path.join(dir, 'karte-rechts.svg'), spread.right);
    // Was nicht in die Legende passt, merkt sich eine kleine Datei (Hinweis im Editor, Preflight)
    await writeFile(path.join(dir, MAP_INFO_FILE), JSON.stringify({ legendHidden: spread.legend.hidden }) + '\n');
    assets.map = {
      left: 'karte-links.svg',
      right: 'karte-rechts.svg',
      ...(spread.legend.hidden ? { legendHidden: spread.legend.hidden } : {}),
    };
    // Kapitelkarten (alle Kapitel des Modus, auch solche ohne eingeschlossene Einträge). Karten
    // des anderen Modus bleiben liegen (eigene Schlüssel `land-…`/`woche-…`), damit Rückgängig
    // im Editor sie noch findet.
    if (o.chapters !== 'none') {
      assets.chapters = {};
      const chapters = chapterCandidates(trip, o.chapters);
      for (const [i, c] of chapters.entries()) {
        const svg = await chapterMapSvg(trip, c, chapters[i - 1], i === chapters.length - 1, layers, {
          wMm: CHAPTER_MAP_MM.w,
          hMm: CHAPTER_MAP_MM.h,
          accent,
          relief,
        });
        if (!svg) continue;
        const file = `kapitel-${c.key}.svg`;
        await writeFile(path.join(dir, file), svg);
        assets.chapters[c.key] = file;
      }
    }
    assets.locators = {};
    for (const [i, entry] of trip.entries.entries()) {
      const svg = locatorSvg(trip, entry.id, layers, { sizeMm: LOCATOR_MM, accent });
      if (!svg) continue;
      const file = `ort-${String(i + 1).padStart(3, '0')}.svg`;
      await writeFile(path.join(dir, file), svg);
      assets.locators[entry.id] = file;
    }
    return assets;
  }

  /** Profilbilder aus trips/<tripId>/travelers/ in die Buch-Assets kopieren (Name → Datei). */
  async avatars(bookId: string, tripId: string, names: string[]): Promise<Record<string, string>> {
    const dir = path.join(this.deps.reader.tripDir(tripId), 'travelers');
    const files = await readdir(dir).catch(() => [] as string[]);
    const bySlug = new Map<string, string>();
    for (const f of files) {
      if (!isSafeSegment(f) || !isImageName(f) || !/\.(jpe?g|png)$/i.test(f)) continue;
      bySlug.set(travelerSlug(path.parse(f).name), f);
    }
    const result: Record<string, string> = {};
    for (const name of names) {
      const file = bySlug.get(travelerSlug(name));
      if (!file) continue;
      const target = `reisende-${travelerSlug(name)}${path.extname(file).toLowerCase()}`;
      await mkdir(this.deps.store.assetsDir(bookId), { recursive: true });
      await copyFile(path.join(dir, file), path.join(this.deps.store.assetsDir(bookId), target));
      result[name] = target;
    }
    return result;
  }

  /**
   * Layout-Optionen für ein vorhandenes Buch. Ohne `refreshMaps` werden vorhandene Karten und
   * Ortsmarken unter books/<id>/assets/ wiederverwendet (Editor: schnell, ohne Natural Earth).
   */
  async layoutOptions(book: Book, trip: TripDetail, refreshMaps = false): Promise<LayoutOptions> {
    const assets = refreshMaps
      ? await this.mapAssets(book, trip)
      : await existingAssets(this.deps.store.assetsDir(book.id), trip);
    return { assets, measure: await this.measure() };
  }

  /** Für den Editor: vorhandene Karten und Schriftmetrik (Layout im Browser, PLAN.md 12). */
  async layoutContext(book: Book, trip: TripDetail): Promise<LayoutContext> {
    return {
      assets: await existingAssets(this.deps.store.assetsDir(book.id), trip),
      fonts: await figtreeFontSet(this.deps.log),
    };
  }

  /** Neues Buch mit Vorschlag. */
  async create(input: {
    id: string;
    trip: TripDetail;
    title?: string | undefined;
    subtitle?: string | undefined;
    accent?: string | undefined;
    formatId?: Book['formatId'] | undefined;
    paper?: string | undefined;
  }): Promise<{ book: Book; report: AutoBookReport }> {
    const { id, trip } = input;
    const book = createBook({
      id,
      trip,
      accent: input.accent ?? AUTO_ACCENT,
      ...(input.title ? { title: input.title } : {}),
      ...(input.subtitle !== undefined ? { subtitle: input.subtitle } : {}),
      ...(input.formatId ? { formatId: input.formatId } : {}),
      ...(input.paper ? { paper: input.paper } : {}),
    });
    const avatars = await this.avatars(id, trip.id, trip.travelers);
    book.travelers = book.travelers.map((t) => (avatars[t.name] ? { ...t, avatarAsset: avatars[t.name] } : t));
    // Reisende-Seite im Vorschlag nur mit Profilbild (im Editor auch ohne, dann mit Initialen)
    book.options.travelersPage = book.travelers.some((t) => !!t.avatarAsset);
    return layoutBook(book, trip, await this.layoutOptions(book, trip, true));
  }

  /** „Neu generieren“: verwirft alle Anpassungen (vorher Sicherung anlegen). */
  async regenerate(book: Book, trip: TripDetail): Promise<{ book: Book; report: AutoBookReport }> {
    const avatars = await this.avatars(
      book.id,
      trip.id,
      book.travelers.map((t) => t.name),
    );
    const withAvatars: Book = {
      ...book,
      travelers: book.travelers.map((t) => {
        const a = avatars[t.name] ?? t.avatarAsset;
        return a ? { ...t, avatarAsset: a } : { name: t.name };
      }),
    };
    return regenerateBook(withAvatars, trip, await this.layoutOptions(withAvatars, trip, true));
  }
}

/** Dateiname der Umschlagkarte in books/<id>/assets/. */
export const COVER_MAP_FILE = 'cover-karte.svg';

/** Angaben zur Übersichtskarte (`{ legendHidden }`) neben den Karten-SVGs. */
export const MAP_INFO_FILE = 'karte-info.json';

async function legendHidden(dir: string): Promise<number> {
  try {
    const info = JSON.parse(await readFile(path.join(dir, MAP_INFO_FILE), 'utf8')) as { legendHidden?: unknown };
    const n = Number(info.legendHidden);
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** Bereits erzeugte Karten und Ortsmarken (Dateinamen wie in `mapAssets`). */
export async function existingAssets(dir: string, trip: TripDetail): Promise<AutoBookAssets> {
  const files = new Set(await readdir(dir).catch(() => [] as string[]));
  const assets: AutoBookAssets = {};
  if (files.has(COVER_MAP_FILE)) assets.coverMap = COVER_MAP_FILE;
  if (files.has('karte-links.svg') && files.has('karte-rechts.svg')) {
    const hidden = files.has(MAP_INFO_FILE) ? await legendHidden(dir) : 0;
    assets.map = { left: 'karte-links.svg', right: 'karte-rechts.svg', ...(hidden ? { legendHidden: hidden } : {}) };
  }
  const locators: Record<string, string> = {};
  for (const [i, entry] of trip.entries.entries()) {
    const file = `ort-${String(i + 1).padStart(3, '0')}.svg`;
    if (files.has(file)) locators[entry.id] = file;
  }
  assets.locators = locators;
  const chapters: Record<string, string> = {};
  for (const f of files) {
    const m = /^kapitel-(.+)\.svg$/.exec(f);
    if (m) chapters[m[1]!] = f;
  }
  if (Object.keys(chapters).length) assets.chapters = chapters;
  return assets;
}
