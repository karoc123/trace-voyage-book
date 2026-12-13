import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { BookStore } from '../books/store.ts';
import { EXPORT_FILES, exportContactSheet, exportInterior, launchBrowser, writeAtomic } from '../export/exporter.ts';
import { CoverDimsMissingError, exportCover } from '../export/cover.ts';
import type { JobQueue } from '../export/jobs.ts';

const ExportRequestSchema = z
  .object({
    /** `interior` (Standard): Innenteil (+ Kontaktbogen); `cover`: Umschlag als eigene PDF. */
    part: z.enum(['interior', 'cover']).optional(),
    contactSheet: z.boolean().optional(),
  })
  .optional();

export type ExportDeps = {
  store: BookStore;
  jobs: JobQueue;
  /** Basis-URL, unter der Chromium die eigene Druck-Route erreicht. */
  baseUrl: () => string;
  /** Karten vor dem Export nach den gespeicherten Optionen neu zeichnen (Stil, Fotomarken). */
  refreshMaps?: (bookId: string) => Promise<void>;
};

export function exportsDir(booksDir: string, bookId: string): string {
  return path.join(booksDir, bookId, 'exports');
}

/** Exportiert Innenteil (und optional Kontaktbogen) eines Buchs; vorher wird `book.json` gesichert. */
export async function runExport(
  deps: Omit<ExportDeps, 'jobs'>,
  bookId: string,
  opts: { contactSheet?: boolean; onProgress?: (phase: string, done: number, total: number) => void } = {},
) {
  const book = await deps.store.get(bookId);
  if (!book) throw new Error(`Buch ${bookId} nicht gefunden`);
  await deps.store.backup(bookId);
  await deps.refreshMaps?.(bookId);
  const dir = exportsDir(deps.store.booksDir, bookId);
  const browser = await launchBrowser();
  try {
    const interior = await exportInterior({
      baseUrl: deps.baseUrl(),
      book,
      outFile: path.join(dir, EXPORT_FILES.interior),
      browser,
      onProgress: (p) => opts.onProgress?.(p.phase, p.done, p.total),
    });
    await writeAtomic(path.join(dir, EXPORT_FILES.interiorCheck), JSON.stringify(interior.check, null, 2) + '\n');
    const files: string[] = [EXPORT_FILES.interior, EXPORT_FILES.interiorCheck];
    if (opts.contactSheet) {
      await exportContactSheet({
        baseUrl: deps.baseUrl(),
        bookId,
        outFile: path.join(dir, EXPORT_FILES.contactSheet),
        browser,
      });
      files.push(EXPORT_FILES.contactSheet);
    }
    const { jpegMd5: _md5, ...images } = interior.check.images;
    return {
      files,
      check: { ...interior.check, images },
      textOverflowPages: interior.textOverflowPages,
      timings: interior.timings,
    };
  } finally {
    await browser.close();
  }
}

/** Exportiert den Umschlag (`cover.pdf` + Prüfung); verlangt Maße aus dem Coverrechner. */
export async function runCoverExport(
  deps: Omit<ExportDeps, 'jobs'>,
  bookId: string,
  opts: { onProgress?: (phase: string, done: number, total: number) => void } = {},
) {
  const book = await deps.store.get(bookId);
  if (!book) throw new Error(`Buch ${bookId} nicht gefunden`);
  if (!book.cover.dims) throw new CoverDimsMissingError();
  await deps.store.backup(bookId);
  // Karte der Rückseite nach den aktuellen Maßen
  if (book.cover.back.kind === 'map') await deps.refreshMaps?.(bookId);
  const dir = exportsDir(deps.store.booksDir, bookId);
  const result = await exportCover({
    baseUrl: deps.baseUrl(),
    book,
    outFile: path.join(dir, EXPORT_FILES.cover),
    onProgress: (p) => opts.onProgress?.(p.phase, p.done, p.total),
  });
  await writeAtomic(path.join(dir, EXPORT_FILES.coverCheck), JSON.stringify(result.check, null, 2) + '\n');
  const { jpegMd5: _md5, ...images } = result.check.images;
  return {
    files: [EXPORT_FILES.cover, EXPORT_FILES.coverCheck],
    check: { ...result.check, images },
    timings: result.timings,
  };
}

const CONTENT_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.json': 'application/json',
};

export function registerExportRoutes(app: FastifyInstance, deps: ExportDeps) {
  app.post<{ Params: { id: string } }>('/api/books/:id/export', async (request, reply) => {
    const body = ExportRequestSchema.safeParse(request.body ?? undefined);
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Anfrage', issues: body.error.issues });
    const { id } = request.params;
    if (!(await deps.store.exists(id))) return reply.code(404).send({ error: 'Buch nicht gefunden' });
    if (body.data?.part === 'cover') {
      const book = await deps.store.get(id);
      if (!book?.cover.dims) return reply.code(409).send({ error: new CoverDimsMissingError().message });
      // Maße für eine andere Seitenzahl/ein anderes Papier geholt: Rücken stimmt nicht mehr.
      const { pages, paper } = book.cover.dims;
      if ((pages !== undefined && pages !== book.pages.length) || (paper !== undefined && paper !== book.paper)) {
        return reply.code(409).send({
          error: `Umschlagmaße gelten für ${pages ?? '?'} Seiten/${paper ?? '?'}, das Buch hat ${book.pages.length} Seiten/${book.paper} – bitte im Coverrechner neu holen.`,
        });
      }
      const job = deps.jobs.enqueue('export-cover', id, (ctx) =>
        runCoverExport(deps, id, { onProgress: ctx.progress }),
      );
      return reply.code(202).send(job);
    }
    const job = deps.jobs.enqueue('export', id, (ctx) =>
      runExport(deps, id, { contactSheet: body.data?.contactSheet ?? true, onProgress: ctx.progress }),
    );
    return reply.code(202).send(job);
  });

  app.get<{ Params: { id: string } }>('/api/jobs/:id', async (request, reply) => {
    return deps.jobs.get(request.params.id) ?? reply.code(404).send({ error: 'Job nicht gefunden' });
  });

  app.get<{ Params: { id: string; file: string } }>('/api/books/:id/exports/:file', async (request, reply) => {
    const { id, file } = request.params;
    const allowed: string[] = Object.values(EXPORT_FILES);
    if (!allowed.includes(file) || !(await deps.store.exists(id))) {
      return reply.code(404).send({ error: 'Datei nicht gefunden' });
    }
    const full = path.join(exportsDir(deps.store.booksDir, id), file);
    try {
      await stat(full);
    } catch {
      return reply.code(404).send({ error: 'Datei nicht gefunden' });
    }
    reply.header('cache-control', 'no-cache');
    if (file.endsWith('.pdf')) reply.header('content-disposition', `attachment; filename="${id}-${file}"`);
    return reply.type(CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream').send(createReadStream(full));
  });
}
