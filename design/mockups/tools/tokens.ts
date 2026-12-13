// Schreibt design/mockups/tokens.css aus den Theme-Tokens in packages/render (Quelle der Wahrheit).
import { writeFile } from 'node:fs/promises';
import { tokensToCss } from '@tvb/render/tokens';
import { mockupsDir } from './paths.ts';

const target = `${mockupsDir}/tokens.css`;
await writeFile(target, tokensToCss());
console.log(`geschrieben: ${target}`);
