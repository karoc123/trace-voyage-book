import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Verzeichnis design/mockups. */
export const mockupsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
