import type { FastifyInstance } from 'fastify';
import type { FlagService } from '../media/flags.ts';

/** `GET /api/flags/:code` – deckende Landesflagge (SVG oder PNG) aus flag-icons. */
export function registerFlagRoutes(app: FastifyInstance, deps: { flags: FlagService }) {
  app.get<{ Params: { code: string } }>('/api/flags/:code', async (request, reply) => {
    const flag = await deps.flags.get(request.params.code);
    if (!flag) return reply.code(404).send({ error: 'Flagge nicht gefunden' });
    return reply.type(flag.type).header('cache-control', 'public, max-age=604800').send(flag.body);
  });
}
