// Bildanalyse (Pixelmaße, automatischer Fokuspunkt) und Bildderivate mit Platten-Cache.
//
// - Pixelmaße und Fokuspunkt werden je Trip in `CACHE_DIR/meta/<tripId>.json` gemerkt, Schlüssel ist
//   der Pfad relativ zum Trip plus Größe und Änderungszeit der Datei. Ersetzt jemand ein Bild im
//   Data-Repo unter gleichem Namen (PLAN.md 1, „Originalbilder“), wird es beim nächsten Laden neu
//   vermessen.
// - Derivate liegen unter `CACHE_DIR/derivatives/<tripId>/…`, der Dateiname ist ein Hash aus Pfad,
//   Größe, Änderungszeit, Breite und Overlay. Veraltete Derivate bleiben liegen (Cache darf gelöscht werden).
// - Alle sharp-Aufgaben laufen über einen gemeinsamen Limiter (Raspberry Pi 5: wenig RAM).

import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { FocalPoint } from '@tvb/core';
import { createLimiter, type Limiter } from '../limit.ts';

/** Feste Derivat-Breiten; angefragte Breiten werden auf die nächstgrößere aufgerundet. */
export const DERIVATIVE_WIDTHS = [160, 320, 640, 1280, 1920, 2560] as const;
/**
 * `bottom-dark`: Verlauf nach unten dunkel (Textlesbarkeit auf Bildern).
 * `blur-band`: senkrecht gespiegelt, stark verwischt und abgedunkelt – Fortsetzung eines Fotos als
 * Hintergrund für Text (Cover-Vorderseite). Wird in geringer Auflösung gerechnet.
 */
export const OVERLAYS = ['bottom-dark', 'blur-band'] as const;
export type Overlay = (typeof OVERLAYS)[number];

/** Erhöhen, wenn sich die Derivat-Erzeugung ändert (macht alte Cache-Einträge ungültig). */
const DERIVATIVE_VERSION = 1;
const META_CACHE_VERSION = 2;
/** Version je Overlay (geht nur ab 2 in den Cache-Schlüssel ein, damit alte Derivate gültig bleiben). */
const OVERLAY_VERSION: Record<Overlay, number> = { 'bottom-dark': 1, 'blur-band': 2 };
/** Größte Breite für `blur-band` – die Unschärfe braucht keine Druckauflösung. */
const BLUR_BAND_MAX_WIDTH = 1000;
const JPEG_QUALITY = 82;

/**
 * `luma`: mittlere Helligkeit 0–1, `contrast`: Standardabweichung der Helligkeit 0–1 (Schärfe- und
 * Motivhinweis für den Titelbild-Vorschlag).
 */
export type ImageInfo = { width: number; height: number; focal: FocalPoint; luma?: number; contrast?: number };

type CachedInfo = ImageInfo & { size: number; mtimeMs: number };
type TripMetaCache = { version: number; images: Record<string, CachedInfo> };

export function snapWidth(requested: number): number {
  return DERIVATIVE_WIDTHS.find((w) => w >= requested) ?? DERIVATIVE_WIDTHS[DERIVATIVE_WIDTHS.length - 1]!;
}

function overlayKey(overlay: Overlay | undefined): string {
  if (!overlay) return '';
  const v = OVERLAY_VERSION[overlay];
  return v > 1 ? `${overlay}@${v}` : overlay;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Fokuspunkt mit der Attention-Strategie von sharp/libvips: Auf einer verkleinerten Kopie werden
 * ein schmaler senkrechter und ein flacher waagerechter Ausschnitt „aufmerksamkeitsbasiert“
 * platziert; deren Lage ergibt x und y.
 */
function lumaStats(data: Buffer, channels: number): { luma: number; contrast: number } {
  let sum = 0;
  let sq = 0;
  const n = Math.floor(data.length / channels);
  for (let i = 0; i < n; i++) {
    const o = i * channels;
    const y =
      channels >= 3 ? (0.2126 * data[o]! + 0.7152 * data[o + 1]! + 0.0722 * data[o + 2]!) / 255 : data[o]! / 255;
    sum += y;
    sq += y * y;
  }
  const mean = n > 0 ? sum / n : 0;
  const variance = n > 0 ? Math.max(0, sq / n - mean * mean) : 0;
  return { luma: round4(mean), contrast: round4(Math.sqrt(variance)) };
}

async function detectFocal(file: string): Promise<Required<ImageInfo>> {
  const meta = await sharp(file).metadata();
  const width = meta.autoOrient.width;
  const height = meta.autoOrient.height;
  if (!width || !height) throw new Error('Bildmaße unbekannt');

  const { data, info } = await sharp(file)
    .rotate()
    .resize(256, 256, { fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const raw = { raw: { width: info.width, height: info.height, channels: info.channels } };
  const strip = 4;
  const vertical = await sharp(data, raw)
    .resize(Math.min(strip, info.width), info.height, { fit: 'cover', position: 'attention' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const horizontal = await sharp(data, raw)
    .resize(info.width, Math.min(strip, info.height), { fit: 'cover', position: 'attention' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const left = -(vertical.info.cropOffsetLeft ?? 0);
  const top = -(horizontal.info.cropOffsetTop ?? 0);
  return {
    width,
    height,
    ...lumaStats(data, info.channels),
    focal: {
      x: round4(clamp01((left + Math.min(strip, info.width) / 2) / info.width)),
      y: round4(clamp01((top + Math.min(strip, info.height) / 2) / info.height)),
    },
  };
}

function bottomDarkSvg(width: number, height: number): Buffer {
  // Verlauf wird ins Bild eingerechnet; das Ergebnis-JPEG hat keinen Alphakanal (PLAN.md 3.2).
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0.5" stop-color="#000" stop-opacity="0"/>' +
      '<stop offset="1" stop-color="#000" stop-opacity="0.6"/>' +
      '</linearGradient></defs>' +
      `<rect width="${width}" height="${height}" fill="url(#g)"/></svg>`,
  );
}

async function writeAtomic(file: string, data: Buffer | string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, file);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

export type ImageServiceOptions = {
  /** Wurzel der Trips im Data-Repo (`<DATA_DIR>/trips`). */
  tripsDir: string;
  cacheDir: string;
  concurrency: number;
  onError?: (err: unknown, file: string) => void;
};

export type Derivative = { kind: 'original' | 'derivative'; file: string; etag: string };

export class ImageService {
  private readonly limit: Limiter;
  private readonly metaCaches = new Map<string, Promise<TripMetaCache>>();
  private readonly dirty = new Set<string>();
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor(private readonly opts: ImageServiceOptions) {
    this.limit = createLimiter(opts.concurrency);
    // Kein libvips-Dateicache: ersetzte Originale werden sofort gesehen, weniger RAM auf dem Pi.
    sharp.cache(false);
  }

  private metaCacheFile(tripId: string): string {
    return path.join(this.opts.cacheDir, 'meta', `${tripId}.json`);
  }

  private loadMetaCache(tripId: string): Promise<TripMetaCache> {
    let cache = this.metaCaches.get(tripId);
    if (!cache) {
      cache = readFile(this.metaCacheFile(tripId), 'utf8')
        .then((raw) => {
          const parsed = JSON.parse(raw) as TripMetaCache;
          return parsed.version === META_CACHE_VERSION && typeof parsed.images === 'object'
            ? parsed
            : { version: META_CACHE_VERSION, images: {} };
        })
        .catch(() => ({ version: META_CACHE_VERSION, images: {} }));
      this.metaCaches.set(tripId, cache);
    }
    return cache;
  }

  /** Schreibt den Meta-Cache eines Trips, falls sich etwas geändert hat. */
  async flush(tripId: string): Promise<void> {
    if (!this.dirty.has(tripId)) return;
    this.dirty.delete(tripId);
    const cache = await this.loadMetaCache(tripId);
    await writeAtomic(this.metaCacheFile(tripId), JSON.stringify(cache));
  }

  private dedupe<T>(key: string, task: () => Promise<T>): Promise<T> {
    const running = this.inflight.get(key) as Promise<T> | undefined;
    if (running) return running;
    const promise = task().finally(() => this.inflight.delete(key));
    this.inflight.set(key, promise);
    return promise;
  }

  /**
   * Pixelmaße (nach EXIF-Ausrichtung) und Fokuspunkt eines Bildes. `relPath` ist relativ zum
   * Trip-Verzeichnis. `null`, wenn die Datei fehlt oder nicht lesbar ist.
   */
  async info(tripId: string, relPath: string): Promise<ImageInfo | null> {
    const file = path.join(this.opts.tripsDir, tripId, relPath);
    let st;
    try {
      st = await stat(file);
    } catch {
      return null;
    }
    const cache = await this.loadMetaCache(tripId);
    const hit = cache.images[relPath];
    if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) {
      return {
        width: hit.width,
        height: hit.height,
        focal: hit.focal,
        ...(hit.luma !== undefined ? { luma: hit.luma } : {}),
        ...(hit.contrast !== undefined ? { contrast: hit.contrast } : {}),
      };
    }
    return this.dedupe(`info:${file}:${st.size}:${st.mtimeMs}`, async () => {
      try {
        const result = await this.limit(() => detectFocal(file));
        cache.images[relPath] = { ...result, size: st.size, mtimeMs: st.mtimeMs };
        this.dirty.add(tripId);
        return result;
      } catch (err) {
        this.opts.onError?.(err, file);
        return null;
      }
    });
  }

  /** Schreibt alle geänderten Meta-Caches (z. B. beim Beenden). */
  async flushAll(): Promise<void> {
    await Promise.all([...this.dirty].map((tripId) => this.flush(tripId)));
  }

  /** Analysiert viele Bilder eines Trips (begrenzt parallel) und schreibt danach den Cache. */
  async infoMany(tripId: string, relPaths: string[]): Promise<Map<string, ImageInfo | null>> {
    const results = await Promise.all(relPaths.map(async (p) => [p, await this.info(tripId, p)] as const));
    await this.flush(tripId);
    return new Map(results);
  }

  /**
   * Liefert die auszuliefernde Datei: das Original (ohne Breite und ohne Overlay oder wenn das
   * Original nicht breiter als die gewünschte Stufe ist) oder ein JPEG-Derivat aus dem Cache.
   * Derivate sind immer deckend (Alpha auf Weiß gerechnet).
   */
  async derivative(
    tripId: string,
    relPath: string,
    opts: { width?: number | undefined; overlay?: Overlay | undefined; forceJpeg?: boolean | undefined },
  ): Promise<Derivative | null> {
    const file = path.join(this.opts.tripsDir, tripId, relPath);
    let st;
    try {
      st = await stat(file);
      if (!st.isFile()) return null;
    } catch {
      return null;
    }
    const originalEtag = `"o-${st.size.toString(36)}-${Math.trunc(st.mtimeMs).toString(36)}"`;
    // `forceJpeg`: auch ohne Breite und Overlay ein JPEG liefern (Druck von PNG/WebP/AVIF-Originalen).
    const keepOriginal = opts.overlay === undefined && !opts.forceJpeg;
    if (opts.width === undefined && keepOriginal) {
      return { kind: 'original', file, etag: originalEtag };
    }

    const info = await this.info(tripId, relPath);
    if (!info) return null;
    let width = opts.width === undefined ? info.width : snapWidth(opts.width);
    if (width >= info.width) {
      if (keepOriginal) return { kind: 'original', file, etag: originalEtag };
      width = info.width;
    }
    if (opts.overlay === 'blur-band') width = Math.min(width, BLUR_BAND_MAX_WIDTH);

    const key = createHash('sha1')
      .update([DERIVATIVE_VERSION, tripId, relPath, st.size, st.mtimeMs, width, overlayKey(opts.overlay)].join('|'))
      .digest('hex');
    const out = path.join(this.opts.cacheDir, 'derivatives', tripId, key.slice(0, 2), `${key}.jpg`);
    const result: Derivative = { kind: 'derivative', file: out, etag: `"d-${key.slice(0, 20)}"` };
    try {
      await stat(out);
      return result;
    } catch {
      // noch nicht im Cache
    }
    await this.dedupe(`derivative:${key}`, () =>
      this.limit(async () => {
        let pipeline = sharp(file)
          .rotate()
          .resize({ width, withoutEnlargement: true })
          .flatten({ background: '#ffffff' });
        if (opts.overlay === 'bottom-dark') {
          const { data, info: rawInfo } = await pipeline.raw().toBuffer({ resolveWithObject: true });
          pipeline = sharp(data, {
            raw: { width: rawInfo.width, height: rawInfo.height, channels: rawInfo.channels },
          }).composite([{ input: bottomDarkSvg(rawInfo.width, rawInfo.height) }]);
        } else if (opts.overlay === 'blur-band') {
          // Eigene Stufe, damit flip/blur auf dem verkleinerten Bild laufen.
          const { data, info: rawInfo } = await pipeline.raw().toBuffer({ resolveWithObject: true });
          pipeline = sharp(data, {
            raw: { width: rawInfo.width, height: rawInfo.height, channels: rawInfo.channels },
          })
            .flip()
            .blur(Math.max(1, rawInfo.width / 22))
            .modulate({ brightness: 0.48, saturation: 0.75 });
        }
        const buffer = await pipeline.removeAlpha().jpeg({ quality: JPEG_QUALITY }).toBuffer();
        await writeAtomic(out, buffer);
      }),
    );
    return result;
  }
}
