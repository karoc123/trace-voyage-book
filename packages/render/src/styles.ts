// Druck-CSS der Buchseiten. Regel (PLAN.md 3.2, CLAUDE.md): keine Transparenz – keine Deckkraft,
// keine Alpha-Farben, keine Schatten, Filter oder Mischmodi. Die ESLint-Regel
// `tvb/no-print-transparency` prüft das für alles unter packages/render/src.

import { pageSizeMm, type FormatPreset } from '@tvb/core';
import { THEME_TOKENS } from './tokens.ts';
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

const T = THEME_TOKENS;
const c = T.color;

/** Stile der frei berechneten Seiten (Auto-Layout), Werte aus den Theme-Tokens. */
const AUTO_CSS = `
.tvb-text-auto { line-height: 1.45; }
.tvb-icon {
  width: 3.4mm; height: 3.4mm; flex: none;
  stroke: ${c['ink-soft']}; fill: none; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round;
}
.tvb-flag { display: inline-block; vertical-align: -0.12em; flex: none; }
.tvb-kicker {
  margin: 0;
  font-size: ${T.size.kicker};
  font-weight: 700;
  letter-spacing: ${T.tracking.kicker};
  text-transform: uppercase;
  line-height: 1.25;
  display: flex; align-items: center; flex-wrap: wrap; gap: 0 1.6mm;
}
.tvb-kicker .ink { color: ${c.ink}; }
.tvb-kicker.muted { color: ${c.muted}; }
.tvb-kicker .sep { display: inline-block; width: 0.9mm; height: 0.9mm; border-radius: 50%; background: ${c['rule-strong']}; margin: 0 0.6mm; }

.tvb-dayhead { display: flex; flex-direction: column; }
.tvb-progress { position: relative; height: 7mm; flex: none; }
.tvb-progress-track { position: absolute; left: 0; right: 0; top: 4.2mm; border-top: ${T.line.hair} solid ${c['rule-strong']}; }
.tvb-progress-done { position: absolute; left: 0; top: 3.95mm; border-top: ${T.line.progress} solid currentColor; }
.tvb-progress-tick { position: absolute; top: 3.5mm; height: 1.5mm; border-left: ${T.line.hair} solid ${c['rule-strong']}; }
.tvb-progress-tick.done { border-left-color: currentColor; }
.tvb-progress-border { position: absolute; top: 2.4mm; height: 3.6mm; border-left: ${T.line.rule} solid ${c.ink}; }
.tvb-progress-label {
  position: absolute; top: 0; padding-left: 0.8mm; box-sizing: border-box;
  font-size: 5.6pt; font-weight: 700; letter-spacing: ${T.tracking.caps}; text-transform: uppercase;
  color: ${c.muted}; white-space: nowrap; overflow: hidden; line-height: 1;
}
.tvb-progress-label.current { color: ${c.ink}; }
.tvb-progress-now {
  position: absolute; top: 2.5mm; width: 3.4mm; height: 3.4mm; margin-left: -1.7mm;
  border-radius: 50%; background: currentColor; border: 0.7mm solid ${c.paper}; box-sizing: border-box;
}
.tvb-dayhead-main { display: flex; align-items: flex-start; gap: 4mm; flex: 1; min-height: 0; margin-top: 2.5mm; }
.tvb-daybadge { display: flex; flex-direction: column; align-items: flex-start; flex: none; min-width: 14mm; }
.tvb-daybadge .n { font-size: 32pt; font-weight: 800; line-height: 0.82; letter-spacing: -0.03em; white-space: nowrap; }
.tvb-daybadge .of {
  margin-top: 1.6mm; font-size: ${T.size.meta}; font-weight: 700; line-height: 1.15;
  text-transform: uppercase; letter-spacing: ${T.tracking.caps}; color: ${c.muted};
}
.tvb-dayhead-text { flex: 1; min-width: 0; }
.tvb-daytitle {
  margin: 1.2mm 0 0; color: ${c.ink}; font-weight: 700;
  font-size: ${T.size.title}; line-height: ${T.leading.title}; letter-spacing: ${T.tracking.title};
}
.tvb-daytitle.s { font-size: 17pt; }
.tvb-daytitle.xs { font-size: ${T.size['title-s']}; }
.tvb-metarow {
  display: flex; flex-wrap: wrap; gap: 1mm 4.5mm; margin-top: 2mm;
  font-size: ${T.size.meta}; color: ${c['ink-soft']}; line-height: 1.2;
}
.tvb-metarow > span { display: inline-flex; align-items: center; gap: 1.2mm; white-space: nowrap; }
.tvb-metarow b { font-weight: 700; color: ${c.ink}; }
.tvb-locator { width: 24mm; height: 24mm; flex: none; object-fit: contain; }
.tvb-dayhead-rule { flex: none; border-top: ${T.line.hair} solid ${c.rule}; }

.tvb-titleblock { position: absolute; color: ${c.ink}; }
.tvb-booktitle { margin: 2.4mm 0 0; font-weight: 800; line-height: ${T.leading.display}; letter-spacing: ${T.tracking.display}; }
.tvb-booktitle.l { font-size: ${T.size['display-s']}; }
.tvb-booktitle.m { font-size: 30pt; }
.tvb-subtitle { margin: 2.4mm 0 0; font-size: ${T.size.lead}; color: ${c['ink-soft']}; }
.tvb-titlemeta {
  margin-top: 5mm; padding-top: 3mm; border-top: ${T.line.hair} solid ${c.rule};
  display: flex; justify-content: space-between; align-items: center;
  font-size: ${T.size.lead}; color: ${c['ink-soft']};
}
.tvb-titlemeta .flags { display: inline-flex; gap: 1.4mm; }

.tvb-stats { position: absolute; color: ${c.ink}; }
.tvb-hero-figure { display: flex; align-items: baseline; gap: 3mm; margin-top: 3mm; }
.tvb-hero-figure .v { font-size: ${T.size.display}; font-weight: 800; line-height: 0.9; letter-spacing: ${T.tracking.display}; }
.tvb-hero-figure .u { font-size: ${T.size['title-s']}; font-weight: 700; color: ${c['ink-soft']}; }
.tvb-figures {
  display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; margin-top: 7mm;
  border-top: ${T.line.rule} solid ${c.ink}; padding-top: 3.5mm;
}
.tvb-figure { display: flex; flex-direction: column; gap: 0.8mm; }
.tvb-figure .v { font-size: ${T.size.figure}; font-weight: 800; line-height: 1; letter-spacing: -0.02em; }
.tvb-figure .l {
  font-size: ${T.size.kicker}; font-weight: 700; letter-spacing: ${T.tracking.caps};
  text-transform: uppercase; color: ${c.muted};
}
.tvb-stats-lead { margin: 3mm 0 0; max-width: 130mm; font-size: 9pt; line-height: 1.4; color: ${c['ink-soft']}; }
.tvb-chart-block { margin-top: 6mm; }
.tvb-chart-title {
  margin: 0 0 1.6mm; font-size: ${T.size.kicker}; font-weight: 700; letter-spacing: ${T.tracking.caps};
  text-transform: uppercase; color: ${c.muted};
}
.tvb-chart { display: block; overflow: visible; font-family: inherit; }
.tvb-modes { display: flex; flex-wrap: wrap; gap: 1mm 5mm; margin-top: 2mm; font-size: ${T.size.meta}; color: ${c['ink-soft']}; }
.tvb-modes > span { display: inline-flex; align-items: center; gap: 1.4mm; }
.tvb-modes i { display: inline-block; width: 2.6mm; height: 2.6mm; }
.tvb-modes b { color: ${c.ink}; font-weight: 700; }
.tvb-countries {
  margin-top: 2mm; display: flex; flex-wrap: wrap; gap: 2mm 5mm;
  font-size: ${T.size.meta}; font-weight: 600; color: ${c['ink-soft']};
}
.tvb-countries > span { display: inline-flex; align-items: center; gap: 1.4mm; }

.tvb-signature { position: absolute; overflow: visible; }
.tvb-closing-auto { position: absolute; text-align: center; color: ${c.ink}; }
.tvb-closing-auto .tvb-kicker { justify-content: center; }
.tvb-closing-title { margin: 2mm 0 3mm; font-size: ${T.size.title}; font-weight: 800; line-height: ${T.leading.title}; }
.tvb-closing-line { margin: 0 0 1.2mm; font-size: 8.5pt; color: ${c['ink-soft']}; }
.tvb-closing-line.muted { color: ${c.muted}; }
.tvb-closing-auto.side { text-align: left; }
.tvb-closing-auto.side .tvb-kicker { justify-content: flex-start; }
.tvb-closing-facts { display: flex; flex-wrap: wrap; gap: 1.5mm 5mm; margin-top: 4mm; font-size: 8.5pt; color: ${c['ink-soft']}; }
.tvb-closing-facts b { font-size: 13pt; font-weight: 800; color: ${c.ink}; }
.tvb-travelers { position: absolute; text-align: center; color: ${c.ink}; }
.tvb-travelers .tvb-kicker { justify-content: center; }
.tvb-travelers-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 8mm 12mm; margin-top: 9mm; }
.tvb-traveler { margin: 0; display: flex; flex-direction: column; align-items: center; gap: 3.5mm; }
.tvb-traveler figcaption { font-size: 11pt; font-weight: 700; }
.tvb-avatar { display: block; border-radius: 50%; object-fit: cover; }
.tvb-avatar.initials { display: flex; align-items: center; justify-content: center; color: #ffffff; font-weight: 800; }
.tvb-chapter { position: absolute; color: ${c['on-deep']}; display: flex; flex-direction: column; }
.tvb-chapter .tvb-kicker { color: ${c['on-deep-muted']}; }
.tvb-chapter-head { display: flex; align-items: flex-start; gap: 5mm; margin-top: 3mm; }
.tvb-chapter-head .n { font-size: 74pt; font-weight: 800; line-height: 0.78; letter-spacing: -0.04em; flex: none; }
.tvb-chapter-title { margin: 0.6mm 0 0; font-weight: 800; line-height: ${T.leading.display}; letter-spacing: ${T.tracking.display}; color: ${c['on-deep']}; }
.tvb-chapter-title.m { font-size: ${T.size['display-s']}; }
.tvb-chapter-title.s { font-size: 21pt; }
.tvb-chapter-meta {
  margin: 2.6mm 0 0; display: flex; align-items: center; gap: 2mm;
  font-size: ${T.size.meta}; font-weight: 700; letter-spacing: ${T.tracking.caps}; text-transform: uppercase;
  color: ${c['on-deep-muted']};
}
.tvb-chapter-figures {
  margin-top: auto; display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm;
  border-top: ${T.line.hair} solid ${c['on-deep-muted']}; padding-top: 3mm;
}
.tvb-chapter-figures > div { display: flex; flex-direction: column; gap: 0.8mm; }
.tvb-chapter-figures .v { font-size: ${T.size.figure}; font-weight: 800; line-height: 1; letter-spacing: -0.02em; }
.tvb-chapter-figures .l {
  font-size: ${T.size.kicker}; font-weight: 700; letter-spacing: ${T.tracking.caps};
  text-transform: uppercase; color: ${c['on-deep-muted']};
}
.tvb-chapter-map { position: absolute; display: block; }
.tvb-imprint { position: absolute; font-size: 6.2pt; line-height: 1.4; color: ${c.muted}; }
`;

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
${AUTO_CSS}`;
