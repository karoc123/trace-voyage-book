// Zusammenführen der Chromium-Blöcke zu einem Innenteil-PDF (PLAN.md 3.4).
//
// Chromium rundet die Seitengröße auf CSS-Pixel (211 mm → 598,08 pt statt 598,11 pt). Jede Seite
// wird deshalb minimal auf das exakte Maß skaliert; danach werden MediaBox, CropBox, BleedBox
// (Endformat + Beschnitt) und TrimBox (Endformat) gesetzt.

import { PDFDocument } from 'pdf-lib';
import { mmToPt, type FormatPreset } from '@tvb/core';

export type PdfMeta = { title: string; author: string; subject?: string; now?: Date };

export class PdfMerger {
  private constructor(
    private readonly doc: PDFDocument,
    private readonly format: FormatPreset,
  ) {}

  static async create(format: FormatPreset, meta: PdfMeta): Promise<PdfMerger> {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const now = meta.now ?? new Date();
    doc.setTitle(meta.title);
    doc.setAuthor(meta.author);
    if (meta.subject) doc.setSubject(meta.subject);
    doc.setCreator('TraceVoyage Book');
    doc.setProducer('TraceVoyage Book (Chromium, pdf-lib)');
    doc.setCreationDate(now);
    doc.setModificationDate(now);
    return new PdfMerger(doc, format);
  }

  get pageCount(): number {
    return this.doc.getPageCount();
  }

  /** Hängt alle Seiten eines Chromium-PDFs an und bringt sie aufs exakte Format. */
  async append(pdf: Uint8Array): Promise<number> {
    const src = await PDFDocument.load(pdf);
    const { trimMm, bleedMm } = this.format;
    const w = mmToPt(trimMm.w + 2 * bleedMm);
    const h = mmToPt(trimMm.h + 2 * bleedMm);
    const b = mmToPt(bleedMm);
    const pages = await this.doc.copyPages(src, src.getPageIndices());
    for (const page of pages) {
      const box = page.getMediaBox();
      if (box.x !== 0 || box.y !== 0) page.translateContent(-box.x, -box.y);
      if (Math.abs(box.width - w) > 1e-6 || Math.abs(box.height - h) > 1e-6) {
        page.scale(w / box.width, h / box.height);
      }
      page.setMediaBox(0, 0, w, h);
      page.setCropBox(0, 0, w, h);
      page.setBleedBox(0, 0, w, h);
      page.setTrimBox(b, b, w - 2 * b, h - 2 * b);
      this.doc.addPage(page);
    }
    return pages.length;
  }

  /** Ohne Objekt-Streams: einfacher für ältere Preflight-Werkzeuge der Druckereien. */
  async save(): Promise<Uint8Array> {
    return this.doc.save({ useObjectStreams: false });
  }
}
