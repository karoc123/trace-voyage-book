import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type Config = {
  host: string;
  port: number;
  /** Data-Repo von TraceVoyage, nur lesend. */
  dataDir: string;
  /** Buchprojekte (`books/<bookId>/`). */
  booksDir: string;
  /** Bildderivate und andere wiederherstellbare Daten. */
  cacheDir: string;
  /** Gebaute SPA (Ausgabe von `vite build`). */
  webDistDir: string;
  /** Wie viele Bildjobs (sharp) gleichzeitig laufen dürfen. Klein halten für den Raspberry Pi 5. */
  imageConcurrency: number;
  /** Optional: Schriftdatei für Emoji (Standard: Systemschrift „Noto Color Emoji“). */
  emojiFontFile?: string | undefined;
  /** Natural Earth für Karten bei Bedarf herunterladen (`MAP_DOWNLOAD=0` schaltet ab). */
  mapDownload: boolean;
};

const here = path.dirname(fileURLToPath(import.meta.url));
// Gilt für src/ (tsx) und dist/ (Bundle): beide liegen eine Ebene unter apps/server.
const repoRoot = path.resolve(here, '../../..');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 8080);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Ungültiger PORT: ${env.PORT}`);
  }
  const imageConcurrency = Number(env.IMAGE_CONCURRENCY ?? 2);
  if (!Number.isInteger(imageConcurrency) || imageConcurrency < 1 || imageConcurrency > 64) {
    throw new Error(`Ungültige IMAGE_CONCURRENCY: ${env.IMAGE_CONCURRENCY}`);
  }
  return {
    host: env.HOST ?? '0.0.0.0',
    port,
    dataDir: path.resolve(env.DATA_DIR ?? path.join(repoRoot, 'fixtures/data')),
    booksDir: path.resolve(env.BOOKS_DIR ?? path.join(repoRoot, 'books')),
    cacheDir: path.resolve(env.CACHE_DIR ?? path.join(repoRoot, '.cache')),
    webDistDir: path.resolve(env.WEB_DIST_DIR ?? path.join(repoRoot, 'apps/web/dist')),
    imageConcurrency,
    emojiFontFile: env.EMOJI_FONT_FILE ? path.resolve(env.EMOJI_FONT_FILE) : undefined,
    mapDownload: !['0', 'false', 'no'].includes((env.MAP_DOWNLOAD ?? '1').toLowerCase()),
  };
}
