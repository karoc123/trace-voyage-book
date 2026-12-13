import { createReadStream } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isImageName, isSafeSegment } from '../data/reader.ts';
import { OVERLAYS, type ImageService } from '../media/images.ts';

const QuerySchema = z.object({
  w: z.coerce.number().int().min(1).max(10000).optional(),
  overlay: z.enum(OVERLAYS).optional(),
  /**
   * Druck (PLAN.md 3.4): JPEG-Originale unverändert (Chromium übernimmt sie 1:1 ins PDF),
   * andere Formate als deckendes JPEG in voller Auflösung.
   */
  print: z.literal('1').optional(),
});

const isJpegName = (name: string) => /\.jpe?g$/i.test(name);

const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
};

type Params = { tripId: string; entryId?: string; name: string };

export function registerMediaRoutes(app: FastifyInstance, deps: { images: ImageService }) {
  const handler = async (request: FastifyRequest<{ Params: Params }>, reply: FastifyReply) => {
    const { tripId, entryId, name } = request.params;
    const query = QuerySchema.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'Ungültige Parameter', issues: query.error.issues });
    const segments = [tripId, name, ...(entryId === undefined ? [] : [entryId])];
    if (!segments.every(isSafeSegment) || !isImageName(name)) {
      return reply.code(404).send({ error: 'Bild nicht gefunden' });
    }
    const relPath = entryId === undefined ? name : `entries/${entryId}/media/${name}`;
    const result = await deps.images.derivative(tripId, relPath, {
      width: query.data.w,
      overlay: query.data.overlay,
      forceJpeg: query.data.print === '1' && !isJpegName(name),
    });
    if (!result) return reply.code(404).send({ error: 'Bild nicht gefunden' });

    // Originale können im Data-Repo unter gleichem Namen ersetzt werden: kurz cachen, dann per ETag prüfen.
    reply.header('etag', result.etag).header('cache-control', 'public, max-age=300');
    if (request.headers['if-none-match'] === result.etag) return reply.code(304).send();
    const type =
      result.kind === 'derivative' ? 'image/jpeg' : (CONTENT_TYPES[path.extname(name).toLowerCase()] ?? 'image/jpeg');
    return reply.type(type).send(createReadStream(result.file));
  };

  app.get<{ Params: Params }>('/api/media/:tripId/:entryId/:name', handler);
  // Bilder direkt im Trip-Verzeichnis (Titelbild/Cover).
  app.get<{ Params: Params }>('/api/media/:tripId/:name', handler);
}
