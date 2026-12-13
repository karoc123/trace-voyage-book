import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  BookSchemaError,
  createBook,
  createId,
  CreateBookRequestSchema,
  type BackupInfo,
  type Book,
  type BookSummary,
} from '@tvb/core';
import { BookNotFoundError, type BookStore } from '../books/store.ts';
import type { DataRepoReader } from '../data/reader.ts';

/** Ganze Bücher mit 150+ Seiten passen sicher hinein (Fastify-Standard wäre 1 MB). */
const BOOK_BODY_LIMIT = 20 * 1024 * 1024;

type IdParams = { Params: { id: string } };

const ASSET_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function handleError(reply: FastifyReply, err: unknown) {
  if (err instanceof BookNotFoundError) return reply.code(404).send({ error: 'Buch nicht gefunden' });
  if (err instanceof BookSchemaError) return reply.code(400).send({ error: err.message, issues: err.issues });
  throw err;
}

export function registerBookRoutes(app: FastifyInstance, deps: { store: BookStore; reader: DataRepoReader }) {
  const { store, reader } = deps;

  app.get('/api/books', async (): Promise<BookSummary[]> =>
    store.list((id, err) => app.log.warn({ err, bookId: id }, 'book.json ungültig, übersprungen')),
  );

  app.post('/api/books', async (request, reply) => {
    const body = CreateBookRequestSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Anfrage', issues: body.error.issues });
    const trip = await reader.readTrip(body.data.tripId);
    if (!trip) return reply.code(404).send({ error: 'Trip nicht gefunden' });
    const { tripId: _tripId, ...options } = body.data;
    let id = createId();
    while (await store.exists(id)) id = createId();
    const book = createBook({ ...dropUndefined(options), id, trip });
    return reply.code(201).send(await store.save(book));
  });

  app.get<IdParams>('/api/books/:id', async (request, reply) => {
    try {
      const book = await store.get(request.params.id);
      return book ?? reply.code(404).send({ error: 'Buch nicht gefunden' });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.put<IdParams>('/api/books/:id', { bodyLimit: BOOK_BODY_LIMIT }, async (request, reply) => {
    try {
      if (!(await store.exists(request.params.id))) return reply.code(404).send({ error: 'Buch nicht gefunden' });
      const body = request.body as Partial<Book> | undefined;
      if (body?.id !== request.params.id) return reply.code(400).send({ error: 'id im Dokument passt nicht zur URL' });
      return await store.save(body as Book);
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.delete<IdParams>('/api/books/:id', async (request, reply) => {
    try {
      await store.remove(request.params.id);
      return reply.code(204).send();
    } catch (err) {
      return handleError(reply, err);
    }
  });

  // Erzeugte Dateien (Karten des Auto-Layouts) unter books/<id>/assets/.
  app.get<{ Params: { id: string; file: string } }>('/api/books/:id/assets/:file', async (request, reply) => {
    try {
      const file = store.assetPath(request.params.id, request.params.file);
      const type = file ? ASSET_TYPES[path.extname(file).toLowerCase()] : undefined;
      if (!file || !type) return reply.code(404).send({ error: 'Datei nicht gefunden' });
      const data = await readFile(file).catch(() => null);
      if (!data) return reply.code(404).send({ error: 'Datei nicht gefunden' });
      return reply.type(type).header('cache-control', 'no-cache').send(data);
    } catch (err) {
      return handleError(reply, err);
    }
  });

  // Sicherungen (PLAN.md 4): Der Client legt vor „Neu generieren“ eine an, der Export ab Phase 2.
  app.get<IdParams>('/api/books/:id/backups', async (request, reply): Promise<BackupInfo[]> => {
    try {
      return await store.listBackups(request.params.id);
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post<IdParams>('/api/books/:id/backups', async (request, reply) => {
    try {
      return reply.code(201).send(await store.backup(request.params.id));
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post<{ Params: { id: string; file: string } }>('/api/books/:id/backups/:file/restore', async (request, reply) => {
    try {
      if (!(await store.exists(request.params.id))) return reply.code(404).send({ error: 'Buch nicht gefunden' });
      return await store.restore(request.params.id, request.params.file);
    } catch (err) {
      return handleError(reply, err);
    }
  });
}

type Defined<T> = { [K in keyof T]?: Exclude<T[K], undefined> };

function dropUndefined<T extends Record<string, unknown>>(obj: T): Defined<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Defined<T>;
}
