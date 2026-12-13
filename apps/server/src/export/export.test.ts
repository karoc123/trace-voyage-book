import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName, PDFNumber, StandardFonts } from 'pdf-lib';
import type { Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDemoBook, getFormat, mmToPt } from '@tvb/core';
import { generateFixture } from '@tvb/fixtures';
import { buildApp, internalBaseUrl } from '../app.ts';
import { BookStore } from '../books/store.ts';
import { DataRepoReader } from '../data/reader.ts';
import { ImageService } from '../media/images.ts';
import { runCoverExport, runExport } from '../routes/export.ts';
import { enrichTrip } from '../routes/trips.ts';
import { launchBrowser } from './exporter.ts';
import { JobQueue } from './jobs.ts';
import { PdfMerger } from './merge.ts';
import { checkPdf } from './pdfCheck.ts';

const quadrat = getFormat('epubli-quadrat-205');
const chromiumSize = 598.08; // so liefert Chromium 211 mm

async function chromiumLikePdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++)
    doc.addPage([chromiumSize, chromiumSize]).drawRectangle({ x: 10, y: 10, width: 50, height: 50 });
  return doc.save();
}

describe('PdfMerger', () => {
  it('bringt Seiten auf das exakte Format und setzt Trim- und BleedBox', async () => {
    const merger = await PdfMerger.create(quadrat, { title: 'Test', author: 'Erika Muster' });
    expect(await merger.append(await chromiumLikePdf(20))).toBe(20);
    expect(await merger.append(await chromiumLikePdf(20))).toBe(20);
    const bytes = await merger.save();
    const doc = await PDFDocument.load(bytes);
    const page = doc.getPage(39);
    expect(page.getMediaBox().width).toBeCloseTo(598.11, 2);
    expect(page.getTrimBox().x).toBeCloseTo(mmToPt(3), 3);
    expect(page.getTrimBox().width).toBeCloseTo(mmToPt(205), 3);
    expect(page.getBleedBox().width).toBeCloseTo(598.11, 2);
    expect(doc.getTitle()).toBe('Test');

    const check = await checkPdf(bytes, quadrat);
    expect(check.issues).toEqual([]);
    expect(check.ok).toBe(true);
  });
});

describe('checkPdf', () => {
  it('findet falsche Größe, falsche Seitenzahl, fehlende Einbettung und Transparenz', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([500, 500]);
    page.drawText('Hallo', { font, x: 20, y: 20, opacity: 0.5 });
    const bytes = await doc.save();
    const check = await checkPdf(bytes, quadrat);
    expect(check.ok).toBe(false);
    expect(check.issues.join('\n')).toMatch(/Seitengröße 500/);
    expect(check.issues.join('\n')).toMatch(/too-few/);
    expect(check.fonts).toEqual([{ name: 'Helvetica', subtype: 'Type1', embedded: false }]);
    expect(check.transparency.some((t) => t.includes('/ca 0.5'))).toBe(true);
  });

  it('erkennt Soft-Masken und Mischmodi', async () => {
    const doc = await PDFDocument.create();
    const gs = doc.context.obj({ Type: 'ExtGState', BM: 'Multiply', CA: PDFNumber.of(1) });
    doc.context.register(gs);
    const img = doc.context.flateStream(new Uint8Array(3), {
      Type: 'XObject',
      Subtype: 'Image',
      Width: 1,
      Height: 1,
      BitsPerComponent: 8,
      ColorSpace: 'DeviceRGB',
    });
    img.dict.set(PDFName.of('SMask'), doc.context.register(doc.context.flateStream(new Uint8Array(1))));
    doc.context.register(img);
    doc.addPage([598.11, 598.11]);
    const check = await checkPdf(await doc.save(), quadrat);
    expect(check.transparency.some((t) => t.includes('/BM Multiply'))).toBe(true);
    expect(check.transparency.some((t) => t.includes('SMask'))).toBe(true);
    expect(check.images).toMatchObject({ total: 1, jpeg: 0, other: 1 });
  });
});

describe('JobQueue', () => {
  it('führt Jobs nacheinander aus und meldet Fehler', async () => {
    const order: string[] = [];
    const queue = new JobQueue();
    const slow = queue.enqueue('a', 'b1', async () => {
      order.push('a-start');
      await new Promise((r) => setTimeout(r, 20));
      order.push('a-end');
      return 1;
    });
    const failing = queue.enqueue('b', 'b1', async () => {
      order.push('b');
      throw new Error('kaputt');
    });
    expect(queue.get(slow.id)?.state).toBe('queued');
    await queue.idle();
    expect(order).toEqual(['a-start', 'a-end', 'b']);
    expect(queue.get(slow.id)).toMatchObject({ state: 'done', result: 1 });
    expect(queue.get(failing.id)).toMatchObject({ state: 'failed', error: 'kaputt' });
  });
});

// Ende-zu-Ende mit Chromium und gebauter SPA; wird übersprungen, wenn eins davon fehlt
// (`pnpm exec playwright install chromium` bzw. `pnpm build`).
const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../web/dist');

describe('Export Ende-zu-Ende', () => {
  let root: string;
  let browser: Browser | null = null;

  beforeAll(async () => {
    if (!existsSync(path.join(webDist, 'index.html'))) return;
    try {
      browser = await launchBrowser();
    } catch {
      browser = null;
    }
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it('erzeugt aus den Fixtures ein prüfbares 40-Seiten-PDF mit unveränderten JPEGs', async (ctx) => {
    if (!browser) return ctx.skip();
    root = await mkdtemp(path.join(os.tmpdir(), 'tvb-export-'));
    const fixture = await generateFixture({ outDir: path.join(root, 'data') });
    const config = {
      host: '127.0.0.1',
      port: 0,
      dataDir: path.join(root, 'data'),
      booksDir: path.join(root, 'books'),
      cacheDir: path.join(root, 'cache'),
      webDistDir: webDist,
      imageConcurrency: 2,
      mapDownload: false,
    };
    const reader = new DataRepoReader(config.dataDir);
    const images = new ImageService({ tripsDir: reader.tripsDir, cacheDir: config.cacheDir, concurrency: 2 });
    const trip = await enrichTrip((await reader.readTrip(fixture.tripId))!, images);
    const store = new BookStore(config.booksDir);
    await store.save(buildDemoBook({ id: 'durchstich40', trip }));

    const app = await buildApp(config);
    await app.listen({ host: '127.0.0.1', port: 0 });
    try {
      const result = await runExport({ store, baseUrl: () => internalBaseUrl(app) }, 'durchstich40', {
        contactSheet: true,
      });
      expect(result.check.issues).toEqual([]);
      expect(result.check.pageCount).toBe(40);
      expect(result.check.pageSizesPt).toEqual([{ w: 598.11, h: 598.11 }]);
      expect(result.check.fonts.length).toBeGreaterThan(0);
      expect(result.check.fonts.every((f) => f.embedded && f.subtype !== 'Type3')).toBe(true);
      expect(await store.listBackups('durchstich40')).toHaveLength(1);

      // JPEG-Durchreichung: Bilddaten im PDF sind byte-identisch mit den Originalen.
      const pdf = await readFile(path.join(config.booksDir, 'durchstich40', 'exports', 'innenteil.pdf'));
      const check = await checkPdf(pdf, quadrat);
      const originals = new Set<string>();
      for (const entry of trip.entries) {
        const dir = path.join(reader.tripsDir, trip.id, 'entries', entry.id, 'media');
        for (const { name } of entry.media.filter((m) => /\.jpe?g$/i.test(m.name))) {
          originals.add(
            createHash('md5')
              .update(await readFile(path.join(dir, name)))
              .digest('hex'),
          );
        }
      }
      const passed = check.images.jpegMd5.filter((h) => originals.has(h));
      expect(passed.length).toBeGreaterThan(30);
      expect(existsSync(path.join(config.booksDir, 'durchstich40', 'exports', 'kontaktbogen.png'))).toBe(true);

      // Umschlag: ohne Maße gesperrt, mit Maßen ein Bogen in exakt dieser Größe
      await expect(runCoverExport({ store, baseUrl: () => internalBaseUrl(app) }, 'durchstich40')).rejects.toThrow(
        /Coverrechner/,
      );
      const saved = (await store.get('durchstich40'))!;
      saved.cover.dims = { totalWmm: 461, totalHmm: 241, spineMm: 15, bleedMm: 18 };
      await store.save(saved);
      const cover = await runCoverExport({ store, baseUrl: () => internalBaseUrl(app) }, 'durchstich40');
      expect(cover.check.issues).toEqual([]);
      expect(cover.check.pageCount).toBe(1);
      expect(cover.check.barcodeFree).toBe(true);
      expect(cover.check.pageSizesPt).toEqual([
        { w: Math.round(mmToPt(461) * 1000) / 1000, h: Math.round(mmToPt(241) * 1000) / 1000 },
      ]);
      expect(cover.check.fonts.every((f) => f.embedded)).toBe(true);
      expect(cover.check.titleImage.dpi).toBeGreaterThan(0);
      expect(existsSync(path.join(config.booksDir, 'durchstich40', 'exports', 'cover.pruefung.json'))).toBe(true);
    } finally {
      await app.close();
    }
  }, 120_000);
});
