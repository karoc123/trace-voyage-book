import { access, constants } from 'node:fs/promises';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { APP_NAME } from '@tvb/core';
import { BookGenerator } from './books/generate.ts';
import { BookStore } from './books/store.ts';
import type { Config } from './config.ts';
import { DataRepoReader } from './data/reader.ts';
import { JobQueue } from './export/jobs.ts';
import { createLimiter } from './limit.ts';
import { EmojiService } from './media/emoji.ts';
import { FlagService } from './media/flags.ts';
import { ImageService } from './media/images.ts';
import { registerBookRoutes } from './routes/books.ts';
import { registerEmojiRoutes } from './routes/emoji.ts';
import { registerExportRoutes } from './routes/export.ts';
import { registerFlagRoutes } from './routes/flags.ts';
import { registerMediaRoutes } from './routes/media.ts';
import { registerTripRoutes } from './routes/trips.ts';

export type HealthResponse = {
  status: 'ok';
  app: string;
  dataDir: { readable: boolean };
  booksDir: { writable: boolean };
};

async function canAccess(dir: string, mode: number): Promise<boolean> {
  try {
    await access(dir, mode);
    return true;
  } catch {
    return false;
  }
}

/** Adresse, unter der Chromium (im selben Container/Rechner) die eigene SPA erreicht. */
export function internalBaseUrl(app: FastifyInstance): string {
  const addr = app.server.address();
  if (!addr || typeof addr === 'string') throw new Error('Server lauscht nicht auf TCP');
  const unspecified = addr.address === '0.0.0.0' || addr.address === '::';
  const host = unspecified ? '127.0.0.1' : addr.family === 'IPv6' ? `[${addr.address}]` : addr.address;
  return `http://${host}:${addr.port}`;
}

export async function buildApp(config: Config, opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false });

  app.get('/api/health', async (): Promise<HealthResponse> => ({
    status: 'ok',
    app: APP_NAME,
    dataDir: { readable: await canAccess(config.dataDir, constants.R_OK) },
    booksDir: { writable: await canAccess(config.booksDir, constants.W_OK) },
  }));

  const reader = new DataRepoReader(config.dataDir);
  const images = new ImageService({
    tripsDir: reader.tripsDir,
    cacheDir: config.cacheDir,
    concurrency: config.imageConcurrency,
    onError: (err, file) => app.log.warn({ err, file }, 'Bild nicht lesbar'),
  });
  const store = new BookStore(config.booksDir);
  registerTripRoutes(app, { reader, images });
  registerMediaRoutes(app, { images });
  const generator = new BookGenerator({
    reader,
    images,
    store,
    cacheDir: config.cacheDir,
    mapDownload: config.mapDownload,
    log: (msg) => app.log.info(msg),
  });
  registerBookRoutes(app, { store, generator });
  const emoji = new EmojiService({
    cacheDir: config.cacheDir,
    fontFile: config.emojiFontFile,
    limit: createLimiter(config.imageConcurrency),
  });
  registerEmojiRoutes(app, { emoji });
  registerFlagRoutes(app, { flags: new FlagService() });
  const jobs = new JobQueue((err, job) =>
    app.log.error({ err, jobId: job.id, bookId: job.bookId }, 'Job fehlgeschlagen'),
  );
  registerExportRoutes(app, {
    store,
    jobs,
    baseUrl: () => internalBaseUrl(app),
    refreshMaps: async (bookId) => {
      const book = await store.get(bookId);
      const trip = book && (await generator.trip(book.tripId));
      if (book && trip) await generator.mapAssets(book, trip);
    },
  });
  app.addHook('onClose', async () => images.flushAll());

  const hasWebDist = await canAccess(path.join(config.webDistDir, 'index.html'), constants.R_OK);
  if (hasWebDist) {
    await app.register(fastifyStatic, { root: config.webDistDir, wildcard: false });
  } else {
    app.log.warn(`Keine gebaute SPA unter ${config.webDistDir} – nur die API ist erreichbar.`);
  }

  // SPA-Fallback: Unbekannte GET-Pfade außerhalb von /api liefern index.html (Client-Routing).
  app.setNotFoundHandler(async (request, reply) => {
    const isApi = request.url === '/api' || request.url.startsWith('/api/');
    if (request.method === 'GET' && !isApi && hasWebDist) {
      return reply.type('text/html').sendFile('index.html');
    }
    return reply.code(404).send({ error: 'Not Found' });
  });

  return app;
}
