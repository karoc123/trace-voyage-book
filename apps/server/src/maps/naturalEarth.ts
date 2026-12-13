// Natural-Earth-Daten für die Karten des Auto-Layouts (PLAN.md 7.2, Stil „Papier“).
//
// Natural Earth ist gemeinfrei (public domain, https://www.naturalearthdata.com/about/terms-of-use/),
// also ohne Lizenzauflagen druckbar. Die GeoJSON-Fassung kommt aus dem offiziellen Repository
// nvkelso/natural-earth-vector und wird einmalig nach CACHE_DIR/natural-earth/ geladen. Keine
// npm-Abhängigkeit.

import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const NATURAL_EARTH_BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';

export const NATURAL_EARTH_LAYERS = {
  countries: 'ne_10m_admin_0_countries',
  lakes: 'ne_10m_lakes',
  rivers: 'ne_10m_rivers_lake_centerlines',
  places: 'ne_10m_populated_places',
  marine: 'ne_10m_geography_marine_polys',
} as const;

export type LayerName = keyof typeof NATURAL_EARTH_LAYERS;

export type GeoGeometry =
  | { type: 'Polygon'; coordinates: number[][][] }
  | { type: 'MultiPolygon'; coordinates: number[][][][] }
  | { type: 'LineString'; coordinates: number[][] }
  | { type: 'MultiLineString'; coordinates: number[][][] }
  | { type: 'Point'; coordinates: number[] }
  | { type: string; coordinates?: unknown };

export type GeoFeature = { properties: Record<string, unknown> | null; geometry: GeoGeometry | null };
export type GeoLayers = Record<LayerName, GeoFeature[]>;

async function exists(file: string): Promise<boolean> {
  try {
    return (await stat(file)).size > 0;
  } catch {
    return false;
  }
}

/** Lädt fehlende Ebenen herunter (außer `offline`) und liest alle ein. */
export async function loadNaturalEarth(
  cacheDir: string,
  opts: { fetch?: typeof fetch; log?: (msg: string) => void; offline?: boolean } = {},
): Promise<GeoLayers> {
  const dir = path.join(cacheDir, 'natural-earth');
  await mkdir(dir, { recursive: true });
  const doFetch = opts.fetch ?? fetch;
  const result = {} as GeoLayers;
  for (const [key, name] of Object.entries(NATURAL_EARTH_LAYERS) as [LayerName, string][]) {
    const file = path.join(dir, `${name}.geojson`);
    if (!(await exists(file))) {
      if (opts.offline) throw new Error(`Natural Earth ${name} fehlt im Cache (Download abgeschaltet)`);
      opts.log?.(`Lade Natural Earth ${name} …`);
      const res = await doFetch(`${NATURAL_EARTH_BASE}/${name}.geojson`);
      if (!res.ok) throw new Error(`Natural Earth ${name}: HTTP ${res.status}`);
      const tmp = `${file}.${process.pid}.tmp`;
      try {
        await writeFile(tmp, Buffer.from(await res.arrayBuffer()));
        await rename(tmp, file);
      } catch (err) {
        await rm(tmp, { force: true });
        throw err;
      }
    }
    const json = JSON.parse(await readFile(file, 'utf8')) as { features?: GeoFeature[] };
    result[key] = json.features ?? [];
  }
  return result;
}
