// Druck-CSS der Buchseiten. Regel (PLAN.md 3.2, CLAUDE.md): keine Transparenz – keine Deckkraft,
// keine Alpha-Farben, keine Schatten, Filter oder Mischmodi. Die ESLint-Regel
// `tvb/no-print-transparency` prüft das für alles unter packages/render/src.

import { pageSizeMm, type FormatPreset } from '@tvb/core';
import { mm } from './units.ts';

/** Deckende Farben des Buchs; die Akzentfarbe kommt aus `book.theme.accent`. */
export const COLORS = {
  paper: '#ffffff',
  ink: '#1f1f1f',
  muted: '#616161',
  rule: '#c8c8c8',
  placeholder: '#e6e6e6',
  placeholderInk: '#8a8a8a',
  onImage: '#ffffff',
} as const;

export const FONT_FAMILY = "'Figtree', sans-serif";

/** `@page` für den Druck: Seitengröße inklusive Beschnitt, keine Ränder. */
export function pageCss(format: FormatPreset): string {
  const page = pageSizeMm(format);
  return `@page { size: ${mm(page.w)} ${mm(page.h)}; margin: 0; }
html, body { margin: 0; padding: 0; background: ${COLORS.paper}; }
.tvb-print .tvb-page { break-after: page; }
.tvb-print .tvb-page:last-child { break-after: auto; }`;
}

/** Grundstile der Seitenkomponenten (Druck und Bildschirm). */
export const BOOK_CSS = `
.tvb-page {
  position: relative;
  overflow: hidden;
  background: ${COLORS.paper};
  color: ${COLORS.ink};
  font-family: ${FONT_FAMILY};
  font-size: 9.5pt;
  line-height: 1.42;
  font-kerning: normal;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.tvb-slot { position: absolute; overflow: hidden; }
.tvb-slot > img.tvb-img { position: absolute; display: block; max-width: none; }
.tvb-text {
  text-align: justify;
  hyphens: auto;
  -webkit-hyphens: auto;
  hyphenate-limit-chars: 6 3 3;
  orphans: 2;
  widows: 2;
  column-fill: auto;
}
.tvb-text p { margin: 0 0 0.55em; }
.tvb-text h3 { font-size: 1.05em; font-weight: 700; margin: 0.4em 0 0.3em; break-after: avoid; }
.tvb-text ul, .tvb-text ol { margin: 0 0 0.55em; padding-left: 1.2em; }
.tvb-text em { font-style: italic; }
.tvb-text strong { font-weight: 700; }
.tvb-emoji { height: 1.05em; width: auto; vertical-align: -0.17em; }
.tvb-header { display: flex; flex-direction: column; justify-content: flex-end; }
.tvb-header-meta {
  font-size: 8pt;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: ${COLORS.muted};
  margin-bottom: 1.2mm;
}
.tvb-header-title { font-size: 17pt; line-height: 1.12; font-weight: 700; margin: 0; }
.tvb-header-rule { height: 0.35mm; width: 14mm; margin-top: 2.2mm; }
.tvb-pagenum { position: absolute; font-size: 7.5pt; color: ${COLORS.muted}; }
.tvb-title-text { position: absolute; color: ${COLORS.onImage}; }
.tvb-title-text h1 { font-size: 30pt; line-height: 1.05; font-weight: 700; margin: 0 0 2.5mm; }
.tvb-title-text p { font-size: 11pt; margin: 0; }
.tvb-closing { position: absolute; text-align: center; color: ${COLORS.muted}; font-size: 8pt; }
.tvb-placeholder {
  background: ${COLORS.placeholder};
  color: ${COLORS.placeholderInk};
  font-size: 8pt;
  display: flex;
  align-items: center;
  justify-content: center;
}
.tvb-barcode-zone { position: absolute; border: 0.3mm dashed ${COLORS.placeholderInk}; box-sizing: border-box; }
`;
