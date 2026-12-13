// Ordner mit den Figtree-Schriftdateien aus @fontsource/figtree (SIL Open Font License).
// Direkte Abhängigkeit des Servers, damit die Dateien auch im Docker-Image (pnpm deploy --prod)
// vorhanden sind; @tvb/render ist dort nur eingebündelt, nicht installiert.

import { createRequire } from 'node:module';
import path from 'node:path';

export function figtreeFilesDir(): string {
  const pkg = createRequire(import.meta.url).resolve('@fontsource/figtree/package.json');
  return path.join(path.dirname(pkg), 'files');
}
