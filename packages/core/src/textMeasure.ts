// Texthöhen für das Auto-Layout (PLAN.md 5): `measure(blocks, widthMm, style) → heightMm`.
//
// Das Auto-Layout ruft nur die injizierte Funktion auf. Zwei Umsetzungen liegen hier:
// - `estimateMeasure`: einfache Zeichenzahl-Schätzung (Unit-Tests, Rückfall).
// - `metricMeasure(fonts)`: Zeilenumbruch mit echten Laufweiten der Schrift (Figtree). Die
//   Laufweiten liefert die Plattform (Server: aus den WOFF-Dateien von @fontsource/figtree), damit
//   Server und Browser zum selben Ergebnis kommen.
//
// Gemessen wird immer eine Spalte. Zweispaltig: `columnHeightMm` (Spaltenausgleich mit Reserve).

import { emojiRegExp } from './emoji.ts';
import { inlinesToText, type Inline, type TextBlock } from './text.ts';
import { blockLength } from './textParts.ts';

const PT_MM = 25.4 / 72;

/** Satzwerte, passend zu `.tvb-text` / `.tvb-text-auto` in packages/render. */
export type TextStyle = {
  fontPt: number;
  lineHeight: number;
  /** Abstand nach Absätzen in em. */
  paragraphEm: number;
};

export const BODY_TEXT: TextStyle = { fontPt: 9.5, lineHeight: 1.45, paragraphEm: 0.55 };

export type TextMeasure = (blocks: TextBlock[], widthMm: number, style: TextStyle) => number;

export function lineHeightMm(style: TextStyle): number {
  return style.fontPt * style.lineHeight * PT_MM;
}

/**
 * Rahmenhöhe für `columns` Spalten der Breite `columnMm`. Zweispaltig füllt der Browser die erste
 * Spalte bis zur Rahmenhöhe (`column-fill: auto`); eine Zeile Reserve fängt Absatzgrenzen,
 * Hurenkinder und Schusterjungen ab.
 */
export function columnHeightMm(
  measure: TextMeasure,
  blocks: TextBlock[],
  columnMm: number,
  columns: 1 | 2,
  style: TextStyle = BODY_TEXT,
): number {
  if (blocks.length === 0) return 0;
  const line = lineHeightMm(style);
  const single = measure(blocks, columnMm, style);
  if (columns === 1) return single;
  const lines = Math.ceil(single / line / 2 - 1e-6);
  return (lines + 1) * line;
}

// ---------------------------------------------------------------------------------------------
// Schätzung

/** Mittlere Zeichenbreite Figtree in em (konservativ). */
const AVG_CHAR_EM = 0.53;

export const estimateMeasure: TextMeasure = (blocks, widthMm, style) => {
  const charMm = style.fontPt * PT_MM * AVG_CHAR_EM;
  const perLine = Math.max(10, Math.floor(widthMm / charMm));
  let lines = 0;
  for (const b of blocks) {
    if (b.type === 'list') {
      for (const item of b.items) lines += Math.max(1, Math.ceil((inlinesToText(item).length * 1.05) / (perLine - 3)));
    } else {
      lines += Math.max(1, Math.ceil((blockLength(b) * 1.05) / perLine));
    }
  }
  const gaps = Math.max(0, blocks.length - 1) * style.paragraphEm * style.fontPt * PT_MM;
  return lines * lineHeightMm(style) + gaps;
};

// ---------------------------------------------------------------------------------------------
// Messung mit Schriftmetriken

export type FontMetrics = {
  unitsPerEm: number;
  /** Laufweite je Codepoint in Font-Einheiten. */
  advances: Record<number, number>;
  /** Für Zeichen ohne Glyphe (Rückfall-Schrift). */
  defaultAdvance: number;
};

export type FontSet = { regular: FontMetrics; bold?: FontMetrics; italic?: FontMetrics };

type Word = { w: number; space: number; chars: number };

function runWidthEm(text: string, font: FontMetrics): number {
  let units = 0;
  for (const ch of text) units += font.advances[ch.codePointAt(0)!] ?? font.defaultAdvance;
  return units / font.unitsPerEm;
}

/** Wörter mit Breite in em; Emoji zählen als Bild mit 1,05 em plus etwas Luft. */
function words(inlines: Inline[], fonts: FontSet): Word[] {
  const out: Word[] = [];
  let current: Word | null = null;
  const spaceEm = runWidthEm(' ', fonts.regular);
  for (const inline of inlines) {
    const font = (inline.strong ? fonts.bold : inline.em ? fonts.italic : undefined) ?? fonts.regular;
    // Emoji durch ein Platzhalterzeichen ersetzen, das unten als Bildbreite zählt.
    const text = inline.text.replace(emojiRegExp(), '\u{FFFC}');
    for (const part of text.split(/(\s+)/)) {
      if (part === '') continue;
      if (/^\s+$/.test(part)) {
        if (current) {
          current.space = spaceEm;
          out.push(current);
          current = null;
        }
        continue;
      }
      let w = 0;
      for (const ch of part) w += ch === '\u{FFFC}' ? 1.15 : runWidthEm(ch, font);
      current = current
        ? { w: current.w + w, space: 0, chars: current.chars + part.length }
        : { w, space: 0, chars: part.length };
    }
  }
  if (current) out.push(current);
  return out;
}

/**
 * Zeilen eines Absatzes bei Breite `widthEm` (gieriger Umbruch, Blocksatz). Die Silbentrennung im
 * Druck (`hyphens: auto`) wird angenähert: Ein langes Wort darf getrennt werden, wenn mindestens
 * drei Zeichen in die Zeile passen.
 */
function countLines(ws: Word[], widthEm: number, hyphenEm: number): number {
  if (ws.length === 0) return 1;
  let lines = 1;
  let x = 0;
  for (const word of ws) {
    let w = word.w;
    const chars = word.chars;
    const gap = x > 0 ? word.space || 0.25 : 0;
    if (x + gap + w <= widthEm) {
      x += gap + w;
      continue;
    }
    // Trennen
    const perChar = w / Math.max(1, chars);
    const room = widthEm - x - gap - hyphenEm;
    const fit = Math.floor(room / perChar);
    if (chars >= 7 && fit >= 3 && chars - fit >= 3) {
      w -= fit * perChar;
    }
    lines++;
    while (w > widthEm) {
      lines++;
      w -= widthEm;
    }
    x = w;
  }
  return lines;
}

export function metricMeasure(fonts: FontSet): TextMeasure {
  return (blocks, widthMm, style) => {
    const emMm = style.fontPt * PT_MM;
    const widthEm = widthMm / emMm;
    const hyphenEm = runWidthEm('-', fonts.regular);
    const line = lineHeightMm(style);
    let height = 0;
    blocks.forEach((b, i) => {
      const last = i === blocks.length - 1;
      if (b.type === 'paragraph') {
        height += countLines(words(b.inlines, fonts), widthEm, hyphenEm) * line;
        if (!last) height += style.paragraphEm * emMm;
      } else if (b.type === 'heading') {
        // h3: 1,05 em, Abstand 0,4 em davor, 0,3 em danach
        const scale = 1.05;
        const n = countLines(
          words(b.inlines, { ...fonts, regular: fonts.bold ?? fonts.regular }),
          widthEm / scale,
          hyphenEm,
        );
        height += n * line * scale + (i > 0 ? 0.4 : 0) * emMm * scale + 0.3 * emMm * scale;
      } else {
        const indent = 1.2;
        for (const item of b.items) height += countLines(words(item, fonts), widthEm - indent, hyphenEm) * line;
        if (!last) height += style.paragraphEm * emMm;
      }
    });
    return height;
  };
}
