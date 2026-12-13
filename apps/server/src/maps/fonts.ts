// Figtree als Daten-URL für SVG-Karten (ein SVG in `<img>` lädt keine fremden Schriftdateien).
// Die Dateien kommen aus @fontsource/figtree (SIL Open Font License), das @tvb/render ohnehin nutzt.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FACES = [
  { weight: 600, style: 'normal' },
  { weight: 700, style: 'normal' },
  { weight: 800, style: 'normal' },
  { weight: 400, style: 'italic' },
] as const;

/** `@font-face`-Regeln mit eingebetteten Schriften; leer, wenn die Dateien fehlen. */
export async function embeddedFontCss(): Promise<string> {
  const renderSrc = path.dirname(fileURLToPath(import.meta.resolve('@tvb/render/tokens')));
  const dir = path.join(renderSrc, '../node_modules/@fontsource/figtree/files');
  const rules: string[] = [];
  for (const f of FACES) {
    try {
      const data = await readFile(path.join(dir, `figtree-latin-${f.weight}-${f.style}.woff2`));
      rules.push(
        `@font-face{font-family:Figtree;font-weight:${f.weight};font-style:${f.style};src:url(data:font/woff2;base64,${data.toString('base64')}) format('woff2');}`,
      );
    } catch {
      // Ohne eingebettete Schrift fällt die Karte auf eine serifenlose Systemschrift zurück.
    }
  }
  return `${rules.join('')}text{font-family:Figtree,sans-serif;}`;
}
