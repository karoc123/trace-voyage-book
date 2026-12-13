import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  applyAlternative,
  BookOptionsSchema,
  BookSchemaError,
  createId,
  CreateBookRequestSchema,
  EntryStateSchema,
  pageAlternatives,
  relayoutEntry,
  type BackupInfo,
  type Book,
  type BookSummary,
  type LayoutContext,
  type TrashEntry,
} from '@tvb/core';
import type { BookGenerator } from '../books/generate.ts';
import { BookConflictError, BookNotFoundError, type BookStore, type VersionedBook } from '../books/store.ts';
import { prepareAvatar, UPLOAD_MAX_BYTES, UPLOAD_TYPES, UploadError } from '../books/upload.ts';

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
  if (err instanceof BookConflictError) {
    return reply
      .code(409)
      .header('etag', err.currentEtag)
      .send({ error: 'Das Buch wurde inzwischen anderswo geändert', code: 'conflict', etag: err.currentEtag });
  }
  if (err instanceof BookNotFoundError) return reply.code(404).send({ error: 'Buch nicht gefunden' });
  if (err instanceof BookSchemaError) return reply.code(400).send({ error: err.message, issues: err.issues });
  throw err;
}

/** Buch mit Versionskennung im ETag-Header (der Editor speichert mit If-Match dagegen). */
function sendVersioned(reply: FastifyReply, v: VersionedBook) {
  return reply.header('etag', v.etag).send(v.book);
}

const EntryPatchSchema = EntryStateSchema.partial().strict();

type PageParams = { Params: { id: string; pageId: string } };

export function registerBookRoutes(app: FastifyInstance, deps: { store: BookStore; generator: BookGenerator }) {
  const { store, generator } = deps;
  // Bild-Uploads kommen als roher Body (kein Multipart, keine weitere Abhängigkeit).
  app.addContentTypeParser([...UPLOAD_TYPES], { parseAs: 'buffer', bodyLimit: UPLOAD_MAX_BYTES }, (_req, body, done) =>
    done(null, body),
  );

  /** Buch und zugehöriger Trip (mit Bildmaßen) oder eine 404-Antwort. */
  async function loadWithTrip(reply: FastifyReply, id: string) {
    const book = await store.get(id);
    if (!book) {
      void reply.code(404).send({ error: 'Buch nicht gefunden' });
      return null;
    }
    const trip = await generator.trip(book.tripId);
    if (!trip) {
      void reply.code(409).send({ error: `Trip ${book.tripId} nicht im Data-Repo` });
      return null;
    }
    return { book, trip };
  }

  app.get('/api/books', async (): Promise<BookSummary[]> =>
    store.list((id, err) => app.log.warn({ err, bookId: id }, 'book.json ungültig, übersprungen')),
  );

  app.post('/api/books', async (request, reply) => {
    const body = CreateBookRequestSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Anfrage', issues: body.error.issues });
    const trip = await generator.trip(body.data.tripId);
    if (!trip) return reply.code(404).send({ error: 'Trip nicht gefunden' });
    const { tripId: _tripId, ...options } = body.data;
    let id = createId();
    while (await store.exists(id)) id = createId();
    // Vorschlag des Auto-Layouts (PLAN.md 5)
    const { book } = await generator.create({ ...dropUndefined(options), id, trip });
    const saved = await store.saveVersioned(book);
    return reply.code(201).header('etag', saved.etag).send(saved.book);
  });

  // „Neu generieren“: Sicherung, dann alle Anpassungen verwerfen und neu setzen (PLAN.md 5.3).
  app.post<IdParams>('/api/books/:id/regenerate', async (request, reply) => {
    try {
      const loaded = await loadWithTrip(reply, request.params.id);
      if (!loaded) return reply;
      const backup = await store.backup(loaded.book.id);
      const { book, report } = await generator.regenerate(loaded.book, loaded.trip);
      const saved = await store.saveVersioned(book);
      return reply.header('etag', saved.etag).send({ book: saved.book, report, backup });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  // Editor: Eintragszustand ändern (Gewicht, Hauptbild, Ausschluss, Text …) und nur dessen Seiten
  // neu setzen. Body: Teil von `EntryState`, leer = nur neu setzen.
  app.post<{ Params: { id: string; entryId: string } }>(
    '/api/books/:id/entries/:entryId/layout',
    async (request, reply) => {
      try {
        const patch = EntryPatchSchema.safeParse(request.body ?? {});
        if (!patch.success) return reply.code(400).send({ error: 'Ungültige Anfrage', issues: patch.error.issues });
        const loaded = await loadWithTrip(reply, request.params.id);
        if (!loaded) return reply;
        const { book, trip } = loaded;
        const entryId = request.params.entryId;
        const state = book.entries[entryId];
        if (!state || !trip.entries.some((e) => e.id === entryId)) {
          return reply.code(404).send({ error: 'Eintrag nicht gefunden' });
        }
        const next: Book = {
          ...book,
          entries: { ...book.entries, [entryId]: { ...state, ...dropUndefined(patch.data) } },
        };
        const opts = await generator.layoutOptions(next, trip);
        return sendVersioned(reply, await store.saveVersioned(relayoutEntry(next, trip, entryId, opts)));
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  // Editor: alles, damit der Browser selbst setzen kann (Alternativen, Eintrag neu setzen) –
  // dieselben Karten-Dateien und dieselbe Schriftmetrik wie hier (PLAN.md 12, Phase 4).
  app.get<IdParams>('/api/books/:id/layout-context', async (request, reply): Promise<LayoutContext> => {
    try {
      const loaded = await loadWithTrip(reply, request.params.id);
      if (!loaded) return reply;
      return await generator.layoutContext(loaded.book, loaded.trip);
    } catch (err) {
      return handleError(reply, err);
    }
  });

  // Editor: alternative Aufteilungen einer Bildseite (Rang 0 = bestes Layout).
  app.get<PageParams>('/api/books/:id/pages/:pageId/alternatives', async (request, reply) => {
    try {
      const loaded = await loadWithTrip(reply, request.params.id);
      if (!loaded) return reply;
      const opts = await generator.layoutOptions(loaded.book, loaded.trip);
      if (!loaded.book.pages.some((p) => p.id === request.params.pageId)) {
        return reply.code(404).send({ error: 'Seite nicht gefunden' });
      }
      return pageAlternatives(loaded.book, loaded.trip, request.params.pageId, opts);
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post<{ Params: { id: string; pageId: string; rank: string } }>(
    '/api/books/:id/pages/:pageId/alternatives/:rank',
    async (request, reply) => {
      try {
        const loaded = await loadWithTrip(reply, request.params.id);
        if (!loaded) return reply;
        const opts = await generator.layoutOptions(loaded.book, loaded.trip);
        const alt = pageAlternatives(loaded.book, loaded.trip, request.params.pageId, opts).find(
          (a) => String(a.rank) === request.params.rank,
        );
        if (!alt) return reply.code(404).send({ error: 'Alternative nicht gefunden' });
        return sendVersioned(
          reply,
          await store.saveVersioned(applyAlternative(loaded.book, request.params.pageId, alt)),
        );
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  app.get<IdParams>('/api/books/:id', async (request, reply) => {
    try {
      const v = await store.read(request.params.id);
      return v ? sendVersioned(reply, v) : reply.code(404).send({ error: 'Buch nicht gefunden' });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.put<IdParams>('/api/books/:id', { bodyLimit: BOOK_BODY_LIMIT }, async (request, reply) => {
    try {
      if (!(await store.exists(request.params.id))) return reply.code(404).send({ error: 'Buch nicht gefunden' });
      const body = request.body as Partial<Book> | undefined;
      if (body?.id !== request.params.id) return reply.code(400).send({ error: 'id im Dokument passt nicht zur URL' });
      // Editor-Autosave: mit If-Match nur auf der Fassung, die der Client kennt (sonst 409).
      // Ohne If-Match gilt „letzter Stand gewinnt“ (PLAN.md 1), z. B. für „meine Fassung behalten“.
      const ifMatch = request.headers['if-match'];
      const saved = await store.saveVersioned(body as Book, typeof ifMatch === 'string' ? ifMatch : undefined);
      // `Prefer: return=minimal`: nur die neue Version, nicht das ganze Buch zurückschicken.
      if (String(request.headers.prefer ?? '').includes('return=minimal')) {
        return reply.code(204).header('etag', saved.etag).send();
      }
      return sendVersioned(reply, saved);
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

  // „Zuletzt gelöscht“: Papierkorb unter books/.trash/ auflisten, zurückholen, endgültig löschen.
  app.get('/api/trash', async (): Promise<TrashEntry[]> =>
    store.listTrash((trashId, err) => app.log.warn({ err, trashId }, 'Papierkorb-Eintrag unlesbar, übersprungen')),
  );

  app.post<{ Params: { trashId: string } }>('/api/trash/:trashId/restore', async (request, reply) => {
    try {
      return sendVersioned(reply, await store.restoreTrash(request.params.trashId));
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.delete<{ Params: { trashId: string } }>('/api/trash/:trashId', async (request, reply) => {
    try {
      await store.purgeTrash(request.params.trashId);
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

  // Profilbild einer reisenden Person hochladen (Body: JPEG/PNG/WebP, `?traveler=<Name>`). Speichert
  // ein geprüftes, neu kodiertes JPEG unter assets/ und liefert den Dateinamen; das Buch selbst
  // ändert der Editor (rückgängig machbar) über `travelers[].avatarAsset`.
  app.post<{ Params: { id: string }; Querystring: { traveler?: string } }>(
    '/api/books/:id/assets',
    { bodyLimit: UPLOAD_MAX_BYTES },
    async (request, reply) => {
      try {
        if (!(await store.exists(request.params.id))) return reply.code(404).send({ error: 'Buch nicht gefunden' });
        const traveler = String(request.query.traveler ?? '').trim();
        if (!traveler || traveler.length > 80) return reply.code(400).send({ error: 'Name der Person fehlt' });
        if (!Buffer.isBuffer(request.body)) return reply.code(415).send({ error: 'Nur JPEG, PNG oder WebP' });
        const { file, jpeg } = await prepareAvatar(request.body, request.headers['content-type'], traveler);
        const target = store.assetPath(request.params.id, file);
        if (!target) return reply.code(400).send({ error: 'Ungültiger Dateiname' });
        await mkdir(store.assetsDir(request.params.id), { recursive: true });
        await writeFile(target, jpeg);
        return reply.code(201).send({ file });
      } catch (err) {
        if (err instanceof UploadError) return reply.code(err.status).send({ error: err.message });
        return handleError(reply, err);
      }
    },
  );

  // Karten neu erzeugen (Übersicht, Kapitelkarten, Ortsmarken) für die übergebenen oder die
  // gespeicherten Optionen; liefert den Layout-Kontext. Das Buch selbst bleibt unverändert – der
  // Editor setzt danach im Browser neu (`applyBookOptions`).
  app.post<IdParams>('/api/books/:id/maps', async (request, reply): Promise<LayoutContext> => {
    try {
      const body = BookOptionsSchema.partial().safeParse(
        (request.body as { options?: unknown } | undefined)?.options ?? {},
      );
      if (!body.success) return reply.code(400).send({ error: 'Ungültige Optionen', issues: body.error.issues });
      const loaded = await loadWithTrip(reply, request.params.id);
      if (!loaded) return reply;
      const book: Book = { ...loaded.book, options: { ...loaded.book.options, ...dropUndefined(body.data) } };
      await generator.mapAssets(book, loaded.trip);
      return await generator.layoutContext(book, loaded.trip);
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
      return sendVersioned(reply, await store.restore(request.params.id, request.params.file));
    } catch (err) {
      return handleError(reply, err);
    }
  });
}

type Defined<T> = { [K in keyof T]?: Exclude<T[K], undefined> };

function dropUndefined<T extends Record<string, unknown>>(obj: T): Defined<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Defined<T>;
}
