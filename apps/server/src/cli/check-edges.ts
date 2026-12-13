// Weiße Ränder eines fertigen PDFs finden (braucht `pdftoppm` aus poppler-utils).
//
//   pnpm --filter @tvb/server check-edges <pdf> [--dpi=150] [--min-mm=1]
//
// Listet je Seite die weißen Ränder ab `--min-mm` und alle Haarstriche (Rundungsartefakte am Rand).
// Exit-Code 1, wenn ein Haarstrich gefunden wurde. Ob ein breiter weißer Rand gewollt ist (Textseite)
// oder ein Fehler (Bildseite mit Steg am Bund), entscheidet der Blick auf die Seite.

import { EDGES, hasPdftoppm, pdfEdges } from '../export/edgeCheck.ts';
import { fail } from './common.ts';

const file = process.argv.slice(2).find((a) => !a.startsWith('--'));
const opt = (name: string, fallback: number) => {
  const raw = process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  return raw ? Number(raw) : fallback;
};
if (!file) {
  console.error('Aufruf: check-edges <pdf> [--dpi=150] [--min-mm=1]');
  process.exit(2);
}
if (!(await hasPdftoppm())) fail('pdftoppm fehlt (Paket poppler-utils).');

const minMm = opt('min-mm', 1);
const pages = await pdfEdges(file, { dpi: opt('dpi', 150) });
let hairlines = 0;
for (const p of pages) {
  const strips = EDGES.filter((e) => p.whiteMm[e] >= minMm).map((e) => `${e} ${p.whiteMm[e]} mm`);
  if (p.hairlines.length > 0) hairlines++;
  if (strips.length === 0 && p.hairlines.length === 0) continue;
  const parts = [...strips, ...p.hairlines.map((e) => `Haarstrich ${e} (${p.whiteMm[e]} mm)`)];
  console.log(`Seite ${p.page}: ${parts.join(', ')}`);
}
console.log(`${pages.length} Seiten geprüft, ${hairlines} mit Haarstrich.`);
process.exit(hairlines > 0 ? 1 : 0);
