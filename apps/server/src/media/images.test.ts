import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ImageService, snapWidth } from './images.ts';

let tmp: string;
let tripsDir: string;
let cacheDir: string;

/** Dunkle Fläche mit hellem, gesättigtem Kreis an bekannter Stelle (synthetisch). */
async function testImage(width: number, height: number, cx: number, cy: number, format: 'jpeg' | 'png' = 'jpeg') {
  const r = Math.round(Math.min(width, height) * 0.1);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#334455"/><circle cx="${cx * width}" cy="${cy * height}" r="${r}" fill="#ff8800"/></svg>`;
  const img = sharp(Buffer.from(svg)).removeAlpha();
  return format === 'png' ? img.png().toBuffer() : img.jpeg({ quality: 85 }).toBuffer();
}

beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'tvb-images-'));
  tripsDir = path.join(tmp, 'trips');
  cacheDir = path.join(tmp, 'cache');
  const media = path.join(tripsDir, 't1', 'entries', 'e1', 'media');
  await mkdir(media, { recursive: true });
  await writeFile(path.join(media, 'quer.jpg'), await testImage(1440, 810, 0.8, 0.3));
  await writeFile(path.join(media, 'hoch.png'), await testImage(810, 1440, 0.25, 0.75, 'png'));
  await writeFile(path.join(media, 'kaputt.jpg'), 'kein Bild');
  // EXIF-Ausrichtung 6 (90° gedreht): gespeichert 1440×810, angezeigt 810×1440.
  await writeFile(
    path.join(media, 'gedreht.jpg'),
    await sharp(await testImage(1440, 810, 0.5, 0.5))
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer(),
  );
});

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const rel = (name: string) => `entries/e1/media/${name}`;

describe('snapWidth', () => {
  it('rundet auf feste Stufen auf und begrenzt nach oben', () => {
    expect(snapWidth(1)).toBe(160);
    expect(snapWidth(320)).toBe(320);
    expect(snapWidth(321)).toBe(640);
    expect(snapWidth(99999)).toBe(2560);
  });
});

describe('ImageService', () => {
  it('ermittelt Pixelmaße und einen Fokuspunkt nahe am Motiv', async () => {
    const images = new ImageService({ tripsDir, cacheDir, concurrency: 2 });
    const quer = await images.info('t1', rel('quer.jpg'));
    expect(quer).toMatchObject({ width: 1440, height: 810 });
    expect(quer!.focal.x).toBeCloseTo(0.8, 1);
    expect(quer!.focal.y).toBeCloseTo(0.3, 1);
    const hoch = await images.info('t1', rel('hoch.png'));
    expect(hoch).toMatchObject({ width: 810, height: 1440 });
    expect(hoch!.focal.x).toBeCloseTo(0.25, 1);
    expect(hoch!.focal.y).toBeCloseTo(0.75, 1);
  });

  it('berücksichtigt die EXIF-Ausrichtung', async () => {
    const images = new ImageService({ tripsDir, cacheDir, concurrency: 1 });
    expect(await images.info('t1', rel('gedreht.jpg'))).toMatchObject({ width: 810, height: 1440 });
  });

  it('liefert null für fehlende und kaputte Bilder', async () => {
    const errors: string[] = [];
    const images = new ImageService({ tripsDir, cacheDir, concurrency: 1, onError: (_e, f) => errors.push(f) });
    expect(await images.info('t1', rel('fehlt.jpg'))).toBeNull();
    expect(await images.info('t1', rel('kaputt.jpg'))).toBeNull();
    expect(errors).toHaveLength(1);
  });

  it('cacht Analysen auf Platte und erkennt ersetzte Originale', async () => {
    const dir = path.join(tripsDir, 't2', 'entries', 'e1', 'media');
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, 'bild.jpg');
    await writeFile(file, await testImage(1440, 810, 0.2, 0.5));

    const first = new ImageService({ tripsDir, cacheDir, concurrency: 1 });
    const results = await first.infoMany('t2', [rel('bild.jpg')]);
    expect(results.get(rel('bild.jpg'))).toMatchObject({ width: 1440 });
    const cacheFile = path.join(cacheDir, 'meta', 't2.json');
    const cached = JSON.parse(await readFile(cacheFile, 'utf8')) as { images: Record<string, { width: number }> };
    expect(cached.images[rel('bild.jpg')]?.width).toBe(1440);

    // Manipulierter Cache-Eintrag wird verwendet, solange Größe und mtime passen …
    cached.images[rel('bild.jpg')]!.width = 1234;
    await writeFile(cacheFile, JSON.stringify(cached));
    expect((await new ImageService({ tripsDir, cacheDir, concurrency: 1 }).info('t2', rel('bild.jpg')))?.width).toBe(
      1234,
    );

    // … ein ersetztes Original (gleicher Name, andere Datei) wird neu vermessen.
    await writeFile(file, await testImage(1080, 1440, 0.5, 0.5));
    const later = new Date(Date.now() + 5000);
    await utimes(file, later, later);
    expect(await new ImageService({ tripsDir, cacheDir, concurrency: 1 }).info('t2', rel('bild.jpg'))).toMatchObject({
      width: 1080,
      height: 1440,
    });
  });

  it('liefert ohne Breite das Original und mit Breite ein gecachtes JPEG-Derivat', async () => {
    const images = new ImageService({ tripsDir, cacheDir, concurrency: 2 });
    const original = await images.derivative('t1', rel('hoch.png'), {});
    expect(original?.kind).toBe('original');
    expect(original?.file.endsWith('hoch.png')).toBe(true);

    const d = await images.derivative('t1', rel('hoch.png'), { width: 300 });
    expect(d?.kind).toBe('derivative');
    const meta = await sharp(d!.file).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 320, height: 569, hasAlpha: false });

    const mtime = (await stat(d!.file)).mtimeMs;
    const again = await images.derivative('t1', rel('hoch.png'), { width: 320 });
    expect(again?.file).toBe(d!.file);
    expect((await stat(again!.file)).mtimeMs).toBe(mtime);
  });

  it('liefert das Original, wenn die Stufe nicht kleiner als das Bild ist', async () => {
    const images = new ImageService({ tripsDir, cacheDir, concurrency: 1 });
    expect((await images.derivative('t1', rel('quer.jpg'), { width: 2000 }))?.kind).toBe('original');
  });

  it('rechnet das Overlay ins Bild ein (unten dunkler, ohne Alphakanal)', async () => {
    const images = new ImageService({ tripsDir, cacheDir, concurrency: 1 });
    const d = await images.derivative('t1', rel('quer.jpg'), { width: 640, overlay: 'bottom-dark' });
    const plain = await images.derivative('t1', rel('quer.jpg'), { width: 640 });
    expect(d?.file).not.toBe(plain?.file);
    const stats = async (file: string) => {
      const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
      const px = (x: number, y: number) => data[(y * info.width + x) * info.channels]!;
      return { top: px(5, 5), bottom: px(5, info.height - 5), channels: info.channels };
    };
    const withOverlay = await stats(d!.file);
    const without = await stats(plain!.file);
    expect(withOverlay.channels).toBe(3);
    expect(Math.abs(withOverlay.top - without.top)).toBeLessThan(6);
    expect(withOverlay.bottom).toBeLessThan(without.bottom - 10);
  });

  it('rechnet das Blur-Band: gespiegelt, verwischt, dunkler, deckend', async () => {
    const images = new ImageService({ tripsDir, cacheDir, concurrency: 1 });
    const d = await images.derivative('t1', rel('quer.jpg'), { width: 640, overlay: 'blur-band' });
    const plain = await images.derivative('t1', rel('quer.jpg'), { width: 640 });
    const read = async (file: string) => sharp(file).raw().toBuffer({ resolveWithObject: true });
    const band = await read(d!.file);
    const orig = await read(plain!.file);
    expect(band.info.channels).toBe(3);
    expect(band.info.width).toBe(orig.info.width);
    const mean = (r: { data: Buffer }) => r.data.reduce((a, b) => a + b, 0) / r.data.length;
    expect(mean(band)).toBeLessThan(mean(orig) * 0.75);
    // Kreis (orange, oben rechts bei y=0.3) liegt gespiegelt unten (y≈0.7): dort ist Rot höher.
    const red = (r: Awaited<ReturnType<typeof read>>, fx: number, fy: number) => {
      const x = Math.round(fx * r.info.width);
      const y = Math.round(fy * r.info.height);
      return r.data[(y * r.info.width + x) * r.info.channels]!;
    };
    expect(red(band, 0.8, 0.7)).toBeGreaterThan(red(band, 0.8, 0.3) + 20);
  });

  it('liefert Helligkeit und Kontrast in der Analyse', async () => {
    const images = new ImageService({ tripsDir, cacheDir, concurrency: 1 });
    const quer = await images.info('t1', rel('quer.jpg'));
    expect(quer!.luma).toBeGreaterThan(0.15);
    expect(quer!.luma).toBeLessThan(0.5);
    expect(quer!.contrast).toBeGreaterThan(0.02);
  });

  it('erzeugt gleichzeitig angefragte Derivate nur einmal', async () => {
    const images = new ImageService({ tripsDir, cacheDir: path.join(tmp, 'cache-parallel'), concurrency: 1 });
    const all = await Promise.all(
      Array.from({ length: 5 }, () => images.derivative('t1', rel('quer.jpg'), { width: 160 })),
    );
    expect(new Set(all.map((d) => d?.file)).size).toBe(1);
  });
});
