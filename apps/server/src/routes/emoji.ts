import type { FastifyInstance } from 'fastify';
import type { EmojiService } from '../media/emoji.ts';

/** `GET /api/emoji/:hex.png?bg=ffffff` – deckendes Emoji-Bild für Seiten und Druck. */
export function registerEmojiRoutes(app: FastifyInstance, deps: { emoji: EmojiService }) {
  app.get<{ Params: { file: string }; Querystring: { bg?: string } }>('/api/emoji/:file', async (request, reply) => {
    const m = /^([0-9a-f]{1,6}(?:-[0-9a-f]{1,6}){0,15})\.png$/.exec(request.params.file);
    const bg = (request.query.bg ?? 'ffffff').toLowerCase();
    const png = m?.[1] ? await deps.emoji.png(m[1], bg) : null;
    if (!png) return reply.code(404).send({ error: 'Emoji nicht gefunden' });
    return reply.type('image/png').header('cache-control', 'public, max-age=86400').send(png);
  });
}
