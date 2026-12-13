// Automatische Prüfung eines Innenteil-PDFs (PLAN.md 8) ohne externe Werkzeuge, nur mit pdf-lib:
// Seitengröße, Seitenzahl, eingebettete Schriften, keine Transparenz, Bildstatistik, Dateigröße.

import { createHash } from 'node:crypto';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, type PDFObject } from 'pdf-lib';
import { mmToPt, pageCountIssues, pageSizePt, type FormatPreset } from '@tvb/core';

export const MAX_FILE_BYTES = 250 * 1024 * 1024;
const SIZE_TOLERANCE_PT = 0.01;

export type FontInfo = { name: string; subtype: string; embedded: boolean };

export type PdfCheckResult = {
  ok: boolean;
  issues: string[];
  pageCount: number;
  /** Verschiedene MediaBox-Größen (pt, 3 Nachkommastellen). */
  pageSizesPt: { w: number; h: number }[];
  expectedPageSizePt: { w: number; h: number };
  trimBoxOk: boolean;
  fonts: FontInfo[];
  /** Fundstellen von Transparenz (leer = keine). */
  transparency: string[];
  images: { total: number; jpeg: number; other: number; jpegMd5: string[] };
  fileSizeBytes: number;
};

const round3 = (n: number) => Math.round(n * 1000) / 1000;

function name(obj: PDFObject | undefined): string | undefined {
  return obj instanceof PDFName ? obj.decodeText() : undefined;
}

function filters(dict: PDFDict): string[] {
  const f = dict.get(PDFName.of('Filter'));
  if (f instanceof PDFName) return [f.decodeText()];
  if (f instanceof PDFArray) return f.asArray().map((x) => name(x) ?? '?');
  return [];
}

/** Abweichende Erwartung (Umschlag): Bogen aus `dims` und genaue Seitenzahl. */
export type PdfExpect = { wMm: number; hMm: number; bleedMm: number; pages: number };

export async function checkPdf(bytes: Uint8Array, format: FormatPreset, expect?: PdfExpect): Promise<PdfCheckResult> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  const lookup = (obj: PDFObject | undefined): PDFObject | undefined => (obj instanceof PDFRef ? ctx.lookup(obj) : obj);
  const dictOf = (obj: PDFObject | undefined): PDFDict | undefined => {
    const o = lookup(obj);
    if (o instanceof PDFDict) return o;
    if (o instanceof PDFRawStream) return o.dict;
    return undefined;
  };

  const issues: string[] = [];
  const expected = expect ? { w: round3(mmToPt(expect.wMm)), h: round3(mmToPt(expect.hMm)) } : pageSizePt(format);
  const sizes = new Map<string, { w: number; h: number }>();
  let trimBoxOk = true;
  const bleedPt = mmToPt(expect ? expect.bleedMm : format.bleedMm);
  const pages = doc.getPages();
  for (const page of pages) {
    const box = page.getMediaBox();
    const size = { w: round3(box.width), h: round3(box.height) };
    sizes.set(`${size.w}x${size.h}`, size);
    const trim = page.getTrimBox();
    if (Math.abs(trim.x - bleedPt) > 0.05 || Math.abs(trim.width - (box.width - 2 * bleedPt)) > 0.05) trimBoxOk = false;
  }
  for (const s of sizes.values()) {
    if (Math.abs(s.w - expected.w) > SIZE_TOLERANCE_PT || Math.abs(s.h - expected.h) > SIZE_TOLERANCE_PT) {
      issues.push(`Seitengröße ${s.w} × ${s.h} pt statt ${expected.w} × ${expected.h} pt`);
    }
  }
  if (!trimBoxOk) issues.push('TrimBox passt nicht zum Endformat');
  if (expect) {
    if (pages.length !== expect.pages) issues.push(`Seitenzahl ${pages.length} statt ${expect.pages}`);
  } else {
    for (const issue of pageCountIssues(format, pages.length)) issues.push(`Seitenzahl ${pages.length}: ${issue}`);
  }

  const fonts: FontInfo[] = [];
  const transparency: string[] = [];
  const images = { total: 0, jpeg: 0, other: 0, jpegMd5: [] as string[] };

  const inspect = (dict: PDFDict, stream: PDFRawStream | undefined, where: string) => {
    const type = name(dict.get(PDFName.of('Type')));
    const subtype = name(dict.get(PDFName.of('Subtype')));

    // Transparenz: Soft-Masken, Alpha im Grafikzustand, Mischmodi, Transparenzgruppen.
    const smask = dict.get(PDFName.of('SMask'));
    if (smask !== undefined && name(smask) !== 'None') transparency.push(`${where}: SMask`);
    for (const key of ['CA', 'ca'] as const) {
      const v = lookup(dict.get(PDFName.of(key)));
      if (v instanceof PDFNumber && v.asNumber() < 1) transparency.push(`${where}: /${key} ${v.asNumber()}`);
    }
    const bm = lookup(dict.get(PDFName.of('BM')));
    const bmNames = bm instanceof PDFArray ? bm.asArray().map((x) => name(x)) : [name(bm)];
    if (bm !== undefined && bmNames.some((n) => n !== 'Normal' && n !== 'Compatible')) {
      transparency.push(`${where}: /BM ${bmNames.join(',')}`);
    }
    const group = dictOf(dict.get(PDFName.of('Group')));
    if (group && name(group.get(PDFName.of('S'))) === 'Transparency') {
      transparency.push(`${where}: Transparenzgruppe`);
    }

    if (type === 'Font' && subtype !== 'Type0') {
      // Type0 wird über seine Nachfahren (CIDFontType0/2) geprüft.
      const fontName = name(dict.get(PDFName.of('BaseFont'))) ?? '(ohne Namen)';
      if (subtype === 'Type3') {
        fonts.push({ name: fontName, subtype, embedded: true });
      } else {
        const desc = dictOf(dict.get(PDFName.of('FontDescriptor')));
        const embedded =
          !!desc && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => desc.get(PDFName.of(k)) !== undefined);
        fonts.push({ name: fontName, subtype: subtype ?? '?', embedded });
      }
    }

    if (stream && subtype === 'Image') {
      images.total++;
      if (filters(dict).includes('DCTDecode')) {
        images.jpeg++;
        images.jpegMd5.push(createHash('md5').update(stream.contents).digest('hex'));
      } else {
        images.other++;
      }
    }
  };

  // Alle indirekten Objekte und darin direkt eingebettete Dictionaries (z. B. ExtGState in Resources).
  const walk = (obj: PDFObject, where: string, depth: number) => {
    if (depth > 32) return;
    if (obj instanceof PDFRawStream) {
      inspect(obj.dict, obj, where);
      walk(obj.dict, where, depth + 1);
    } else if (obj instanceof PDFDict) {
      if (depth > 0) inspect(obj, undefined, where);
      for (const [, value] of obj.entries()) {
        if (value instanceof PDFDict || value instanceof PDFArray) walk(value, where, depth + 1);
      }
    } else if (obj instanceof PDFArray) {
      for (const value of obj.asArray()) {
        if (value instanceof PDFDict || value instanceof PDFArray) walk(value, where, depth + 1);
      }
    }
  };
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    const where = `Objekt ${ref.objectNumber}`;
    if (obj instanceof PDFDict) inspect(obj, undefined, where);
    walk(obj, where, 0);
  }

  const notEmbedded = fonts.filter((f) => !f.embedded);
  if (notEmbedded.length > 0) issues.push(`Nicht eingebettete Schriften: ${notEmbedded.map((f) => f.name).join(', ')}`);
  if (transparency.length > 0) issues.push(`Transparenz gefunden (${transparency.length} Stellen)`);
  if (bytes.byteLength >= MAX_FILE_BYTES) issues.push(`Datei zu groß: ${bytes.byteLength} Bytes`);

  return {
    ok: issues.length === 0,
    issues,
    pageCount: pages.length,
    pageSizesPt: [...sizes.values()],
    expectedPageSizePt: expected,
    trimBoxOk,
    fonts,
    transparency,
    images,
    fileSizeBytes: bytes.byteLength,
  };
}
