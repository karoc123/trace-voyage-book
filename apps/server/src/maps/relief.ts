// Geländeschummerung für die Karten (PLAN.md 7.2 „Geländeschummerung“, Phase 5).
//
// Quelle: Natural Earth „Shaded Relief“ 1:10m, hohe Auflösung (SR_HR, 21600 × 10800 px,
// 1 Bogenminute je Pixel, Graustufen). Gemeinfrei wie alle Natural-Earth-Daten
// (https://www.naturalearthdata.com/about/terms-of-use/), also ohne Auflagen druckbar.
// Das Zip (≈ 44 MB) wird einmalig nach CACHE_DIR/natural-earth/ geladen, das TIFF daraus entpackt
// und als gekacheltes, deflate-komprimiertes TIFF abgelegt (schneller Ausschnitt, weniger Platz).
// `MAP_DOWNLOAD=0`: kein Download; fehlt der Cache, entfällt nur die Schummerung.

import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createInflateRaw } from 'node:zlib';
import sharp from 'sharp';

export const RELIEF_URL = 'https://naciscdn.org/naturalearth/10m/raster/SR_HR.zip';
const RELIEF_FILE = 'ne_10m_sr_hr.tif';
/** Grauwert flacher Flächen im SR_HR-Raster (Modus über Ebenen und Meer). */
const FLAT = 206;

async function exists(file: string): Promise<boolean> {
  try {
    return (await stat(file)).size > 0;
  } catch {
    return false;
  }
}

/**
 * Entpackt einen Eintrag aus einem Zip-Archiv (nur „stored“ und „deflate“, kein Zip64), ohne
 * externe Werkzeuge. Liest das zentrale Verzeichnis am Dateiende.
 */
export async function extractZipEntry(
  zipFile: string,
  match: (name: string) => boolean,
  target: string,
): Promise<string> {
  const fh = await open(zipFile, 'r');
  try {
    const { size } = await fh.stat();
    const tailLen = Math.min(size, 65_557);
    const tail = Buffer.alloc(tailLen);
    await fh.read(tail, 0, tailLen, size - tailLen);
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('Kein Zip-Archiv (Verzeichnisende fehlt)');
    const count = tail.readUInt16LE(eocd + 10);
    const dirSize = tail.readUInt32LE(eocd + 12);
    const dirOffset = tail.readUInt32LE(eocd + 16);
    const dir = Buffer.alloc(dirSize);
    await fh.read(dir, 0, dirSize, dirOffset);
    let p = 0;
    for (let n = 0; n < count; n++) {
      if (dir.readUInt32LE(p) !== 0x02014b50) throw new Error('Zip-Verzeichnis beschädigt');
      const method = dir.readUInt16LE(p + 10);
      const compSize = dir.readUInt32LE(p + 20);
      const nameLen = dir.readUInt16LE(p + 28);
      const extraLen = dir.readUInt16LE(p + 30);
      const commentLen = dir.readUInt16LE(p + 32);
      const localOffset = dir.readUInt32LE(p + 42);
      const name = dir.toString('utf8', p + 46, p + 46 + nameLen);
      p += 46 + nameLen + extraLen + commentLen;
      if (!match(name)) continue;
      const local = Buffer.alloc(30);
      await fh.read(local, 0, 30, localOffset);
      if (local.readUInt32LE(0) !== 0x04034b50) throw new Error('Zip-Eintrag beschädigt');
      const start = localOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
      const input = createReadStream(zipFile, { start, end: start + compSize - 1 });
      const out = createWriteStream(target);
      if (method === 8) await pipeline(input, createInflateRaw(), out);
      else if (method === 0) await pipeline(input, out);
      else throw new Error(`Zip-Kompression ${method} nicht unterstützt`);
      return name;
    }
    throw new Error('Eintrag nicht im Zip-Archiv');
  } finally {
    await fh.close();
  }
}

/**
 * Pfad zum Relief-Raster im Cache; lädt es bei Bedarf (außer `offline`). `null`, wenn es fehlt
 * und nicht geladen werden darf oder kann – die Karte entsteht dann ohne Schummerung.
 */
export async function ensureRelief(
  cacheDir: string,
  opts: { fetch?: typeof fetch; log?: (msg: string) => void; offline?: boolean } = {},
): Promise<string | null> {
  const dir = path.join(cacheDir, 'natural-earth');
  const file = path.join(dir, RELIEF_FILE);
  if (await exists(file)) return file;
  if (opts.offline) return null;
  await mkdir(dir, { recursive: true });
  const zip = path.join(dir, `SR_HR.${process.pid}.zip`);
  const raw = path.join(dir, `SR_HR.${process.pid}.tif`);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    opts.log?.('Lade Natural Earth Relief (SR_HR, ≈ 44 MB) …');
    const res = await (opts.fetch ?? fetch)(RELIEF_URL);
    if (!res.ok) throw new Error(`Natural Earth Relief: HTTP ${res.status}`);
    await writeFile(zip, Buffer.from(await res.arrayBuffer()));
    await extractZipEntry(zip, (n) => /(^|\/)SR_HR\.tif$/i.test(n), raw);
    await rm(zip, { force: true });
    await sharp(raw, { limitInputPixels: false })
      .toColourspace('b-w')
      .tiff({ compression: 'deflate', tile: true, tileWidth: 512, tileHeight: 512, predictor: 'horizontal' })
      .toFile(tmp);
    await rename(tmp, file);
    return file;
  } catch (err) {
    opts.log?.(`Relief übersprungen: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  } finally {
    await rm(zip, { force: true });
    await rm(raw, { force: true });
    await rm(tmp, { force: true });
  }
}

export type GeoBox = { lon0: number; lat0: number; lon1: number; lat1: number };
/** Farbstufen der Schummerung: Schatten, Grundton (flach), Licht. */
export type ReliefTones = { shadow: string; base: string; light: string };

const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};

/** Färbt ein Graustufen-Relief: flach = Grundton, dunkler → Schatten, heller → Licht. */
export function tintRelief(gray: Uint8Array, tones: ReliefTones, strength = 1): Buffer {
  const [s, b, l] = [rgb(tones.shadow), rgb(tones.base), rgb(tones.light)];
  const lut = Buffer.alloc(256 * 3);
  for (let g = 0; g < 256; g++) {
    // Schatten bis Grauwert ≈ 70 voll, Licht bis ≈ 245 voll
    const t =
      g < FLAT
        ? Math.min(1, ((FLAT - g) / (FLAT - 70)) * strength)
        : Math.min(1, ((g - FLAT) / (245 - FLAT)) * strength);
    const to = g < FLAT ? s : l;
    for (let c = 0; c < 3; c++) lut[g * 3 + c] = Math.round(b[c]! + (to[c]! - b[c]!) * t);
  }
  const out = Buffer.alloc(gray.length * 3);
  for (let i = 0; i < gray.length; i++) {
    const o = gray[i]! * 3;
    out[i * 3] = lut[o]!;
    out[i * 3 + 1] = lut[o + 1]!;
    out[i * 3 + 2] = lut[o + 2]!;
  }
  return out;
}

/**
 * Ausschnitt des Reliefs als deckendes JPEG (Daten-URL) mit etwa `widthPx × heightPx` und dem
 * tatsächlich ausgeschnittenen Bereich (`box`, auf Rasterpixel gerundet).
 * Die Kartenprojektion ist linear in Länge und Breite, also passt ein gestreckter Ausschnitt
 * des (plattkarten-)Rasters genau. Ausschnitte über die Datumsgrenze gibt es nicht.
 */
export async function reliefImage(
  file: string,
  box: GeoBox,
  widthPx: number,
  heightPx: number,
  tones: ReliefTones,
  strength = 1,
): Promise<{ href: string; box: GeoBox } | null> {
  const W = 21600;
  const H = 10800;
  const x0 = Math.max(0, Math.floor(((box.lon0 + 180) / 360) * W));
  const x1 = Math.min(W, Math.ceil(((box.lon1 + 180) / 360) * W));
  const y0 = Math.max(0, Math.floor(((90 - box.lat1) / 180) * H));
  const y1 = Math.min(H, Math.ceil(((90 - box.lat0) / 180) * H));
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  const { data, info } = await sharp(file, { limitInputPixels: false })
    .extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 })
    .resize({ width: Math.round(widthPx), height: Math.round(heightPx), fit: 'fill', kernel: 'cubic' })
    .toColourspace('b-w')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const gray =
    info.channels === 1
      ? data
      : Uint8Array.from({ length: info.width * info.height }, (_, i) => data[i * info.channels]!);
  const color = tintRelief(gray, tones, strength);
  const jpeg = await sharp(color, { raw: { width: info.width, height: info.height, channels: 3 } })
    .jpeg({ quality: 82, chromaSubsampling: '4:4:4' })
    .toBuffer();
  return {
    href: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
    // tatsächlich ausgeschnittener Bereich (auf ganze Rasterpixel gerundet)
    box: {
      lon0: (x0 / W) * 360 - 180,
      lon1: (x1 / W) * 360 - 180,
      lat1: 90 - (y0 / H) * 180,
      lat0: 90 - (y1 / H) * 180,
    },
  };
}
