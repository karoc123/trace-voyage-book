import type { FastifyInstance } from 'fastify';
import type { MediaItem, TripDetail, TripEntry, TripSummary } from '@tvb/core';
import type { DataRepoReader, RawTrip } from '../data/reader.ts';
import type { ImageService } from '../media/images.ts';

export function summarizeTrip(trip: RawTrip): TripSummary {
  const summary: TripSummary = {
    id: trip.id,
    title: trip.title,
    entryCount: trip.entries.length,
    imageCount: trip.entries.reduce((n, e) => n + e.media.length, 0),
    countries: trip.countries,
    draft: trip.draft,
  };
  if (trip.startDate) summary.startDate = trip.startDate;
  if (trip.endDate) summary.endDate = trip.endDate;
  if (trip.titleImage) summary.titleImage = trip.titleImage;
  return summary;
}

/** Ergänzt Pixelmaße und Fokuspunkte; nicht lesbare Bilder fallen mit Warnung heraus. */
export async function enrichTrip(trip: RawTrip, images: ImageService): Promise<TripDetail> {
  const paths: string[] = [];
  for (const entry of trip.entries) {
    for (const m of entry.media) paths.push(`entries/${entry.id}/media/${m.name}`);
  }
  if (trip.titleImage) paths.push(trip.titleImage);
  const infos = await images.infoMany(trip.id, paths);
  const warnings = [...trip.warnings];

  const entries: TripEntry[] = trip.entries.map((entry) => {
    const media: MediaItem[] = [];
    for (const m of entry.media) {
      const rel = `entries/${entry.id}/media/${m.name}`;
      const info = infos.get(rel);
      if (info) media.push({ ...m, ...info });
      else warnings.push({ code: 'image-unreadable', path: rel });
    }
    return { ...entry, media };
  });

  const { skippedDrafts: _skipped, titleImage, entries: _raw, ...rest } = trip;
  const detail: TripDetail = { ...rest, entries, warnings };
  if (titleImage) {
    const info = infos.get(titleImage);
    if (info) detail.titleImage = { name: titleImage, description: '', ...info };
    else warnings.push({ code: 'image-unreadable', path: titleImage });
  }
  return detail;
}

export function registerTripRoutes(app: FastifyInstance, deps: { reader: DataRepoReader; images: ImageService }) {
  app.get('/api/trips', async (): Promise<TripSummary[]> => {
    const out: TripSummary[] = [];
    for (const id of await deps.reader.listTripIds()) {
      try {
        const trip = await deps.reader.readTrip(id);
        if (trip) out.push(summarizeTrip(trip));
      } catch (err) {
        app.log.warn({ err, tripId: id }, 'Trip nicht lesbar');
      }
    }
    // Neueste Reise zuerst, Trips ohne Datum ans Ende.
    return out.sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? '') || a.title.localeCompare(b.title));
  });

  app.get<{ Params: { tripId: string } }>('/api/trips/:tripId', async (request, reply) => {
    const trip = await deps.reader.readTrip(request.params.tripId);
    if (!trip) return reply.code(404).send({ error: 'Trip nicht gefunden' });
    return enrichTrip(trip, deps.images);
  });
}
