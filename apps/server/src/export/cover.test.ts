import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { createBook, getFormat, mmToPt, type CoverDims } from '@tvb/core';
import { checkCoverPdf, type CoverPageReport } from './cover.ts';
import { PdfMerger } from './merge.ts';

const quadrat = getFormat('epubli-quadrat-205');
const dims: CoverDims = { totalWmm: 460, totalHmm: 241, spineMm: 14, bleedMm: 18 };
const book = {
  ...createBook({
    id: 'covertest',
    trip: { id: 'trip-c', title: 'Coverreise', travelers: ['Erika Muster'], entries: [{ id: 'e1' }], dataHash: 'x' },
    now: new Date('2026-01-01T00:00:00Z'),
  }),
};
const clean: CoverPageReport = { barcodeHits: [], estimated: false, frontMedia: 'e1/a.jpg', dpi: 310, dpiLevel: 'ok' };

/** Wie Chromium: Bogen minimal auf CSS-Pixel gerundet. */
async function chromiumCover(pages = 1, w = 1303.9, h = 683.15): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([w, h]).drawRectangle({ x: 0, y: 0, width: w, height: h });
  return doc.save();
}

async function merged(pages = 1): Promise<Uint8Array> {
  const merger = await PdfMerger.create(
    quadrat,
    { title: 'Coverreise', author: 'Erika Muster' },
    {
      wMm: dims.totalWmm,
      hMm: dims.totalHmm,
      bleedMm: dims.bleedMm,
    },
  );
  await merger.append(await chromiumCover(pages));
  return merger.save();
}

describe('Umschlag-PDF', () => {
  it('bringt den Bogen exakt auf die Maße aus dims und setzt die TrimBox innerhalb des Einschlags', async () => {
    const doc = await PDFDocument.load(await merged());
    const page = doc.getPage(0);
    expect(page.getMediaBox().width).toBeCloseTo(mmToPt(460), 3);
    expect(page.getMediaBox().height).toBeCloseTo(mmToPt(241), 3);
    expect(page.getTrimBox().x).toBeCloseTo(mmToPt(18), 3);
    expect(page.getTrimBox().width).toBeCloseTo(mmToPt(460 - 36), 3);
  });

  it('besteht die Prüfung mit sauberer Druckseite', async () => {
    const check = await checkCoverPdf(await merged(), book, dims, clean);
    expect(check.issues).toEqual([]);
    expect(check.ok).toBe(true);
    expect(check.barcodeFree).toBe(true);
    expect(check.titleImage).toEqual({ media: 'e1/a.jpg', dpi: 310, level: 'ok' });
    expect(check.pageSizesPt).toEqual([
      { w: Math.round(mmToPt(460) * 1000) / 1000, h: Math.round(mmToPt(241) * 1000) / 1000 },
    ]);
  });

  it('meldet falsche Maße, mehrere Seiten, belegte Barcode-Zone, Schätzung und schwache Auflösung', async () => {
    const report: CoverPageReport = { barcodeHits: ['back'], estimated: true, dpi: 90, dpiLevel: 'bad' };
    const check = await checkCoverPdf(await merged(2), book, { ...dims, totalWmm: 470 }, report);
    const text = check.issues.join('\n');
    expect(check.ok).toBe(false);
    expect(text).toMatch(/Seitengröße .* statt/);
    expect(text).toMatch(/Seitenzahl 2 statt 1/);
    expect(text).toMatch(/Barcode-Zone nicht frei: back/);
    expect(text).toMatch(/geschätzt/);
    expect(text).toMatch(/Titelbild zu gering aufgelöst \(90 dpi\)/);
    expect(check.barcodeFree).toBe(false);
  });

  it('knappe Auflösung ist nur ein Hinweis; Transparenz und fehlende Einbettung sind Fehler', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage([mmToPt(460), mmToPt(241)]).drawText('Titel', { font, x: 20, y: 20, opacity: 0.5 });
    const check = await checkCoverPdf(await doc.save(), book, dims, { ...clean, dpi: 160, dpiLevel: 'warn' });
    expect(check.warnings).toEqual(['Titelbild knapp aufgelöst (160 dpi)']);
    expect(check.issues.join('\n')).toMatch(/Nicht eingebettete Schriften: Helvetica/);
    expect(check.issues.join('\n')).toMatch(/Transparenz/);
  });
});
