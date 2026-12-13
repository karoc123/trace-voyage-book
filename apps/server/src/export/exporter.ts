// PDF-Export und Kontaktbogen mit Playwright/Chromium (PLAN.md 3.4).
//
// Chromium ruft die Druck-Route der eigenen SPA auf (`/print/<bookId>?from=&to=`), wartet, bis
// Schriften und Bilder geladen sind (`<html data-print-state="ready">`), und druckt blockweise
// (Standard 20 Seiten) mit `preferCSSPageSize`. Die Blöcke werden mit pdf-lib zusammengeführt und
// auf das exakte Format gebracht. Das Innenteil ist eine eigene Datei, der Umschlag ebenso (`cover.ts`).

import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { getFormat, type Book } from '@tvb/core';
import { PdfMerger } from './merge.ts';
import { checkPdf, type PdfCheckResult } from './pdfCheck.ts';

export const DEFAULT_BLOCK_SIZE = 20;
const READY_TIMEOUT_MS = 180_000;

export const EXPORT_FILES = {
  interior: 'innenteil.pdf',
  interiorCheck: 'innenteil.pruefung.json',
  contactSheet: 'kontaktbogen.png',
  cover: 'cover.pdf',
  coverCheck: 'cover.pruefung.json',
} as const;

export type ExportProgress = { phase: 'render' | 'merge' | 'check'; done: number; total: number };

export type InteriorResult = {
  file: string;
  check: PdfCheckResult;
  /** Seiten, auf denen Text nicht in seinen Rahmen passt (abgeschnitten). */
  textOverflowPages: number[];
  timings: { totalMs: number; renderMs: number; mergeMs: number; checkMs: number; blocksMs: number[] };
};

export async function writeAtomic(file: string, data: Uint8Array | string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, file);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

export function launchBrowser(): Promise<Browser> {
  return chromium.launch({ headless: true });
}

/** Öffnet eine Druck-URL und wartet auf geladene Schriften und Bilder. */
export async function openPrintPage(browser: Browser, url: string, viewport?: { width: number; height: number }) {
  const page: Page = await browser.newPage(viewport ? { viewport } : {});
  page.setDefaultTimeout(READY_TIMEOUT_MS);
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('document.documentElement.dataset.printState !== undefined');
  const state = await page.evaluate('document.documentElement.dataset.printState');
  if (state !== 'ready') {
    const detail = await page.evaluate('document.documentElement.dataset.printError ?? ""');
    await page.close();
    throw new Error(`Druckseite nicht bereit (${String(state)}): ${String(detail)}`);
  }
  return page;
}

export type InteriorOptions = {
  baseUrl: string;
  book: Book;
  outFile: string;
  blockSize?: number;
  browser?: Browser;
  onProgress?: (p: ExportProgress) => void;
};

export async function exportInterior(opts: InteriorOptions): Promise<InteriorResult> {
  const t0 = performance.now();
  const { book } = opts;
  const format = getFormat(book.formatId);
  const blockSize = opts.blockSize ?? DEFAULT_BLOCK_SIZE;
  const total = book.pages.length;
  const merger = await PdfMerger.create(format, {
    title: book.title,
    author: book.travelers.map((t) => t.name).join(', '),
    subject: `Innenteil, ${format.label}, ${total} Seiten`,
  });
  const browser = opts.browser ?? (await launchBrowser());
  const blocksMs: number[] = [];
  const textOverflowPages: number[] = [];
  let mergeMs = 0;
  try {
    for (let from = 1; from <= total; from += blockSize) {
      const to = Math.min(total, from + blockSize - 1);
      const b0 = performance.now();
      const url = `${opts.baseUrl}/print/${encodeURIComponent(book.id)}?from=${from}&to=${to}`;
      const page = await openPrintPage(browser, url);
      const overflow = await page.evaluate('document.documentElement.dataset.printOverflow ?? ""');
      if (typeof overflow === 'string' && overflow) textOverflowPages.push(...overflow.split(',').map(Number));
      const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
      await page.close();
      blocksMs.push(performance.now() - b0);
      const m0 = performance.now();
      const added = await merger.append(pdf);
      mergeMs += performance.now() - m0;
      if (added !== to - from + 1) throw new Error(`Block ${from}–${to}: ${added} statt ${to - from + 1} Seiten`);
      opts.onProgress?.({ phase: 'render', done: to, total });
    }
  } finally {
    if (!opts.browser) await browser.close();
  }
  opts.onProgress?.({ phase: 'merge', done: total, total });
  const m0 = performance.now();
  const bytes = await merger.save();
  mergeMs += performance.now() - m0;
  await writeAtomic(opts.outFile, bytes);

  opts.onProgress?.({ phase: 'check', done: total, total });
  const c0 = performance.now();
  const check = await checkPdf(bytes, format);
  const checkMs = performance.now() - c0;
  const renderMs = blocksMs.reduce((a, b) => a + b, 0);
  return {
    file: opts.outFile,
    check,
    textOverflowPages,
    timings: { totalMs: performance.now() - t0, renderMs, mergeMs, checkMs, blocksMs },
  };
}

/** Kontaktbogen: alle Doppelseiten verkleinert auf einem PNG (Ansicht `view=sheet` der Druck-Route). */
export async function exportContactSheet(opts: {
  baseUrl: string;
  bookId: string;
  outFile: string;
  browser?: Browser;
}) {
  const browser = opts.browser ?? (await launchBrowser());
  try {
    const url = `${opts.baseUrl}/print/${encodeURIComponent(opts.bookId)}?view=sheet`;
    const page = await openPrintPage(browser, url, { width: 1600, height: 1000 });
    const png = await page.screenshot({ fullPage: true, type: 'png' });
    await page.close();
    await writeAtomic(opts.outFile, png);
    return { file: opts.outFile };
  } finally {
    if (!opts.browser) await browser.close();
  }
}
