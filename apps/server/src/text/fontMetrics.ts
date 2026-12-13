// Schriftmetrik für die Textmessung des Auto-Layouts (PLAN.md 5: `measure()` wird injiziert).
//
// Liest Zeichenbreiten direkt aus den WOFF-Dateien von @fontsource/figtree (SIL Open Font
// License, ohnehin Abhängigkeit von @tvb/render): WOFF 1.0 = sfnt-Tabellen, einzeln mit zlib
// komprimiert. Gebraucht werden nur `head` (unitsPerEm), `hhea` (Anzahl Breiten), `hmtx`
// (Breiten) und `cmap` (Zeichen → Glyphe, Formate 4 und 12). Keine neue Abhängigkeit.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { estimateMeasure, metricMeasure, type FontMetrics, type FontSet, type TextMeasure } from '@tvb/core';

/** Tabellen einer WOFF-1.0-Datei (entpackt). */
export function woffTables(data: Buffer): Map<string, Buffer> {
  if (data.toString('latin1', 0, 4) !== 'wOFF') throw new Error('Keine WOFF-1.0-Datei');
  const numTables = data.readUInt16BE(12);
  const tables = new Map<string, Buffer>();
  for (let i = 0; i < numTables; i++) {
    const at = 44 + i * 20;
    const tag = data.toString('latin1', at, at + 4);
    const offset = data.readUInt32BE(at + 4);
    const compLength = data.readUInt32BE(at + 8);
    const origLength = data.readUInt32BE(at + 12);
    const raw = data.subarray(offset, offset + compLength);
    tables.set(tag, compLength < origLength ? inflateSync(raw) : Buffer.from(raw));
  }
  return tables;
}

/** Zeichen → Glyph-ID aus der `cmap` (Unicode-Teiltabelle, Format 12 bevorzugt, sonst 4). */
export function parseCmap(cmap: Buffer): Map<number, number> {
  const count = cmap.readUInt16BE(2);
  const subtables: { platform: number; encoding: number; offset: number; format: number }[] = [];
  for (let i = 0; i < count; i++) {
    const at = 4 + i * 8;
    const offset = cmap.readUInt32BE(at + 4);
    subtables.push({
      platform: cmap.readUInt16BE(at),
      encoding: cmap.readUInt16BE(at + 2),
      offset,
      format: cmap.readUInt16BE(offset),
    });
  }
  const unicode = subtables.filter(
    (s) => s.platform === 0 || (s.platform === 3 && (s.encoding === 1 || s.encoding === 10)),
  );
  const table = unicode.find((s) => s.format === 12) ?? unicode.find((s) => s.format === 4);
  const map = new Map<number, number>();
  if (!table) return map;
  const o = table.offset;
  if (table.format === 12) {
    const groups = cmap.readUInt32BE(o + 12);
    for (let g = 0; g < groups; g++) {
      const at = o + 16 + g * 12;
      const start = cmap.readUInt32BE(at);
      const end = cmap.readUInt32BE(at + 4);
      const glyph = cmap.readUInt32BE(at + 8);
      for (let c = start; c <= end && c <= 0x10ffff; c++) map.set(c, glyph + (c - start));
    }
    return map;
  }
  const segCount = cmap.readUInt16BE(o + 6) / 2;
  const ends = o + 14;
  const starts = ends + segCount * 2 + 2;
  const deltas = starts + segCount * 2;
  const rangeOffsets = deltas + segCount * 2;
  for (let s = 0; s < segCount; s++) {
    const end = cmap.readUInt16BE(ends + s * 2);
    const start = cmap.readUInt16BE(starts + s * 2);
    const delta = cmap.readInt16BE(deltas + s * 2);
    const rangeAt = rangeOffsets + s * 2;
    const rangeOffset = cmap.readUInt16BE(rangeAt);
    for (let c = start; c <= end && c !== 0xffff; c++) {
      let glyph: number;
      if (rangeOffset === 0) glyph = (c + delta) & 0xffff;
      else {
        const at = rangeAt + rangeOffset + (c - start) * 2;
        if (at + 2 > cmap.length) continue;
        glyph = cmap.readUInt16BE(at);
        if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
      }
      if (glyph !== 0) map.set(c, glyph);
    }
  }
  return map;
}

/** Zeichenbreiten einer WOFF-Datei in Font-Einheiten. */
export function woffMetrics(data: Buffer): FontMetrics {
  const t = woffTables(data);
  const head = t.get('head');
  const hhea = t.get('hhea');
  const hmtx = t.get('hmtx');
  const cmap = t.get('cmap');
  if (!head || !hhea || !hmtx || !cmap) throw new Error('Schrift ohne head/hhea/hmtx/cmap');
  const unitsPerEm = head.readUInt16BE(18);
  const numberOfHMetrics = hhea.readUInt16BE(34);
  const advanceOf = (glyph: number) => hmtx.readUInt16BE(Math.min(glyph, numberOfHMetrics - 1) * 4);
  const advances: Record<number, number> = {};
  for (const [code, glyph] of parseCmap(cmap)) advances[code] = advanceOf(glyph);
  // Unbekannte Zeichen: Breite des „n“ (typische Kleinbuchstabenbreite)
  const defaultAdvance = advances[0x6e] ?? Math.round(unitsPerEm * 0.53);
  return { unitsPerEm, advances, defaultAdvance };
}

function fontDir(): string {
  const renderSrc = path.dirname(fileURLToPath(import.meta.resolve('@tvb/render/tokens')));
  return path.join(renderSrc, '../node_modules/@fontsource/figtree/files');
}

let fontSet: Promise<FontSet | null> | undefined;

/**
 * Figtree-Zeichenbreiten (Brottext 400, fett 700, kursiv 400 italic). Geht auch als JSON an den
 * Editor, damit Browser und Server mit derselben Messung setzen. `null`, wenn die Dateien fehlen.
 */
export function figtreeFontSet(log?: (msg: string) => void): Promise<FontSet | null> {
  fontSet ??= (async () => {
    try {
      const dir = fontDir();
      const load = async (name: string) => woffMetrics(await readFile(path.join(dir, `figtree-latin-${name}.woff`)));
      return {
        regular: await load('400-normal'),
        bold: await load('700-normal'),
        italic: await load('400-italic'),
      };
    } catch (err) {
      log?.(`Schriftmetrik nicht lesbar, Schätzung statt Messung: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  })();
  return fontSet;
}

/** Textmessung mit den echten Figtree-Breiten; fehlen die Dateien, die Zeichenschätzung. */
export async function figtreeMeasure(log?: (msg: string) => void): Promise<TextMeasure> {
  const fonts = await figtreeFontSet(log);
  return fonts ? metricMeasure(fonts) : estimateMeasure;
}
