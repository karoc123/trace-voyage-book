// API-Typen für gelesene Trips (`GET /api/trips`, `GET /api/trips/:tripId`).
// Quelle ist das Data-Repo (PLAN.md 3.3); der Server liest es, der Client bekommt diese Struktur.

import { z } from 'zod';
import { TextBlockSchema } from './text.ts';

/** Bildformate, die der Reader übernimmt. Alles andere (insbesondere Videos) wird übersprungen. */
export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.avif'] as const;
/** Videos werden stillschweigend ignoriert (PLAN.md 1: „Videos werden ignoriert“). */
export const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.m4v', '.webm', '.avi', '.mkv', '.3gp'] as const;

export const FocalPointSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export type FocalPoint = z.infer<typeof FocalPointSchema>;

/** Ein Bild mit Pixelmaßen (nach EXIF-Ausrichtung) und automatischem Fokuspunkt (0..1). */
export const MediaItemSchema = z.object({
  name: z.string(),
  description: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  focal: FocalPointSchema,
  /** Mittlere Helligkeit 0–1 (vom Server gemessen, für den Titelbild-Vorschlag). */
  luma: z.number().min(0).max(1).optional(),
  /** Kontrast (Standardabweichung der Helligkeit, 0–0,5). */
  contrast: z.number().min(0).max(1).optional(),
});
export type MediaItem = z.infer<typeof MediaItemSchema>;

export const DataWarningCodeSchema = z.enum([
  'trip-description-missing',
  'frontmatter-invalid',
  'entry-text-missing',
  'entry-date-missing',
  'coords-invalid',
  'media-json-invalid',
  'media-missing',
  'media-unlisted',
  'media-unsupported',
  'image-unreadable',
  'route-invalid',
  'meta-json-invalid',
  'title-image-missing',
]);
export type DataWarningCode = z.infer<typeof DataWarningCodeSchema>;

/** Nicht-fatale Auffälligkeit beim Lesen; `path` ist relativ zum Trip-Verzeichnis. */
export const DataWarningSchema = z.object({ code: DataWarningCodeSchema, path: z.string() });
export type DataWarning = z.infer<typeof DataWarningSchema>;

export const TripEntrySchema = z.object({
  id: z.string(),
  title: z.string(),
  /** ISO-Datum `YYYY-MM-DD`; leer, wenn im Frontmatter keins steht. */
  date: z.string(),
  /** Letzter Tag eines mehrtägigen Eintrags. */
  endDate: z.string().optional(),
  country: z.string().optional(),
  weather: z.string().optional(),
  temperatureC: z.number().optional(),
  location: z.object({ lat: z.number(), lon: z.number() }).optional(),
  /** Markdown-Text ohne Frontmatter, unverändert (Grundlage für Text-Overrides). */
  textMd: z.string(),
  /** Aufbereiteter Text (PLAN.md 3.3). */
  blocks: z.array(TextBlockSchema),
  /** Bilder in der Reihenfolge von `media.json`, ohne Videos. */
  media: z.array(MediaItemSchema),
});
export type TripEntry = z.infer<typeof TripEntrySchema>;

const GeoJsonFeatureSchema = z.looseObject({
  type: z.literal('Feature'),
  geometry: z.looseObject({ type: z.string() }).nullable(),
  properties: z.record(z.string(), z.unknown()).nullable().optional(),
});
export const RouteSchema = z.looseObject({
  type: z.literal('FeatureCollection'),
  features: z.array(GeoJsonFeatureSchema),
});
export type Route = z.infer<typeof RouteSchema>;

/** Kennzahlen aus der optionalen `meta.json` des Trips (vom TraceVoyage-Importer geschrieben). */
export const TripStatsSchema = z.object({
  distanceKm: z.number().optional(),
  distanceByDayKm: z.record(z.string(), z.number()).optional(),
  distanceByTransportKm: z.record(z.string(), z.number()).optional(),
});
export type TripStats = z.infer<typeof TripStatsSchema>;

export const TripSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  entryCount: z.number().int(),
  imageCount: z.number().int(),
  countries: z.array(z.string()),
  /** Dateiname des Titelbilds im Trip-Verzeichnis (`title_image`, `title.*` oder `cover.*`). */
  titleImage: z.string().optional(),
  draft: z.boolean(),
});
export type TripSummary = z.infer<typeof TripSummarySchema>;

export const TripDetailSchema = z.object({
  id: z.string(),
  title: z.string(),
  descriptionMd: z.string(),
  descriptionBlocks: z.array(TextBlockSchema),
  odometerKm: z.number().optional(),
  travelers: z.array(z.string()),
  titleImage: MediaItemSchema.optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  countries: z.array(z.string()),
  draft: z.boolean(),
  stats: TripStatsSchema,
  route: RouteSchema.nullable(),
  entries: z.array(TripEntrySchema),
  /** Hash über die Quelldaten (Texte, Reihenfolge und Namen der Bilder, Route); Bildinhalte zählen nicht. */
  dataHash: z.string(),
  warnings: z.array(DataWarningSchema),
});
export type TripDetail = z.infer<typeof TripDetailSchema>;
