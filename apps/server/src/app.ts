import { access, constants } from 'node:fs/promises';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { APP_NAME } from '@tvb/core';
import { BookStore } from './books/store.ts';
import type { Config } from './config.ts';
import { DataRepoReader } from './data/reader.ts';
import { ImageService } from './media/images.ts';
import { registerBookRoutes } from './routes/books.ts';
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
  registerBookRoutes(app, { store, reader });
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
