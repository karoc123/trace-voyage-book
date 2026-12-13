// Erzeugt ein synthetisches TraceVoyage-Data-Repo im Format aus PLAN.md, Abschnitt 3.3.
// Deterministisch: gleicher Seed → gleiche Texte, Koordinaten und Bildinhalte.

import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  ENTRIES,
  ORIENTATION_PATTERN,
  RESOLUTIONS,
  SENTENCES,
  TRANSPORTS,
  TRIP,
  type FixtureEntry,
  type Orientation,
} from './trip.ts';

/** Markierung im Zielverzeichnis: Nur so markierte Verzeichnisse darf der Generator überschreiben. */
export const MARKER_FILE = '.tvb-fixture';

export type GenerateOptions = {
  outDir: string;
  seed?: number;
  /**
   * Lasttest (Phase 7): statt der zwölf Beispiel-Einträge `entries` Einträge mit je `imagesPerEntry`
   * Bildern, reihum aus den Beispiel-Einträgen abgeleitet (Tag für Tag ab Reisebeginn, ohne Entwürfe).
   */
  scale?: { entries: number; imagesPerEntry: number };
};

const DAY_MS = 24 * 3600 * 1000;

/** Einträge für den Lasttest: die Beispiel-Einträge reihum, fortlaufend datiert. */
export function scaledEntries(count: number, imagesPerEntry: number): FixtureEntry[] {
  const start = Date.parse(`${ENTRIES[0]!.date}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => {
    // Enddatum, Video und Sonderformate der Vorlage fallen weg.
    const { endDate: _e, videoAt: _v, formats: _f, ...base } = ENTRIES[i % ENTRIES.length]!;
    const round = Math.floor(i / ENTRIES.length);
    return {
      ...base,
      slug: round === 0 ? base.slug : `${base.slug}-${round + 1}`,
      title: round === 0 ? base.title : `${base.title} (${round + 1})`,
      date: new Date(start + i * DAY_MS).toISOString().slice(0, 10),
      draft: false,
      images: imagesPerEntry,
    };
  });
}

export type GenerateResult = {
  tripId: string;
  tripDir: string;
  entries: { id: string; images: number; draft: boolean }[];
  imageCount: number;
};

/** Kleiner deterministischer Zufallsgenerator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tomlValue(value: string | number | boolean): string {
  if (typeof value === 'string') {
    // Eine JSON-Zeichenkette ist ein gültiger TOML-Basic-String.
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : JSON.stringify(value);
  }
  return String(value);
}

/** TOML-Frontmatter mit `+++`-Begrenzern, wie TraceVoyage es schreibt. */
export function frontMatter(fields: Record<string, string | number | boolean | undefined>): string {
  const lines = ['+++'];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === '') continue;
    lines.push(`${key} = ${tomlValue(value)}`);
  }
  lines.push('+++');
  return lines.join('\n');
}

export function entryId(entry: FixtureEntry): string {
  return `${entry.date}-${entry.slug}`;
}

function paragraphs(random: () => number, count: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const n = 3 + Math.floor(random() * 4);
    const sentences: string[] = [];
    for (let s = 0; s < n; s++) {
      sentences.push(SENTENCES[Math.floor(random() * SENTENCES.length)] ?? '');
    }
    out.push(sentences.join(' '));
  }
  return out;
}

// --- Testbilder ------------------------------------------------------------------------------

const SEGMENTS: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abged',
  '3': 'abgcd',
  '4': 'fgbc',
  '5': 'afgcd',
  '6': 'afgedc',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  '-': 'g',
};

/** Siebensegment-Ziffern als SVG-Rechtecke – unabhängig von installierten Schriften. */
function sevenSegment(label: string, x0: number, y0: number, h: number, fill: string): string {
  const w = h * 0.55;
  const t = h * 0.12;
  const h2 = h / 2;
  const seg: Record<string, [number, number, number, number]> = {
    a: [t, 0, w - 2 * t, t],
    b: [w - t, t, t, h2 - 1.5 * t],
    c: [w - t, h2 + 0.5 * t, t, h2 - 1.5 * t],
    d: [t, h - t, w - 2 * t, t],
    e: [0, h2 + 0.5 * t, t, h2 - 1.5 * t],
    f: [0, t, t, h2 - 1.5 * t],
    g: [t, h2 - 0.5 * t, w - 2 * t, t],
  };
  const rects: string[] = [];
  [...label].forEach((ch, i) => {
    const x = x0 + i * w * 1.35;
    for (const s of SEGMENTS[ch] ?? '') {
      const r = seg[s];
      if (!r) continue;
      rects.push(
        `<rect x="${(x + r[0]).toFixed(1)}" y="${(y0 + r[1]).toFixed(1)}" width="${r[2].toFixed(1)}" height="${r[3].toFixed(1)}" fill="${fill}"/>`,
      );
    }
  });
  return rects.join('');
}

function hsl(h: number, s: number, l: number): string {
  return `hsl(${Math.round(h)},${Math.round(s)}%,${Math.round(l)}%)`;
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
}

/**
 * Farbfläche mit Nummer „EE-BB“ (Eintrag-Bild) und einem kontrastierenden Kreis als „Motiv“
 * an zufälliger Stelle (nützlich für spätere Fokuspunkt-Tests). Keine Transparenz.
 */
export async function renderTestImage(opts: {
  width: number;
  height: number;
  label: string;
  hue: number;
  random: () => number;
  format: 'jpg' | 'png' | 'webp';
}): Promise<Buffer> {
  const { width, height, label, hue, random } = opts;
  const short = Math.min(width, height);
  const digitH = short * 0.2;
  const labelW = label.length * digitH * 0.55 * 1.35;
  const cx = width * (0.2 + random() * 0.6);
  const cy = height * (0.2 + random() * 0.6);
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<rect x="${short * 0.04}" y="${short * 0.04}" width="${width - short * 0.08}" height="${height - short * 0.08}" fill="none" stroke="${hsl(hue, 40, 80)}" stroke-width="${short * 0.01}"/>`,
    `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(short * 0.12).toFixed(1)}" fill="${hsl(hue + 180, 70, 55)}"/>`,
    sevenSegment(label, (width - labelW) / 2, (height - digitH) / 2, digitH, '#ffffff'),
    '</svg>',
  ].join('');

  const image = sharp({
    create: { width, height, channels: 3, background: hslToRgb(hue, 45, 38) },
  })
    .composite([{ input: Buffer.from(svg) }])
    .removeAlpha();

  switch (opts.format) {
    case 'png':
      return image.png().toBuffer();
    case 'webp':
      return image.webp({ quality: 80 }).toBuffer();
    case 'jpg':
      return image.jpeg({ quality: 82 }).toBuffer();
  }
}

// --- Route ----------------------------------------------------------------------------------

function routeGeoJson(random: () => number, entries: readonly FixtureEntry[]): object {
  const points = entries.filter((e) => !e.draft && e.coords).map((e) => e.coords!);
  const features = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const coords: [number, number][] = [];
    const steps = 8;
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const jitter = s === 0 || s === steps ? 0 : (random() - 0.5) * 0.04;
      coords.push([
        Number((a.lon + (b.lon - a.lon) * f + jitter).toFixed(5)),
        Number((a.lat + (b.lat - a.lat) * f + jitter).toFixed(5)),
      ]);
    }
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coords },
      properties: { transport: TRANSPORTS[i % TRANSPORTS.length] },
    });
  }
  return { type: 'FeatureCollection', features };
}

// --- Hauptfunktion --------------------------------------------------------------------------

async function prepareOutDir(outDir: string): Promise<void> {
  let entries: string[] = [];
  try {
    entries = await readdir(outDir);
  } catch {
    // existiert nicht
  }
  if (entries.length > 0 && !entries.includes(MARKER_FILE)) {
    throw new Error(
      `${outDir} ist nicht leer und kein Fixture-Verzeichnis (${MARKER_FILE} fehlt). ` +
        'Aus Sicherheitsgründen wird nichts überschrieben.',
    );
  }
  await mkdir(outDir, { recursive: true });
  await writeFile(
    path.join(outDir, MARKER_FILE),
    'Synthetisches Data-Repo, erzeugt von @tvb/fixtures. Kann jederzeit neu erzeugt werden.\n',
  );
}

export async function generateFixture(opts: GenerateOptions): Promise<GenerateResult> {
  const outDir = path.resolve(opts.outDir);
  const random = rng(opts.seed ?? 20250602);
  await prepareOutDir(outDir);

  const entries = opts.scale ? scaledEntries(opts.scale.entries, opts.scale.imagesPerEntry) : ENTRIES;
  const tripDir = path.join(outDir, 'trips', TRIP.id);
  await rm(tripDir, { recursive: true, force: true });
  await mkdir(path.join(tripDir, 'entries'), { recursive: true });

  await writeFile(
    path.join(tripDir, 'description.md'),
    [
      frontMatter({
        title: TRIP.title,
        odometer_km: TRIP.odometerKm,
        travelers: TRIP.travelers.join(', '),
        source: 'Fixture-Generator',
      }),
      '',
      `# ${TRIP.title}`,
      '',
      TRIP.description,
      '',
    ].join('\n'),
  );
  await writeFile(path.join(tripDir, 'route.geojson'), JSON.stringify(routeGeoJson(random, entries)));
  await writeFile(
    path.join(tripDir, 'cover.jpg'),
    await renderTestImage({ ...RESOLUTIONS.l, label: '00-00', hue: 200, random, format: 'jpg' }),
  );

  const result: GenerateResult = { tripId: TRIP.id, tripDir, entries: [], imageCount: 0 };
  let orientationIndex = 0;

  for (const [index, entry] of entries.entries()) {
    const id = entryId(entry);
    const entryDir = path.join(tripDir, 'entries', id);
    await mkdir(entryDir, { recursive: true });
    const nr = String(index + 1).padStart(2, '0');
    const hue = (index * 37) % 360;

    const body = [`# ${entry.title}`, '', ...paragraphs(random, entry.paragraphs).flatMap((p) => [p, ''])];
    if (entry.extraMd) body.push(entry.extraMd, '');
    await writeFile(
      path.join(entryDir, 'text.md'),
      [
        frontMatter({
          date: entry.date,
          end_date: entry.endDate,
          country: entry.country,
          weather: entry.weather,
          temperature_c: entry.temperatureC,
          lat: entry.coords?.lat,
          lon: entry.coords?.lon,
          title: entry.title,
          draft: entry.draft,
        }),
        '',
        ...body,
      ].join('\n'),
    );

    if (entry.images === 0) {
      result.entries.push({ id, images: 0, draft: entry.draft ?? false });
      continue;
    }

    const mediaDir = path.join(entryDir, 'media');
    await mkdir(mediaDir, { recursive: true });
    const media: { name: string; description: string }[] = [];
    for (let i = 0; i < entry.images; i++) {
      if (entry.videoAt === i) {
        const name = `clip-${nr}.mp4`;
        // Kein echtes Video: Der Reader muss Videos allein anhand der Endung überspringen.
        await writeFile(path.join(mediaDir, name), 'synthetischer Platzhalter, kein Video\n');
        media.push({ name, description: 'Kurzes Video (wird ignoriert)' });
      }
      const orientation: Orientation = ORIENTATION_PATTERN[orientationIndex++ % ORIENTATION_PATTERN.length]!;
      const format = entry.formats?.[i] ?? 'jpg';
      const name = `img-${String(i + 1).padStart(2, '0')}.${format}`;
      const label = `${nr}-${String(i + 1).padStart(2, '0')}`;
      await writeFile(
        path.join(mediaDir, name),
        await renderTestImage({ ...RESOLUTIONS[orientation], label, hue, random, format }),
      );
      media.push({ name, description: i % 3 === 0 ? `Bild ${label} – ${entry.title}` : '' });
      result.imageCount++;
    }
    await writeFile(path.join(entryDir, 'media.json'), JSON.stringify({ media }, null, 2) + '\n');
    result.entries.push({ id, images: entry.images, draft: entry.draft ?? false });
  }

  // Profilbild für die erste reisende Person (Reisende-Seite, PLAN.md 5): einfarbiges Testbild unter
  // travelers/<name-als-kürzel>.jpg. Eigener Zufall, damit die übrigen Bilder unverändert bleiben.
  const avatarDir = path.join(tripDir, 'travelers');
  await mkdir(avatarDir, { recursive: true });
  const first = TRIP.travelers[0]!;
  await writeFile(
    path.join(avatarDir, `${first.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.jpg`),
    await renderTestImage({ width: 600, height: 600, label: '0', hue: 30, random: rng(7), format: 'jpg' }),
  );

  return result;
}

/** Hilfsfunktion für Tests: existiert ein Pfad? */
export async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}
