// Prüfung der Seitenränder eines fertigen PDFs auf weiße Streifen (Entwicklungswerkzeug und Tests).
//
// Rastert die Seiten mit `pdftoppm` (poppler-utils, nicht im Docker-Image) und zählt je Rand die
// durchgehend weißen Spalten bzw. Zeilen. Ergebnis je Seite:
// - `whiteMm`: Breite des weißen Rands je Kante (z. B. ein Steg am Bund),
// - `hairlines`: Kanten mit schmalem weißem Rand (> 0 und ≤ 0,5 mm) – das typische
//   Rundungsartefakt, wenn der bemalte Bereich die Seite nicht ganz füllt.
// `pdftoppm` rundet die Bildgröße auf: Bei 598,11 pt und 150 dpi entstehen 1 247 statt 1 246,06 px,
// die letzte Spalte liegt also fast ganz außerhalb der Seite und ist weiß. Solche Randpixel, die zu
// weniger als der Hälfte auf der Seite liegen, werden nicht mitgezählt.
// Textseiten mit weißem Papier haben natürlich weiße Ränder; ob ein Streifen ein Fehler ist, hängt
// also vom Layout ab. Haarstriche sind dagegen immer ein Fehler.

import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';

const run = promisify(execFile);

export type Edge = 'left' | 'right' | 'top' | 'bottom';
export const EDGES: readonly Edge[] = ['left', 'right', 'top', 'bottom'];

export type PageEdges = {
  /** 1-basiert. */
  page: number;
  /** Breite des durchgehend weißen Randes je Kante in mm. */
  whiteMm: Record<Edge, number>;
  /** Kanten mit schmalem weißem Haarstrich vor Inhalt. */
  hairlines: Edge[];
};

export type EdgeOptions = { dpi?: number; first?: number; last?: number };

/** Ist `pdftoppm` installiert? */
export async function hasPdftoppm(): Promise<boolean> {
  try {
    await run('pdftoppm', ['-v']);
    return true;
  } catch {
    return false;
  }
}

const HAIRLINE_MM = 0.5;

/** Weiße Ränder aller (bzw. der gewählten) Seiten eines PDFs. */
export async function pdfEdges(pdfFile: string, opts: EdgeOptions = {}): Promise<PageEdges[]> {
  const dpi = opts.dpi ?? 150;
  const dir = await mkdtemp(path.join(os.tmpdir(), 'tvb-edges-'));
  try {
    const args = ['-r', String(dpi), '-png'];
    if (opts.first) args.push('-f', String(opts.first));
    if (opts.last) args.push('-l', String(opts.last));
    await run('pdftoppm', [...args, pdfFile, path.join(dir, 'p')], { maxBuffer: 1 << 20 });
    const doc = await PDFDocument.load(await readFile(pdfFile), { updateMetadata: false });
    const files = (await readdir(dir)).filter((f) => f.endsWith('.png')).sort();
    const pages: PageEdges[] = [];
    for (const file of files) {
      const page = Number(/(\d+)\.png$/.exec(file)?.[1]);
      const { width, height } = doc.getPage(page - 1).getCropBox();
      const exact = { w: (width * dpi) / 72, h: (height * dpi) / 72 };
      pages.push({ page, ...(await imageEdges(path.join(dir, file), dpi, exact)) });
    }
    return pages.sort((a, b) => a.page - b.page);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Weiße Ränder eines gerasterten Bildes (`dpi` für die Umrechnung in mm). `exactPx` ist die genaue
 * Seitengröße in Pixeln; Randpixel, die zu weniger als der Hälfte auf der Seite liegen, fallen weg.
 */
export async function imageEdges(
  file: string,
  dpi: number,
  exactPx?: { w: number; h: number },
): Promise<Omit<PageEdges, 'page'>> {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { channels: ch } = info;
  const stride = info.width;
  const w = exactPx ? Math.min(info.width, Math.round(exactPx.w)) : info.width;
  const h = exactPx ? Math.min(info.height, Math.round(exactPx.h)) : info.height;
  const white = (x: number, y: number) => {
    const i = (y * stride + x) * ch;
    return data[i]! >= 250 && data[i + 1]! >= 250 && data[i + 2]! >= 250;
  };
  // Eine Spalte/Zeile gilt als weiß, wenn (fast) alle Pixel weiß sind.
  const colWhite = (x: number) => {
    let n = 0;
    for (let y = 0; y < h; y++) if (white(x, y)) n++;
    return n >= h * 0.995;
  };
  const rowWhite = (y: number) => {
    let n = 0;
    for (let x = 0; x < w; x++) if (white(x, y)) n++;
    return n >= w * 0.995;
  };
  const count = (len: number, isWhite: (i: number) => boolean) => {
    let n = 0;
    while (n < len && isWhite(n)) n++;
    return n;
  };
  const px: Record<Edge, number> = {
    left: count(w, (i) => colWhite(i)),
    right: count(w, (i) => colWhite(w - 1 - i)),
    top: count(h, (i) => rowWhite(i)),
    bottom: count(h, (i) => rowWhite(h - 1 - i)),
  };
  const toMm = (n: number) => Math.round((n / dpi) * 25.4 * 100) / 100;
  const whiteMm = Object.fromEntries(EDGES.map((e) => [e, toMm(px[e])])) as Record<Edge, number>;
  const hairlines = EDGES.filter((e) => px[e] > 0 && whiteMm[e] <= HAIRLINE_MM);
  return { whiteMm, hairlines };
}
