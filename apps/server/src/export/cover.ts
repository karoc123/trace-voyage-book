// Umschlag-Export (Phase 6): ein Bogen (Rückseite + Rücken + Vorderseite) als eigene PDF.
//
// Chromium druckt die Ansicht `view=cover` der Druck-Route (`@page` in der Größe aus `dims`); der
// Merger bringt die Seite aufs exakte Maß und setzt TrimBox = Bogen minus Einschlag. Geprüft werden
// Maße, eine Seite, eingebettete Schriften, keine Transparenz, freie Barcode-Zone (Meldung der
// Druckseite aus dem DOM) und die Auflösung des Titelbilds.

import { getFormat, type Book, type CoverDims, type DpiLevel } from '@tvb/core';
import type { Browser } from 'playwright';
import { launchBrowser, openPrintPage, writeAtomic, type ExportProgress } from './exporter.ts';
import { PdfMerger } from './merge.ts';
import { checkPdf, type PdfCheckResult } from './pdfCheck.ts';

/** Meldung der Druckseite (`data-print-cover`, JSON). */
export type CoverPageReport = {
  /** Inhalte, die die Barcode-Zone berühren (leer = frei). */
  barcodeHits: string[];
  frontMedia?: string;
  dpi?: number;
  dpiLevel?: DpiLevel;
  estimated: boolean;
  /** Rückentext zu lang für den Rücken. */
  spineOverflow?: boolean;
};

export type CoverCheckResult = PdfCheckResult & {
  dims: CoverDims;
  barcodeFree: boolean;
  barcodeHits: string[];
  titleImage: { media?: string; dpi?: number; level?: DpiLevel };
  /** Hinweise, die den Export nicht sperren (z. B. knappe Auflösung). */
  warnings: string[];
};

export class CoverDimsMissingError extends Error {
  constructor() {
    super('Maße aus dem Coverrechner fehlen: Gesamtbreite, Gesamthöhe, Rückenbreite und Einschlag eintragen.');
  }
}

/** PDF-Prüfung um die Umschlag-Punkte ergänzen (rein, ohne Browser; für Tests). */
export async function checkCoverPdf(bytes: Uint8Array, book: Book, dims: CoverDims, report: CoverPageReport) {
  const format = getFormat(book.formatId);
  const base = await checkPdf(bytes, format, {
    wMm: dims.totalWmm,
    hMm: dims.totalHmm,
    bleedMm: dims.bleedMm,
    pages: 1,
  });
  const issues = [...base.issues];
  const warnings: string[] = [];
  if (report.barcodeHits.length > 0) issues.push(`Barcode-Zone nicht frei: ${report.barcodeHits.join(', ')}`);
  if (report.estimated) issues.push('Maße sind nur geschätzt');
  if (report.dpi !== undefined) {
    const dpi = Math.round(report.dpi);
    if (report.dpiLevel === 'bad') issues.push(`Titelbild zu gering aufgelöst (${dpi} dpi)`);
    else if (report.dpiLevel === 'warn') warnings.push(`Titelbild knapp aufgelöst (${dpi} dpi)`);
  } else {
    warnings.push('Kein Titelbild gewählt');
  }
  if (report.spineOverflow) warnings.push('Rückentext ist für den Rücken zu lang');
  const result: CoverCheckResult = {
    ...base,
    ok: issues.length === 0,
    issues,
    dims,
    barcodeFree: report.barcodeHits.length === 0,
    barcodeHits: report.barcodeHits,
    titleImage: {
      ...(report.frontMedia ? { media: report.frontMedia } : {}),
      ...(report.dpi !== undefined ? { dpi: Math.round(report.dpi) } : {}),
      ...(report.dpiLevel ? { level: report.dpiLevel } : {}),
    },
    warnings,
  };
  return result;
}

export type CoverOptions = {
  baseUrl: string;
  book: Book;
  outFile: string;
  browser?: Browser;
  onProgress?: (p: ExportProgress) => void;
};

export type CoverResult = { file: string; check: CoverCheckResult; timings: { totalMs: number } };

export async function exportCover(opts: CoverOptions): Promise<CoverResult> {
  const t0 = performance.now();
  const { book } = opts;
  const dims = book.cover.dims;
  if (!dims) throw new CoverDimsMissingError();
  const format = getFormat(book.formatId);
  const merger = await PdfMerger.create(
    format,
    {
      title: book.title,
      author: book.travelers.map((t) => t.name).join(', '),
      subject: `Umschlag, ${format.label}, ${dims.totalWmm} × ${dims.totalHmm} mm, Rücken ${dims.spineMm} mm`,
    },
    { wMm: dims.totalWmm, hMm: dims.totalHmm, bleedMm: dims.bleedMm },
  );
  const browser = opts.browser ?? (await launchBrowser());
  let report: CoverPageReport;
  try {
    opts.onProgress?.({ phase: 'render', done: 0, total: 1 });
    const page = await openPrintPage(browser, `${opts.baseUrl}/print/${encodeURIComponent(book.id)}?view=cover`);
    const raw = await page.evaluate('document.documentElement.dataset.printCover ?? ""');
    report =
      typeof raw === 'string' && raw ? (JSON.parse(raw) as CoverPageReport) : { barcodeHits: [], estimated: false };
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    await page.close();
    opts.onProgress?.({ phase: 'merge', done: 1, total: 1 });
    const added = await merger.append(pdf);
    if (added !== 1) throw new Error(`Umschlag: ${added} statt 1 Seite`);
  } finally {
    if (!opts.browser) await browser.close();
  }
  const bytes = await merger.save();
  await writeAtomic(opts.outFile, bytes);
  opts.onProgress?.({ phase: 'check', done: 1, total: 1 });
  const check = await checkCoverPdf(bytes, book, dims, report);
  return { file: opts.outFile, check, timings: { totalMs: performance.now() - t0 } };
}
