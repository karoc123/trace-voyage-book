// Zusammenführen der Chromium-Blöcke zu einem Innenteil-PDF (PLAN.md 3.4).
//
// Chromium rundet beim Drucken zweimal: die Seitengröße (211 mm → 598,08 pt statt 598,11 pt) und
// die Kanten der Elemente auf ganze CSS-Pixel (211 mm = 797,48 px → 797 px = 597,75 pt). Ohne
// Ausgleich bleibt rechts und unten ein weißer Haarstrich von ca. 0,1 mm, der im Beschnitt
// sichtbar wird. Jede Seite wird deshalb so skaliert, dass der bemalte Bereich (oben links
// verankert) genau das exakte Maß füllt; danach werden MediaBox, CropBox, BleedBox
// (Endformat + Beschnitt) und TrimBox (Endformat) gesetzt.

import { PDFDocument } from 'pdf-lib';
import { mmToPt, type FormatPreset } from '@tvb/core';

export type PdfMeta = { title: string; author: string; subject?: string; now?: Date };

/** Bogengröße (mm) samt Beschnitt bzw. Einschlag; ohne Angabe gilt das Seitenformat des Buchs. */
export type SheetMm = { wMm: number; hMm: number; bleedMm: number };

const PX_PER_MM = 96 / 25.4;
const PT_PER_PX = 0.75;

/**
 * Bemalte Ausdehnung (pt) eines Bogens von `mm` Millimetern: Chromium rastet Elementkanten auf ganze
 * CSS-Pixel (kaufmännisch gerundet) und beschneidet auf das genaue CSS-Maß. Was über die
 * Seitengröße hinausgeht, schneidet die MediaBox ab.
 */
export function paintedPt(mm: number): number {
  return Math.min(Math.round(mm * PX_PER_MM) * PT_PER_PX, mmToPt(mm));
}

export const formatSheet = (format: FormatPreset): SheetMm => ({
  wMm: format.trimMm.w + 2 * format.bleedMm,
  hMm: format.trimMm.h + 2 * format.bleedMm,
  bleedMm: format.bleedMm,
});

export class PdfMerger {
  private constructor(
    private readonly doc: PDFDocument,
    private readonly sheet: SheetMm,
  ) {}

  /** `sheet` für den Umschlag (Maße aus dem Coverrechner), sonst das Seitenformat. */
  static async create(format: FormatPreset, meta: PdfMeta, sheet: SheetMm = formatSheet(format)): Promise<PdfMerger> {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const now = meta.now ?? new Date();
    doc.setTitle(meta.title);
    doc.setAuthor(meta.author);
    if (meta.subject) doc.setSubject(meta.subject);
    doc.setCreator('TraceVoyage Book');
    doc.setProducer('TraceVoyage Book (Chromium, pdf-lib)');
    doc.setCreationDate(now);
    doc.setModificationDate(now);
    return new PdfMerger(doc, sheet);
  }

  get pageCount(): number {
    return this.doc.getPageCount();
  }

  /** Hängt alle Seiten eines Chromium-PDFs an und bringt sie aufs exakte Format. */
  async append(pdf: Uint8Array): Promise<number> {
    const src = await PDFDocument.load(pdf);
    const { wMm, hMm, bleedMm } = this.sheet;
    const w = mmToPt(wMm);
    const h = mmToPt(hMm);
    const b = mmToPt(bleedMm);
    const pages = await this.doc.copyPages(src, src.getPageIndices());
    for (const page of pages) {
      const box = page.getMediaBox();
      // Bemalter Bereich: beginnt oben links, endet rechts/unten ggf. vor der Seitenkante.
      const pw = Math.min(box.width, paintedPt(wMm));
      const ph = Math.min(box.height, paintedPt(hMm));
      // PDF-Ursprung unten links: die Lücke liegt unten, also um sie nach unten verschieben.
      const dy = box.height - ph;
      if (box.x !== 0 || box.y + dy !== 0) page.translateContent(-box.x, -(box.y + dy));
      if (Math.abs(pw - w) > 1e-6 || Math.abs(ph - h) > 1e-6) page.scaleContent(w / pw, h / ph);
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
