// Buchvorschlag aus dem Auto-Layout (PLAN.md 5, Phase 3): gemeinsam für `POST /api/books`,
// „Neu generieren“, die Editor-Schnittstellen (Eintrag neu setzen, Alternativen) und
// `pnpm auto-book`.
//
// Dazu gehören die erzeugten Dateien unter books/<id>/assets/: Übersichtskarte als Doppelseite und
// Ortsmarken je Eintrag (SVG aus Natural Earth, siehe maps/) sowie Profilbilder der Reisenden,
// falls das Data-Repo sie unter trips/<tripId>/travelers/<name>.{jpg,jpeg,png} mitbringt.

import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  AUTO_ACCENT,
  createBook,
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
import { locatorSvg, overviewMapSpread } from '../maps/mapSvg.ts';
import { loadNaturalEarth, type GeoLayers } from '../maps/naturalEarth.ts';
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

  /** Karten und Ortsmarken für ein Buch nach books/<id>/assets/ schreiben. */
  async mapAssets(book: Book, trip: TripDetail): Promise<AutoBookAssets> {
    if (!book.options.overviewMap && !book.options.entryLocator) return {};
    const layers = await this.naturalEarth();
    if (!layers) return {};
    const format = getFormat(book.formatId);
    const dir = this.deps.store.assetsDir(book.id);
    await mkdir(dir, { recursive: true });
    const assets: AutoBookAssets = {};
    const accent = book.theme.accent;
    const spread = overviewMapSpread(trip, layers, {
      trimMm: format.trimMm,
      bleedMm: format.bleedMm,
      safeMm: format.safeMm,
      accent,
      fontCss: await embeddedFontCss(),
    });
    await writeFile(path.join(dir, 'karte-links.svg'), spread.left);
    await writeFile(path.join(dir, 'karte-rechts.svg'), spread.right);
    assets.map = { left: 'karte-links.svg', right: 'karte-rechts.svg' };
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
    const assets = refreshMaps ? await this.mapAssets(book, trip) : await existingAssets(this.deps.store.assetsDir(book.id), trip);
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
    return layoutBook(book, trip, await this.layoutOptions(book, trip, true));
  }

  /** „Neu generieren“: verwirft alle Anpassungen (vorher Sicherung anlegen). */
  async regenerate(book: Book, trip: TripDetail): Promise<{ book: Book; report: AutoBookReport }> {
    const avatars = await this.avatars(book.id, trip.id, book.travelers.map((t) => t.name));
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

/** Bereits erzeugte Karten und Ortsmarken (Dateinamen wie in `mapAssets`). */
export async function existingAssets(dir: string, trip: TripDetail): Promise<AutoBookAssets> {
  const files = new Set(await readdir(dir).catch(() => [] as string[]));
  const assets: AutoBookAssets = {};
  if (files.has('karte-links.svg') && files.has('karte-rechts.svg')) {
    assets.map = { left: 'karte-links.svg', right: 'karte-rechts.svg' };
  }
  const locators: Record<string, string> = {};
  for (const [i, entry] of trip.entries.entries()) {
    const file = `ort-${String(i + 1).padStart(3, '0')}.svg`;
    if (files.has(file)) locators[entry.id] = file;
  }
  assets.locators = locators;
  return assets;
}
