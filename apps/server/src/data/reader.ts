// Liest das TraceVoyage-Data-Repo (PLAN.md 3.3). Einziger Vertrag ist das Verzeichnisformat:
//
//   trips/<tripId>/description.md      Frontmatter: title, odometer_km, travelers, title_image, …
//   trips/<tripId>/route.geojson       optional
//   trips/<tripId>/meta.json           optional (Kennzahlen des Importers)
//   trips/<tripId>/cover.jpg|title.*   optional
//   trips/<tripId>/entries/<entryId>/text.md      Frontmatter: date, end_date, country, weather, …
//   trips/<tripId>/entries/<entryId>/media.json   { media: [{ name, description }] } – Reihenfolge
//   trips/<tripId>/entries/<entryId>/media/*      Bilder; Videos werden übersprungen
//
// Das Data-Repo wird ausschließlich gelesen. Fehler in einzelnen Dateien führen zu Warnungen,
// nicht zum Abbruch.

import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  IMAGE_EXTENSIONS,
  markdownToBlocks,
  RouteSchema,
  VIDEO_EXTENSIONS,
  type DataWarning,
  type Route,
  type TripDetail,
  type TripEntry,
  type TripStats,
} from '@tvb/core';
import { asBool, asDate, asNumber, asString, asStringList, splitFrontMatter } from './frontmatter.ts';

/** Bild, wie es im Data-Repo steht (Pixelmaße und Fokuspunkt ergänzt der Bilddienst). */
export type RawMedia = { name: string; description: string };
export type RawEntry = Omit<TripEntry, 'media'> & { media: RawMedia[] };
export type RawTrip = Omit<TripDetail, 'entries' | 'titleImage'> & {
  entries: RawEntry[];
  /** Dateiname relativ zum Trip-Verzeichnis. */
  titleImage?: string;
  /** Anzahl übersprungener Entwürfe (nur informativ). */
  skippedDrafts: number;
};

/** Ein Pfadsegment aus einer URL oder einem Verzeichnis: kein Traversal, keine versteckten Dateien. */
export function isSafeSegment(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 255 &&
    !value.startsWith('.') &&
    !/[/\\\0]/.test(value) &&
    value.normalize('NFC') === value.normalize('NFC').trim()
  );
}

function extOf(name: string): string {
  return path.extname(name).toLowerCase();
}

export function isImageName(name: string): boolean {
  return (IMAGE_EXTENSIONS as readonly string[]).includes(extOf(name));
}

export function isVideoName(name: string): boolean {
  return (VIDEO_EXTENSIONS as readonly string[]).includes(extOf(name));
}

async function readTextIfExists(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
}

async function listDir(dir: string): Promise<{ name: string; isDir: boolean; isFile: boolean }[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.map((e) => ({ name: e.name, isDir: e.isDirectory(), isFile: e.isFile() }));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT' || (err as NodeJS.ErrnoException).code === 'ENOTDIR') {
      return [];
    }
    throw err;
  }
}

async function fileExists(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

const H1_RE = /^#[ \t]+(.+?)[ \t#]*$/m;

async function readMediaList(entryDir: string, rel: string, warnings: DataWarning[]): Promise<RawMedia[]> {
  const files = (await listDir(path.join(entryDir, 'media'))).filter((f) => f.isFile && !f.name.startsWith('.'));
  const present = new Set(files.map((f) => f.name));

  let listed: RawMedia[] = [];
  const raw = await readTextIfExists(path.join(entryDir, 'media.json'));
  if (raw !== undefined) {
    try {
      const json = JSON.parse(raw) as unknown;
      const items: unknown[] = Array.isArray(json)
        ? json
        : typeof json === 'object' && json !== null
          ? (((json as Record<string, unknown>).media ?? (json as Record<string, unknown>).items ?? []) as unknown[])
          : [];
      if (!Array.isArray(items)) throw new Error('media ist keine Liste');
      for (const item of items) {
        if (typeof item !== 'object' || item === null) continue;
        const name = asString((item as Record<string, unknown>).name);
        if (!name) continue;
        listed.push({ name, description: asString((item as Record<string, unknown>).description) ?? '' });
      }
    } catch {
      warnings.push({ code: 'media-json-invalid', path: `${rel}/media.json` });
      listed = [];
    }
  }

  const out: RawMedia[] = [];
  const seen = new Set<string>();
  const accept = (item: RawMedia, fromList: boolean) => {
    if (seen.has(item.name)) return;
    seen.add(item.name);
    if (isVideoName(item.name)) return; // Videos werden ignoriert (PLAN.md 1)
    if (!isSafeSegment(item.name) || !isImageName(item.name)) {
      warnings.push({ code: 'media-unsupported', path: `${rel}/media/${item.name}` });
      return;
    }
    if (!present.has(item.name)) {
      warnings.push({ code: 'media-missing', path: `${rel}/media/${item.name}` });
      return;
    }
    if (!fromList && raw !== undefined) warnings.push({ code: 'media-unlisted', path: `${rel}/media/${item.name}` });
    out.push(item);
  };
  for (const item of listed) accept(item, true);
  // Dateien, die media.json nicht nennt, kommen alphabetisch hinten an.
  const rest = [...present].filter((n) => !seen.has(n)).sort((a, b) => a.localeCompare(b));
  for (const name of rest) accept({ name, description: '' }, false);
  return out;
}

type EntryResult = { draft: true } | { draft: false; entry: RawEntry } | null;

async function readEntry(tripDir: string, entryId: string, warnings: DataWarning[]): Promise<EntryResult> {
  const rel = `entries/${entryId}`;
  const entryDir = path.join(tripDir, 'entries', entryId);
  const text = await readTextIfExists(path.join(entryDir, 'text.md'));
  if (text === undefined) {
    warnings.push({ code: 'entry-text-missing', path: `${rel}/text.md` });
    return null;
  }
  const fm = splitFrontMatter(text);
  if (fm.invalid) warnings.push({ code: 'frontmatter-invalid', path: `${rel}/text.md` });
  const meta = fm.meta;
  const draft = asBool(meta.draft);
  if (draft) return { draft: true };

  const date = asDate(meta.date) ?? '';
  if (!date) warnings.push({ code: 'entry-date-missing', path: `${rel}/text.md` });
  let endDate = asDate(meta.end_date);
  if (endDate === date || (endDate !== undefined && endDate < date)) endDate = undefined;

  const title = asString(meta.title) ?? H1_RE.exec(fm.body)?.[1]?.trim() ?? asString(meta.point_name) ?? entryId;

  const lat = asNumber(meta.lat);
  const lon = asNumber(meta.lon);
  let location: { lat: number; lon: number } | undefined;
  if (lat !== undefined && lon !== undefined) {
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) location = { lat, lon };
    else warnings.push({ code: 'coords-invalid', path: `${rel}/text.md` });
  } else if (lat !== undefined || lon !== undefined) {
    warnings.push({ code: 'coords-invalid', path: `${rel}/text.md` });
  }

  const entry: RawEntry = {
    id: entryId,
    title,
    date,
    textMd: fm.body,
    blocks: markdownToBlocks(fm.body, { title }),
    media: await readMediaList(entryDir, rel, warnings),
  };
  if (endDate) entry.endDate = endDate;
  const country = asString(meta.country);
  if (country) entry.country = country;
  const weather = asString(meta.weather);
  if (weather) entry.weather = weather;
  const temperatureC = asNumber(meta.temperature_c);
  if (temperatureC !== undefined) entry.temperatureC = temperatureC;
  if (location) entry.location = location;
  return { draft: false, entry };
}

function numberRecord(value: unknown): Record<string, number> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(value)) {
    const n = asNumber(v);
    if (n !== undefined) out[k] = n;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

async function detectTitleImage(
  tripDir: string,
  configured: string | undefined,
  warnings: DataWarning[],
): Promise<string | undefined> {
  if (configured) {
    if (isSafeSegment(configured) && isImageName(configured) && (await fileExists(path.join(tripDir, configured)))) {
      return configured;
    }
    warnings.push({ code: 'title-image-missing', path: configured });
  }
  const files = (await listDir(tripDir)).filter((f) => f.isFile && isImageName(f.name));
  const byStem = (stem: string) =>
    files
      .filter((f) => path.parse(f.name).name.toLowerCase() === stem)
      .map((f) => f.name)
      .sort()[0];
  return byStem('title') ?? byStem('cover');
}

/** Hash über alle Quelldaten, die das Buch beeinflussen; Bildinhalte zählen bewusst nicht. */
function computeDataHash(trip: Omit<RawTrip, 'dataHash' | 'warnings' | 'skippedDrafts'>): string {
  const relevant = {
    title: trip.title,
    descriptionMd: trip.descriptionMd,
    odometerKm: trip.odometerKm,
    travelers: trip.travelers,
    titleImage: trip.titleImage,
    stats: trip.stats,
    route: trip.route,
    entries: trip.entries.map((e) => ({ ...e, blocks: undefined })),
  };
  return createHash('sha256').update(JSON.stringify(relevant)).digest('hex').slice(0, 16);
}

export class DataRepoReader {
  constructor(readonly dataDir: string) {}

  get tripsDir(): string {
    return path.join(this.dataDir, 'trips');
  }

  tripDir(tripId: string): string {
    return path.join(this.tripsDir, tripId);
  }

  async listTripIds(): Promise<string[]> {
    const dirs = await listDir(this.tripsDir);
    return dirs
      .filter((d) => d.isDir && isSafeSegment(d.name))
      .map((d) => d.name)
      .sort();
  }

  /** Liest einen Trip vollständig (ohne Bildanalyse). `null`, wenn es ihn nicht gibt. */
  async readTrip(tripId: string): Promise<RawTrip | null> {
    if (!isSafeSegment(tripId)) return null;
    const tripDir = this.tripDir(tripId);
    try {
      if (!(await stat(tripDir)).isDirectory()) return null;
    } catch {
      return null;
    }
    const warnings: DataWarning[] = [];

    const description = await readTextIfExists(path.join(tripDir, 'description.md'));
    if (description === undefined) warnings.push({ code: 'trip-description-missing', path: 'description.md' });
    const fm = splitFrontMatter(description ?? '');
    if (fm.invalid) warnings.push({ code: 'frontmatter-invalid', path: 'description.md' });
    const meta = fm.meta;
    const title = asString(meta.title) ?? tripId;

    let route: Route | null = null;
    const routeRaw = await readTextIfExists(path.join(tripDir, 'route.geojson'));
    if (routeRaw !== undefined) {
      try {
        route = RouteSchema.parse(JSON.parse(routeRaw));
      } catch {
        warnings.push({ code: 'route-invalid', path: 'route.geojson' });
      }
    }

    let metaJson: Record<string, unknown> = {};
    const metaRaw = await readTextIfExists(path.join(tripDir, 'meta.json'));
    if (metaRaw !== undefined) {
      try {
        const parsed = JSON.parse(metaRaw) as unknown;
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('kein Objekt');
        metaJson = parsed as Record<string, unknown>;
      } catch {
        warnings.push({ code: 'meta-json-invalid', path: 'meta.json' });
      }
    }

    const entryDirs = (await listDir(path.join(tripDir, 'entries')))
      .filter((d) => d.isDir && isSafeSegment(d.name))
      .map((d) => d.name)
      .sort();
    const entries: RawEntry[] = [];
    let skippedDrafts = 0;
    for (const entryId of entryDirs) {
      const result = await readEntry(tripDir, entryId, warnings);
      if (!result) continue;
      if (result.draft) {
        skippedDrafts++;
        continue;
      }
      entries.push(result.entry);
    }
    entries.sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date < b.date ? -1 : 1));

    const dated = entries.filter((e) => e.date);
    const startDate = asDate(metaJson.start_date) ?? dated[0]?.date;
    const endDate =
      asDate(metaJson.end_date) ??
      dated.reduce<string | undefined>((max, e) => {
        const d = e.endDate ?? e.date;
        return max === undefined || d > max ? d : max;
      }, undefined);
    const countries = [...new Set(entries.map((e) => e.country).filter((c): c is string => !!c))];

    const stats: TripStats = {};
    const distanceKm = asNumber(metaJson.distance_km);
    if (distanceKm !== undefined) stats.distanceKm = distanceKm;
    const byDay = numberRecord(metaJson.distance_by_day_km);
    if (byDay) stats.distanceByDayKm = byDay;
    const byTransport = numberRecord(metaJson.distance_by_transport_km);
    if (byTransport) stats.distanceByTransportKm = byTransport;

    const base: Omit<RawTrip, 'dataHash' | 'warnings' | 'skippedDrafts'> = {
      id: tripId,
      title,
      descriptionMd: fm.body,
      descriptionBlocks: markdownToBlocks(fm.body, { title }),
      travelers: asStringList(meta.travelers),
      countries,
      draft: asBool(meta.draft),
      stats,
      route,
      entries,
    };
    const odometerKm = asNumber(meta.odometer_km);
    if (odometerKm !== undefined) base.odometerKm = odometerKm;
    const titleImage = await detectTitleImage(tripDir, asString(meta.title_image), warnings);
    if (titleImage) base.titleImage = titleImage;
    if (startDate) base.startDate = startDate;
    if (endDate) base.endDate = endDate;

    return { ...base, dataHash: computeDataHash(base), warnings, skippedDrafts };
  }
}
