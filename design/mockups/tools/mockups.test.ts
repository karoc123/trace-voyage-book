// Wächter für die Design-Mockups: Tokens synchron, keine Transparenz im Druckpfad, Verweise vollständig.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tokensToCss } from '@tvb/render/tokens';
import { CSS_PATTERNS } from '../../../packages/render/eslint/no-print-transparency.js';
import { MOCKUPS } from './list.ts';
import { mockupsDir } from './paths.ts';

const read = (rel: string) => readFileSync(join(mockupsDir, rel), 'utf8');
const pages = readdirSync(join(mockupsDir, 'pages'))
  .filter((f) => f.endsWith('.html'))
  .map((f) => `pages/${f}`);
const flags = readdirSync(join(mockupsDir, 'assets/flags')).map((f) => `assets/flags/${f}`);

// Alles, was auf einer Buchseite landet. Die Editor-Mockups sind Bildschirm-UI und ausgenommen.
const PRINT_FILES = ['book.css', 'tokens.css', 'mockup.js', 'assets/map/karten.js', ...pages, ...flags];
const SVG_ALPHA = /\b(?:fill-|stroke-|stop-)?opacity\s*=/i;

describe('Design-Mockups', () => {
  it('tokens.css entspricht den Theme-Tokens aus packages/render', () => {
    expect(read('tokens.css')).toBe(tokensToCss());
  });

  it.each(PRINT_FILES)('%s enthält keine Transparenz', (file) => {
    const text = read(file);
    const hits = CSS_PATTERNS.filter(([re]) => re.test(text)).map(([, what]) => what);
    if (SVG_ALPHA.test(text)) hits.push('SVG-Deckkraft');
    expect(hits).toEqual([]);
  });

  it('alle Mockups aus der Liste existieren', () => {
    for (const m of MOCKUPS) expect(existsSync(join(mockupsDir, m.file)), m.file).toBe(true);
  });

  it('alle Bild- und Flaggenverweise der Seiten zeigen auf vorhandene Dateien', () => {
    for (const file of [...pages, ...MOCKUPS.filter((m) => m.kind === 'editor').map((m) => m.file)]) {
      for (const [, ref] of read(file).matchAll(/src="\.\.\/(assets\/[^"]+)"/g)) {
        expect(existsSync(join(mockupsDir, ref!)), `${file} → ${ref}`).toBe(true);
      }
    }
  });
});
