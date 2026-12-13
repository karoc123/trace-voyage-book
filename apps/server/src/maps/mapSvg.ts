// Karten des Auto-Layouts als SVG (PLAN.md 7.2, Stil „Papier“): Übersichtskarte über eine ganze
// Seite (mit Beschnitt) und kleine Locator-Karten für die Tagesköpfe. Vektor statt Rasterbild: im
// PDF gestochen scharf, keine dpi-Frage. Alle Farben deckend (keine Transparenz, PLAN.md 3.2);
// Schriften werden als Daten-URL eingebettet, weil ein SVG in `<img>` keine fremden Dateien lädt.

import {
  chapterCandidates,
  displayEntryTitle,
  entryDays,
  type EntryDay,
  entryDistanceKm,
  findCountry,
  formatNumber,
  routeSegments,
  TRANSPORT_LABELS,
  tripCountriesDe,
  tripDayCount,
  type Chapter,
  type ChapterMode,
  type TransportMode,
  type TripDetail,
} from '@tvb/core';
import { THEME_TOKENS } from '@tvb/render/tokens';
import type { GeoFeature, GeoLayers } from './naturalEarth.ts';
import type { GeoBox, ReliefTones } from './relief.ts';

type Pt = [number, number];
type Box = { x: number; y: number; w: number; h: number };

const C = THEME_TOKENS.color as Record<string, string>;
const PT = 0.3528; // mm je Punkt

// ---------------------------------------------------------------------------------------------
// Geometrie

/** Routenlinien des Trips (Länge/Breite); ohne Route die Orte der Einträge in Reihenfolge. */
export function tripLines(trip: TripDetail): Pt[][] {
  const lines: Pt[][] = [];
  for (const f of trip.route?.features ?? []) {
    const g = f.geometry as { type: string; coordinates?: unknown } | null;
    if (g?.type === 'LineString') lines.push(g.coordinates as Pt[]);
    else if (g?.type === 'MultiLineString') lines.push(...(g.coordinates as Pt[][]));
  }
  if (lines.length === 0) {
    const pts = trip.entries.flatMap((e) => (e.location ? [[e.location.lon, e.location.lat] as Pt] : []));
    if (pts.length > 1) lines.push(pts);
  }
  return lines.filter((l) => l.length > 1);
}

/** Lineare Projektion (abstandstreue Zylinderprojektion um die mittlere Breite), Ausgabe in mm. */
export class Projection {
  readonly k: number;
  constructor(
    readonly lat0: number,
    readonly scale: number,
    readonly ox: number,
    readonly oy: number,
  ) {
    this.k = Math.cos((lat0 * Math.PI) / 180);
  }
  /** Aus einer geografischen Ausdehnung (Grad) in einen Rahmen eingepasst. */
  static fit(lonLat: Pt[], box: Box, fill = 1): Projection {
    const lat0 = (Math.min(...lonLat.map((p) => p[1])) + Math.max(...lonLat.map((p) => p[1]))) / 2;
    const k = Math.cos((lat0 * Math.PI) / 180);
    const xs = lonLat.map((p) => p[0] * k);
    const ys = lonLat.map((p) => -p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const scale = Math.min((box.w * fill) / Math.max(1e-6, x1 - x0), (box.h * fill) / Math.max(1e-6, y1 - y0));
    const ox = box.x + (box.w - (x1 - x0) * scale) / 2 - x0 * scale;
    const oy = box.y + (box.h - (y1 - y0) * scale) / 2 - y0 * scale;
    return new Projection(lat0, scale, ox, oy);
  }
  p(lonLat: Pt | number[]): Pt {
    return [this.ox + lonLat[0]! * this.k * this.scale, this.oy - lonLat[1]! * this.scale];
  }
  inverse(p: Pt): Pt {
    return [(p[0] - this.ox) / (this.k * this.scale), -(p[1] - this.oy) / this.scale];
  }
  /** Kilometer je Millimeter. */
  get kmPerMm(): number {
    return 111.32 / this.scale;
  }
}

/** Vereinfacht eine projizierte Linie: Punkte näher als `tol` mm am Vorgänger fallen weg. */
function simplify(points: Pt[], tol: number): Pt[] {
  if (points.length < 3) return points;
  const out: Pt[] = [points[0]!];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const q = out[out.length - 1]!;
    if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) >= tol) out.push(p);
  }
  out.push(points[points.length - 1]!);
  return out;
}

const f2 = (n: number) => (Math.round(n * 100) / 100).toString();

function pathD(lines: Pt[][], closed: boolean): string {
  return lines
    .filter((l) => l.length > 1)
    .map((l) => l.map((p, i) => `${i ? 'L' : 'M'}${f2(p[0])} ${f2(p[1])}`).join('') + (closed ? 'Z' : ''))
    .join('');
}

function ringBox(ring: number[][]): [number, number, number, number] {
  let [a, b, c, d] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of ring) {
    a = Math.min(a, p[0]!);
    b = Math.min(b, p[1]!);
    c = Math.max(c, p[0]!);
    d = Math.max(d, p[1]!);
  }
  return [a, b, c, d];
}

type GeoView = { lon0: number; lat0: number; lon1: number; lat1: number };

function viewOf(proj: Projection, box: Box, margin = 4): GeoView {
  const a = proj.inverse([box.x - margin, box.y + box.h + margin]);
  const b = proj.inverse([box.x + box.w + margin, box.y - margin]);
  return { lon0: a[0], lat0: a[1], lon1: b[0], lat1: b[1] };
}

const intersects = (bb: [number, number, number, number], v: GeoView) =>
  bb[2] >= v.lon0 && bb[0] <= v.lon1 && bb[3] >= v.lat0 && bb[1] <= v.lat1;

function polygons(f: GeoFeature): number[][][][] {
  const g = f.geometry;
  if (g?.type === 'Polygon') return [g.coordinates as number[][][]];
  if (g?.type === 'MultiPolygon') return g.coordinates as number[][][][];
  return [];
}

function lines(f: GeoFeature): number[][][] {
  const g = f.geometry;
  if (g?.type === 'LineString') return [g.coordinates as number[][]];
  if (g?.type === 'MultiLineString') return g.coordinates as number[][][];
  return [];
}

/** Flächen eines Features im Ausschnitt als Pfad (Ringe außerhalb fallen weg). */
function areaPath(f: GeoFeature, proj: Projection, view: GeoView, tol: number): string {
  const rings: Pt[][] = [];
  for (const poly of polygons(f)) {
    const outer = poly[0];
    if (!outer || !intersects(ringBox(outer), view)) continue;
    for (const ring of poly)
      rings.push(
        simplify(
          ring.map((p) => proj.p(p)),
          tol,
        ),
      );
  }
  return pathD(rings, true);
}

function linePath(f: GeoFeature, proj: Projection, view: GeoView, tol: number): string {
  const out: Pt[][] = [];
  for (const l of lines(f)) {
    if (!intersects(ringBox(l), view)) continue;
    out.push(
      simplify(
        l.map((p) => proj.p(p)),
        tol,
      ),
    );
  }
  return pathD(out, false);
}

function pointInRing(p: Pt, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as [number, number];
    const [xj, yj] = ring[j] as [number, number];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inFeature(lonLat: Pt, f: GeoFeature): boolean {
  return polygons(f).some(
    (poly) => !!poly[0] && pointInRing(lonLat, poly[0]) && !poly.slice(1).some((h) => pointInRing(lonLat, h)),
  );
}

const iso2 = (f: GeoFeature): string => {
  const p = f.properties ?? {};
  const a = String(p.ISO_A2_EH ?? p.ISO_A2 ?? '');
  return a === '-99' ? '' : a;
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------------------------------------------------------------------------------------------
// Grundkarte: Land (flach oder mit Schummerung), Seen, Flüsse

/** Liefert einen eingefärbten Relief-Ausschnitt (siehe relief.ts) oder `null`. */
export type ReliefFn = (
  box: GeoBox,
  widthPx: number,
  heightPx: number,
  tones: ReliefTones,
) => Promise<{ href: string; box: GeoBox } | null>;

type BaseMapOptions = {
  proj: Projection;
  view: GeoView;
  /** Bereich der Karte in mm (ganzes Dokument). */
  area: Box;
  visited: Set<string | undefined>;
  tol: number;
  relief?: ReliefFn | null | undefined;
  /** Auflösung der Schummerung. */
  pxPerMm?: number;
  /** Präfix für IDs (clipPath). */
  id: string;
  border: number;
  /** Seen und Flüsse ab dieser Bedeutung (scalerank) weglassen. */
  maxRank?: number;
  colors?: { water: string; land: string; land2: string; border: string; waterLine: string };
};

/** Länder im Ausschnitt. */
function countriesIn(layers: GeoLayers, view: GeoView): GeoFeature[] {
  return layers.countries.filter((f) => polygons(f).some((p) => p[0] && intersects(ringBox(p[0]), view)));
}

async function baseMap(layers: GeoLayers, o: BaseMapOptions): Promise<{ svg: string[]; countries: GeoFeature[] }> {
  const col = o.colors ?? {
    water: C['map-water']!,
    land: C['map-land']!,
    land2: C['map-land-2']!,
    border: C['map-border']!,
    waterLine: C['map-water-deep']!,
  };
  const { proj, view, area } = o;
  const out: string[] = [
    `<rect x="${f2(area.x - 1)}" y="${f2(area.y - 1)}" width="${f2(area.w + 2)}" height="${f2(area.h + 2)}" fill="${col.water}"/>`,
  ];
  const countries = countriesIn(layers, view);
  const paths = countries.map((f) => ({ f, d: areaPath(f, proj, view, o.tol), visited: o.visited.has(iso2(f)) }));
  let shaded = false;
  if (o.relief) {
    const ppm = o.pxPerMm ?? 6;
    const geo = viewOf(proj, area, 0);
    const box: GeoBox = { lon0: geo.lon0, lat0: geo.lat0, lon1: geo.lon1, lat1: geo.lat1 };
    const tonesV: ReliefTones = { shadow: C['map-shade']!, base: col.land, light: C['map-light']! };
    const tonesO: ReliefTones = { shadow: C['map-shade-2']!, base: col.land2, light: C['map-light-2']! };
    const [rv, ro] = await Promise.all([
      o.relief(box, area.w * ppm, area.h * ppm, tonesV),
      o.relief(box, area.w * ppm, area.h * ppm, tonesO),
    ]);
    if (rv && ro) {
      shaded = true;
      const place = (r: { href: string; box: GeoBox }, clip: string) => {
        const a = proj.p([r.box.lon0, r.box.lat1]);
        const z = proj.p([r.box.lon1, r.box.lat0]);
        return `<image href="${r.href}" x="${f2(a[0])}" y="${f2(a[1])}" width="${f2(z[0] - a[0])}" height="${f2(z[1] - a[1])}" preserveAspectRatio="none" clip-path="url(#${clip})"/>`;
      };
      const dv = paths
        .filter((p) => p.visited && p.d)
        .map((p) => p.d)
        .join('');
      const dO = paths
        .filter((p) => !p.visited && p.d)
        .map((p) => p.d)
        .join('');
      out.push(
        `<defs><clipPath id="${o.id}-v"><path d="${dv}" clip-rule="evenodd"/></clipPath><clipPath id="${o.id}-o"><path d="${dO}" clip-rule="evenodd"/></clipPath></defs>`,
      );
      if (dO) out.push(place(ro, `${o.id}-o`));
      if (dv) out.push(place(rv, `${o.id}-v`));
    }
  }
  for (const p of paths) {
    if (!p.d) continue;
    const fill = shaded ? 'none' : p.visited ? col.land : col.land2;
    out.push(
      `<path d="${p.d}" fill="${fill}" stroke="${col.border}" stroke-width="${o.border}" stroke-linejoin="round" fill-rule="evenodd"/>`,
    );
  }
  const maxRank = o.maxRank ?? 6;
  for (const f of layers.lakes) {
    if (Number(f.properties?.scalerank ?? 10) > maxRank) continue;
    const d = areaPath(f, proj, view, o.tol);
    if (d)
      out.push(`<path d="${d}" fill="${col.water}" stroke="${col.waterLine}" stroke-width="${f2(o.border * 0.7)}"/>`);
  }
  for (const f of layers.rivers) {
    if (Number(f.properties?.scalerank ?? 10) > maxRank || f.properties?.featurecla === 'Lake Centerline') continue;
    const d = linePath(f, proj, view, o.tol);
    if (d)
      out.push(
        `<path d="${d}" fill="none" stroke="${col.waterLine}" stroke-width="${f2(o.border * 1.35)}" stroke-linecap="round"/>`,
      );
  }
  return { svg: out, countries };
}

// ---------------------------------------------------------------------------------------------
// Route nach Verkehrsmittel

/** Farbe und Linienart je Verkehrsmittel; Auto (und ohne Angabe) in der Akzentfarbe. */
export function transportStyle(mode: TransportMode, accent: string): { color: string; dash?: string } {
  switch (mode) {
    case 'car':
      return { color: accent };
    case 'ferry':
      return { color: C['transport-ferry']!, dash: '1.6 1.1' };
    case 'foot':
      return { color: C['transport-foot']!, dash: '0.1 1.3' };
    case 'bike':
      return { color: C['transport-bike']!, dash: '2.4 0.9' };
    case 'plane':
      return { color: C['transport-plane']!, dash: '3 1.6' };
    case 'train':
      return { color: C['transport-train']! };
    case 'bus':
      return { color: C['transport-bus']! };
    default:
      return { color: C['transport-other']! };
  }
}

/** Route: weiße Kontur unter allem, darüber jedes Teilstück in Farbe und Linienart. */
function routeSvg(
  trip: TripDetail,
  proj: Projection,
  accent: string,
  scale = 1,
  segments = routeSegments(trip),
): string[] {
  const line = THEME_TOKENS.line as Record<string, string>;
  const casing = parseFloat(line['route-casing'] ?? '2.1') * scale;
  const width = parseFloat(line.route ?? '1.1') * scale;
  const projected = segments.map((s) => ({
    ...s,
    d: pathD(
      [
        simplify(
          s.points.map((p) => proj.p(p)),
          0.25 * scale,
        ),
      ],
      false,
    ),
  }));
  const out: string[] = [];
  const all = projected.map((s) => s.d).join('');
  out.push(
    `<path d="${all}" fill="none" stroke="${C.paper}" stroke-width="${f2(casing)}" stroke-linejoin="round" stroke-linecap="round"/>`,
  );
  for (const s of projected) {
    const st = transportStyle(s.mode, accent);
    const dash = st.dash
      ? ` stroke-dasharray="${st.dash
          .split(' ')
          .map((v) => f2(parseFloat(v) * scale))
          .join(' ')}"`
      : '';
    // Punktlinie (zu Fuß) mit runden Enden, sonst stumpf, damit Striche klar bleiben
    const cap = s.mode === 'foot' ? 'round' : st.dash ? 'butt' : 'round';
    out.push(
      `<path d="${s.d}" fill="none" stroke="${st.color}" stroke-width="${f2(s.mode === 'foot' ? width * 1.15 : width)}" stroke-linejoin="round" stroke-linecap="${cap}"${dash}/>`,
    );
  }
  return out;
}

/** Verkehrsmittel der Route mit ausdrücklicher Angabe (für die Legende), in Reihenfolge. */
function routeModes(trip: TripDetail): TransportMode[] {
  const modes: TransportMode[] = [];
  for (const s of routeSegments(trip)) if (s.explicit && !modes.includes(s.mode)) modes.push(s.mode);
  return modes;
}

// ---------------------------------------------------------------------------------------------
// Beschriftung ohne Überlappung

type Rect = { x0: number; y0: number; x1: number; y1: number };
const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
/** Grobe Textbreite für Figtree (mm). */
const textW = (text: string, sizePt: number, tracking = 0) => text.length * sizePt * PT * (0.56 + tracking);

// ---------------------------------------------------------------------------------------------
// Übersichtskarte

export type SpreadOptions = {
  trimMm: { w: number; h: number };
  bleedMm: number;
  safeMm: { top: number; bottom: number; inner: number; outer: number };
  accent: string;
  /** Eingebettete Schriften (`@font-face`-Regeln). */
  fontCss?: string;
  /** Geländeschummerung (Stil „Relief“); ohne: flache Landflächen. */
  relief?: ReliefFn | null | undefined;
  /** Runde Fotomarken: Eintrag → Bild als Daten-URL (quadratisch, deckend). */
  photos?: Record<string, string> | undefined;
  /** Zusammenfassen der Legende bei langen Reisen zuerst nach diesem Kapitelmodus (sonst Land). */
  legendGroups?: ChapterMode | undefined;
};

/** Lage der Legende (mm im Bogen inklusive Beschnitt), für Tests und den Hinweis im Editor. */
export type OverviewLegend = {
  box: Rect;
  /** Eine Fläche je Zeile, auch „… und N weitere“. */
  rows: Rect[];
  columns: 1 | 2;
  k: number;
  /** Zusammengefasst nach Land bzw. Woche; `null`: eine Zeile je Eintrag. */
  grouped: ChapterMode | null;
  /** Zeilen, die nicht mehr hineinpassen („… und N weitere“), sonst 0. */
  hidden: number;
  markers: Rect[];
  route: Pt[];
};

type LegendRow = { label: string; title: string; km: string };
type Block = {
  k: number;
  cols: 1 | 2;
  w: number;
  h: number;
  rows: LegendRow[];
  more: number;
  grouped: ChapterMode | null;
};

// Maße der Legende bei k = 1 (mm): Breite ein- und zweispaltig, Kopf bis unter die Linie, erste
// Zeile, Zeilenabstand, Fuß mit Maßstab.
const LEGEND_W1 = 84;
const LEGEND_COL_GAP = 6;
const LEGEND_W2 = 12 + 2 * 72 + LEGEND_COL_GAP;
const LEGEND_HEAD = 44;
const LEGEND_ROW_Y = 39;
const LEGEND_ROW = 6.2;
const LEGEND_FOOT = 12;
/** Kleinster Maßstab der Legende (Titel 6,5 pt, Tagesmarken 5,6 pt). */
const LEGEND_K_MIN = 0.85;

const kmText = (km: number | undefined) => (km !== undefined && km >= 1 ? `${formatNumber(km)} km` : '');

/**
 * Legendenzeilen je Kapitel (Land bzw. Woche, alle Einträge des Trips): Tagesspanne, Titel, km.
 * Die Spanne endet vor dem ersten Tag der nächsten Gruppe (ein Tagesbericht reicht sonst bis zur
 * nächsten Übernachtung, siehe `entrySpan`, und die Gruppen sähen überlappend aus).
 */
function groupRows(trip: TripDetail, mode: ChapterMode): LegendRow[] {
  const byId = new Map(trip.entries.map((e) => [e.id, e]));
  const groups = chapterCandidates(trip, mode).map((c) => {
    let first = Infinity;
    let last = -Infinity;
    let km: number | undefined;
    for (const id of c.allEntryIds) {
      const e = byId.get(id);
      if (!e) continue;
      const d = dayOf(trip, e);
      if (d) {
        first = Math.min(first, d.day);
        last = Math.max(last, d.lastDay);
      }
      const k = entryDistanceKm(trip, e);
      if (k !== undefined) km = (km ?? 0) + k;
    }
    return { first, last, title: plain(c.title), km: kmText(km) };
  });
  return groups
    .map((g, i) => {
      const next = groups.slice(i + 1).find((n) => n.first !== Infinity);
      const last = next && next.first > g.first ? Math.min(g.last, next.first - 1) : g.last;
      const label = g.first === Infinity ? '' : g.first === last ? String(g.first) : `${g.first}–${last}`;
      return { label, title: g.title, km: g.km };
    })
    .filter((r) => r.label && r.title);
}

type Marker = { at: Pt; label: string; entryIds: string[] };

function dayLabel(days: number[]): string {
  const d = [...new Set(days)].sort((a, b) => a - b);
  if (d.length === 1) return String(d[0]);
  const consecutive = d.every((x, i) => i === 0 || x === d[i - 1]! + 1);
  if (consecutive) return `${d[0]}–${d.at(-1)}`;
  return d.length === 2 ? `${d[0]}·${d[1]}` : `${d[0]}…${d.at(-1)}`;
}

/** Tagesmarker; nahe beieinanderliegende Orte werden zusammengefasst („3–4“). */
// Reisetage je Eintrag einmal je Trip (`entryDay` einzeln wäre bei langen Reisen quadratisch).
const daysCache = new WeakMap<TripDetail, Map<string, EntryDay>>();
function dayOf(trip: TripDetail, e: { id: string }): EntryDay | null {
  let days = daysCache.get(trip);
  if (!days) daysCache.set(trip, (days = entryDays(trip)));
  return days.get(e.id) ?? null;
}

function dayMarkers(trip: TripDetail, proj: Projection, minDist: number): Marker[] {
  const groups: { at: Pt; days: number[]; entryIds: string[] }[] = [];
  for (const e of trip.entries) {
    if (!e.location) continue;
    const d = dayOf(trip, e);
    const at = proj.p([e.location.lon, e.location.lat]);
    const days = d ? Array.from({ length: d.lastDay - d.day + 1 }, (_, i) => d.day + i) : [];
    const near = groups.find((g) => Math.hypot(g.at[0] - at[0], g.at[1] - at[1]) < minDist);
    if (near) {
      near.days.push(...days);
      near.entryIds.push(e.id);
    } else groups.push({ at, days, entryIds: [e.id] });
  }
  return groups
    .filter((g) => g.days.length > 0)
    .map((g) => ({ at: g.at, label: dayLabel(g.days), entryIds: g.entryIds }));
}

function nice(km: number): number {
  const steps = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
  return steps.reduce((best, s) => (s <= km ? s : best), steps[0]!);
}

/** Ohne Emoji und Steuerzeichen (Kartenbeschriftung, PLAN.md 7.1: Emoji nur als Bild im Text). */
const plain = (s: string) =>
  s
    .replace(/\p{Extended_Pictographic}|\u{FE0F}|\u{200D}|[\u{1F1E6}-\u{1F1FF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

function clip(text: string, sizePt: number, maxMm: number): string {
  if (textW(text, sizePt) <= maxMm) return text;
  let t = text;
  while (t.length > 1 && textW(`${t}…`, sizePt) > maxMm) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/**
 * Übersichtskarte als Doppelseite: liefert zwei SVG-Dokumente (linke und rechte Seite, je mit
 * Beschnitt). Die Route liegt auf einer Seite, die Legende mit allen Etappen auf der anderen;
 * in den Bund fallen weder Marker noch Schrift.
 */
export async function overviewMapSpread(
  trip: TripDetail,
  layers: GeoLayers,
  opts: SpreadOptions,
): Promise<{ left: string; right: string; legend: OverviewLegend }> {
  const { trimMm: t, bleedMm: b, safeMm: s, accent } = opts;
  const W = 2 * t.w + 2 * b;
  const H = t.h + 2 * b;
  const gx = b + t.w;
  const leftSafe: Box = { x: b + s.outer, y: b + s.top, w: t.w - s.outer - s.inner, h: t.h - s.top - s.bottom };
  const rightSafe: Box = { ...leftSafe, x: gx + s.inner };
  const gutter: Rect = { x0: gx - s.inner + 4, y0: -10, x1: gx + s.inner - 4, y1: H + 10 };

  const routeLines = tripLines(trip);
  const geo = routeLines.flat();
  for (const e of trip.entries) if (e.location) geo.push([e.location.lon, e.location.lat]);
  if (geo.length < 2) throw new Error('Keine Route und zu wenige Orte für eine Karte');

  // Legende: eine Zeile je Eintrag. Passt sie nicht in eine Spalte, dann zweispaltig (steht die
  // Route auf einer Seite, trägt die Legende die ganze andere); passt auch das nicht, eine Zeile je
  // Land bzw. Woche wie bei den Kapiteln. Nichts wird still abgeschnitten: Was dann noch fehlt, steht
  // als „… und N weitere“ am Ende und wird als `legend.hidden` gemeldet (Hinweis im Editor).
  const entryRows = trip.entries
    .map((e): LegendRow => {
      const d = dayOf(trip, e);
      const km = entryDistanceKm(trip, e);
      return {
        label: d ? dayLabel(Array.from({ length: d.lastDay - d.day + 1 }, (_, i) => d.day + i)) : '',
        title: plain(displayEntryTitle(e.title)),
        km: kmText(km),
      };
    })
    .filter((r) => r.label && r.title);
  const modes = routeModes(trip);
  const modeRows = modes.length > 1 || (modes.length === 1 && modes[0] !== 'car') ? modes : [];
  const modeH = modeRows.length ? 6 + Math.ceil(modeRows.length / 2) * 5.2 : 0;
  const blockOf = (rows: LegendRow[], cols: 1 | 2, k: number, grouped: ChapterMode | null, more = 0): Block => {
    const lines = rows.length + (more ? 1 : 0);
    return {
      k,
      cols,
      rows,
      more,
      grouped,
      w: (cols === 1 ? LEGEND_W1 : LEGEND_W2) * k,
      h: (LEGEND_HEAD + Math.ceil(lines / cols) * LEGEND_ROW + modeH + LEGEND_FOOT) * k,
    };
  };
  const photos = opts.photos ?? {};
  const hasPhotos = Object.keys(photos).length > 0;
  const PIN_R = 5.4;
  const markerDist = hasPhotos ? 2 * PIN_R + 1 : 6;

  // Route auf eine Seite oder über beide; Legende in eine freie Ecke der anderen.
  const pad = 10;
  const inset = (a: Box): Box => ({ x: a.x + pad, y: a.y + pad, w: a.w - 2 * pad, h: a.h - 2 * pad });
  const fullSafe: Box = { x: leftSafe.x, y: leftSafe.y, w: rightSafe.x + rightSafe.w - leftSafe.x, h: leftSafe.h };
  const spotsOf = (block: { w: number; h: number }) => [
    { x: leftSafe.x, y: leftSafe.y },
    { x: leftSafe.x, y: leftSafe.y + leftSafe.h - block.h },
    { x: rightSafe.x + rightSafe.w - block.w, y: rightSafe.y },
    { x: rightSafe.x + rightSafe.w - block.w, y: rightSafe.y + rightSafe.h - block.h },
  ];
  // Mögliche Lagen der Route (rechte Seite, linke Seite, ganzer Bogen) mit Punkten und Markern
  const markerReach = hasPhotos ? PIN_R + 3.5 : 3.6;
  const areas = [rightSafe, leftSafe, fullSafe].map((area) => {
    const proj = Projection.fit(geo, inset(area));
    const markers = dayMarkers(trip, proj, markerDist);
    return {
      proj,
      pts: geo.map((g) => proj.p(g)),
      marks: markers.map((m): Rect => ({
        x0: m.at[0] - markerReach,
        y0: m.at[1] - markerReach,
        x1: m.at[0] + markerReach,
        y1: m.at[1] + markerReach,
      })),
      inGutter: markers.filter((m) => m.at[0] > gutter.x0 - 3 && m.at[0] < gutter.x1 + 3).length,
    };
  });
  type Choice = { proj: Projection; blockAt: { x: number; y: number }; block: Block; score: number };
  const fits = (block: Block) => block.w <= leftSafe.w + 1e-6 && block.h <= leftSafe.h + 1e-6;
  // Größte Karte gewinnt; bei Gleichstand der erste (größte) Maßstab k der Legende.
  const place = (blocks: Block[]): Choice | null => {
    let best: Choice | null = null;
    for (const block of blocks.filter(fits)) {
      for (const a of areas) {
        for (const c of spotsOf(block)) {
          const r: Rect = { x0: c.x - 5, y0: c.y - 5, x1: c.x + block.w + 5, y1: c.y + block.h + 5 };
          if (a.pts.some((p) => p[0] > r.x0 && p[0] < r.x1 && p[1] > r.y0 && p[1] < r.y1)) continue;
          const tight: Rect = { x0: c.x - 1, y0: c.y - 1, x1: c.x + block.w + 1, y1: c.y + block.h + 1 };
          if (a.marks.some((m) => overlaps(m, tight))) continue;
          const score = a.proj.scale * (1 - 0.15 * a.inGutter);
          if (!best || score > best.score + 1e-9) best = { proj: a.proj, blockAt: c, block, score };
        }
      }
    }
    return best;
  };
  const K1 = [1.45, 1.25, 1.1, 1, 0.9];
  const K2 = [1.45, 1.25, 1.1, 1, 0.92, LEGEND_K_MIN];
  // Zusammenfassen nach der Kapitellogik: zuerst der Kapitelmodus des Buchs (sonst Länder), dann
  // der andere; ein Modus mit nur einer Gruppe (z. B. ein einziges Land) bringt nichts.
  const groupModes: ChapterMode[] = opts.legendGroups === 'week' ? ['week', 'country'] : ['country', 'week'];
  const grouped = groupModes
    .map((mode) => ({ mode, rows: groupRows(trip, mode) }))
    .filter((g) => g.rows.length >= 2 && g.rows.length < entryRows.length);
  const stages: Block[][] = [
    K1.map((k) => blockOf(entryRows, 1, k, null)),
    K2.map((k) => blockOf(entryRows, 2, k, null)),
    ...grouped.map((g) => [
      ...K1.map((k) => blockOf(g.rows, 1, k, g.mode)),
      ...K2.map((k) => blockOf(g.rows, 2, k, g.mode)),
    ]),
  ];
  let best: Choice | null = null;
  for (const blocks of stages) {
    best = place(blocks);
    if (best) break;
  }
  if (!best) {
    // Passt gar nicht: die kürzeste Fassung zweispaltig im kleinsten Maßstab, Rest als „… und N weitere“
    const shortest = [{ mode: null, rows: entryRows }, ...grouped].reduce((a, g) =>
      g.rows.length < a.rows.length ? g : a,
    );
    const perCol = Math.max(
      1,
      Math.floor((leftSafe.h / LEGEND_K_MIN - LEGEND_HEAD - LEGEND_FOOT - modeH) / LEGEND_ROW),
    );
    const cap = 2 * perCol;
    const block =
      shortest.rows.length <= cap
        ? blockOf(shortest.rows, 2, LEGEND_K_MIN, shortest.mode)
        : blockOf(shortest.rows.slice(0, cap - 1), 2, LEGEND_K_MIN, shortest.mode, shortest.rows.length - (cap - 1));
    // Notfall (Route kollidiert überall): Route auf die rechte Seite, Legende links oben
    best = place([block]) ?? { proj: areas[0]!.proj, blockAt: spotsOf(block)[0]!, block, score: 0 };
  }
  const block = best.block;
  const k = block.k;
  const proj = best.proj;
  const view = viewOf(proj, { x: 0, y: 0, w: W, h: H }, 6);
  const tol = 0.18;
  const visited = new Set(
    [...trip.countries, ...trip.entries.map((e) => e.country)].map((c) => findCountry(c)?.iso).filter(Boolean),
  );

  const base = await baseMap(layers, {
    proj,
    view,
    area: { x: 0, y: 0, w: W, h: H },
    visited,
    tol,
    relief: opts.relief,
    id: 'ov',
    border: 0.22,
  });
  const out: string[] = [...base.svg];
  const countries = base.countries;
  out.push(...routeSvg(trip, proj, accent));

  const { x: bx, y: by } = best.blockAt;
  const taken: Rect[] = [gutter, { x0: bx - 3, y0: by - 3, x1: bx + block.w + 3, y1: by + block.h + 3 }];
  const markerSvg: string[] = [];
  const defs: string[] = [];
  for (const [mi, m] of dayMarkers(trip, proj, markerDist).entries()) {
    const size = 8.2 * PT;
    const r = Math.max(2.6, textW(m.label, 8.2) / 2 + 1.1);
    const photo = m.entryIds.map((id) => photos[id]).find(Boolean);
    if (photo) {
      // Runde Fotomarke wie im Vorbild, Tagesnummer als Plakette unten rechts
      const [cx, cy] = m.at;
      const R = PIN_R;
      const bxy: Pt = [cx + R * 0.72, cy + R * 0.72];
      const rb = Math.max(2.3, textW(m.label, 7.4) / 2 + 0.9);
      taken.push({
        x0: cx - R - 1,
        y0: cy - R - 1,
        x1: Math.max(cx + R, bxy[0] + rb) + 1,
        y1: Math.max(cy + R, bxy[1] + rb) + 1,
      });
      defs.push(`<clipPath id="pin-${mi}"><circle cx="${f2(cx)}" cy="${f2(cy)}" r="${f2(R)}"/></clipPath>`);
      markerSvg.push(
        `<circle cx="${f2(cx)}" cy="${f2(cy)}" r="${f2(R + 0.75)}" fill="${C.paper}"/>`,
        `<image href="${photo}" x="${f2(cx - R)}" y="${f2(cy - R)}" width="${f2(2 * R)}" height="${f2(2 * R)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#pin-${mi})"/>`,
        `<circle cx="${f2(cx)}" cy="${f2(cy)}" r="${f2(R + 0.4)}" fill="none" stroke="${C.paper}" stroke-width="0.8"/>`,
        `<circle cx="${f2(bxy[0])}" cy="${f2(bxy[1])}" r="${f2(rb)}" fill="${C.ink}" stroke="${C.paper}" stroke-width="0.5"/>`,
        `<text x="${f2(bxy[0])}" y="${f2(bxy[1] + 7.4 * PT * 0.36)}" font-size="${f2(7.4 * PT)}" font-weight="800" fill="${C.paper}" text-anchor="middle">${esc(m.label)}</text>`,
      );
      continue;
    }
    taken.push({ x0: m.at[0] - r - 1, y0: m.at[1] - r - 1, x1: m.at[0] + r + 1, y1: m.at[1] + r + 1 });
    markerSvg.push(
      `<circle cx="${f2(m.at[0])}" cy="${f2(m.at[1])}" r="${f2(r)}" fill="${C.ink}" stroke="${C.paper}" stroke-width="0.6"/>`,
      `<text x="${f2(m.at[0])}" y="${f2(m.at[1] + size * 0.36)}" font-size="${f2(size)}" font-weight="800" fill="${C.paper}" text-anchor="middle">${esc(m.label)}</text>`,
    );
  }
  const markerCount = taken.length - 2;
  if (defs.length) out.push(`<defs>${defs.join('')}</defs>`);
  const routePts = routeLines
    .flatMap((l) =>
      simplify(
        l.map((p) => proj.p(p)),
        2,
      ),
    )
    .map((p): Rect => ({ x0: p[0] - 1.6, y0: p[1] - 1.6, x1: p[0] + 1.6, y1: p[1] + 1.6 }));
  const free = (r: Rect, avoidRoute = true) =>
    r.x0 > b + 5 &&
    r.y0 > b + 5 &&
    r.x1 < W - b - 5 &&
    r.y1 < H - b - 5 &&
    !taken.some((q) => overlaps(q, r)) &&
    (!avoidRoute || !routePts.some((q) => overlaps(q, r)));

  const labels: string[] = [];
  // Meere: Platz mit größtem Abstand zur Route
  for (const f of layers.marine) {
    const name = String(f.properties?.name_de ?? f.properties?.name ?? '');
    if (!name || Number(f.properties?.scalerank ?? 10) > 4) continue;
    if (!polygons(f).some((p) => p[0] && intersects(ringBox(p[0]), view))) continue;
    const size = 8.4;
    const w = textW(name, size, 0.12);
    let bestP: Pt | null = null;
    let bestD = -1;
    for (let gxI = 0; gxI <= 40; gxI++) {
      for (let gyI = 0; gyI <= 20; gyI++) {
        const p: Pt = [12 + (gxI / 40) * (W - 24), 12 + (gyI / 20) * (H - 24)];
        const r: Rect = { x0: p[0] - w / 2, y0: p[1] - 3, x1: p[0] + w / 2, y1: p[1] + 1 };
        if (!free(r)) continue;
        const probe: Pt[] = [[r.x0, r.y0], [r.x1, r.y0], [r.x0, r.y1], [r.x1, r.y1], p];
        if (!probe.every((c) => inFeature(proj.inverse(c), f))) continue;
        const dist = Math.min(...routePts.map((q) => Math.hypot(q.x0 + 1.6 - p[0], q.y0 + 1.6 - p[1])));
        if (dist > bestD) {
          bestD = dist;
          bestP = p;
        }
      }
    }
    if (!bestP) continue;
    taken.push({ x0: bestP[0] - w / 2, y0: bestP[1] - 3, x1: bestP[0] + w / 2, y1: bestP[1] + 1 });
    labels.push(
      `<text x="${f2(bestP[0])}" y="${f2(bestP[1])}" font-size="${f2(size * PT)}" font-style="italic" letter-spacing="0.12em" fill="${C['map-label']}" text-anchor="middle">${esc(name)}</text>`,
    );
  }
  // Länder
  for (const f of countries) {
    const p = f.properties ?? {};
    const lx = Number(p.LABEL_X);
    const ly = Number(p.LABEL_Y);
    if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue;
    const at = proj.p([lx, ly]);
    const name = (findCountry(iso2(f))?.de ?? String(p.NAME_DE ?? p.NAME ?? '')).toUpperCase();
    if (!name) continue;
    const size = visited.has(iso2(f)) ? 9 : 7.6;
    const w = textW(name, size, 0.2);
    const offsets: Pt[] = [
      [0, 0],
      [0, -8],
      [0, 8],
      [-16, 0],
      [16, 0],
      [0, -16],
      [0, 16],
      [-28, 0],
      [28, 0],
    ];
    for (const o of offsets) {
      const c: Pt = [at[0] + o[0], at[1] + o[1]];
      const r: Rect = { x0: c[0] - w / 2, y0: c[1] - size * PT, x1: c[0] + w / 2, y1: c[1] + 1 };
      if (!free(r) || !inFeature(proj.inverse(c), f)) continue;
      taken.push(r);
      labels.push(
        `<text x="${f2(c[0])}" y="${f2(c[1])}" font-size="${f2(size * PT)}" font-weight="700" letter-spacing="0.2em" fill="${C['map-label']}" text-anchor="middle">${esc(name)}</text>`,
      );
      break;
    }
  }
  // Größere Städte zur Orientierung
  const places = layers.places
    .filter((f) => {
      const g = f.geometry;
      if (g?.type !== 'Point') return false;
      const c = g.coordinates as number[];
      return c[0]! > view.lon0 && c[0]! < view.lon1 && c[1]! > view.lat0 && c[1]! < view.lat1;
    })
    .filter((f) => Number(f.properties?.SCALERANK ?? 10) <= 4 || Number(f.properties?.POP_MAX ?? 0) > 250_000)
    .sort((a, b2) => Number(b2.properties?.POP_MAX ?? 0) - Number(a.properties?.POP_MAX ?? 0))
    .slice(0, 60);
  let placed = 0;
  for (const f of places) {
    if (placed >= 18) break;
    const at = proj.p((f.geometry as { coordinates: number[] }).coordinates);
    const name = String(f.properties?.NAME_DE || f.properties?.NAME || '');
    if (!name) continue;
    const size = 6.8;
    const w = textW(name, size);
    const dot: Rect = { x0: at[0] - 1, y0: at[1] - 1, x1: at[0] + 1, y1: at[1] + 1 };
    if (!free(dot, false)) continue;
    const options: [Rect, number, string][] = [
      [{ x0: at[0] + 1.4, y0: at[1] - 2, x1: at[0] + 1.4 + w, y1: at[1] + 1 }, at[0] + 1.4, 'start'],
      [{ x0: at[0] - 1.4 - w, y0: at[1] - 2, x1: at[0] - 1.4, y1: at[1] + 1 }, at[0] - 1.4, 'end'],
    ];
    const ok = options.find(([r]) => free(r, false));
    if (!ok) continue;
    taken.push(dot, ok[0]);
    placed++;
    labels.push(
      `<circle cx="${f2(at[0])}" cy="${f2(at[1])}" r="0.6" fill="${C['ink-soft']}"/>`,
      `<text x="${f2(ok[1])}" y="${f2(at[1] + 0.8)}" font-size="${f2(size * PT)}" font-weight="600" fill="${C['ink-soft']}" text-anchor="${ok[2]}">${esc(name)}</text>`,
    );
  }
  out.push(...labels, ...markerSvg);

  // Legende auf deckendem Papier
  const days = tripDayCount(trip);
  const km = trip.stats.distanceKm;
  const nCountries = tripCountriesDe(trip).length;
  const facts = [
    km !== undefined ? `${formatNumber(km)} km` : '',
    days > 0 ? `${days} Tage` : '',
    nCountries > 0 ? `${nCountries} ${nCountries === 1 ? 'Land' : 'Länder'}` : '',
  ]
    .filter(Boolean)
    .join('  ·  ');
  const inner = block.w - 12 * k;
  const titleSize = textW(trip.title, 17 * k) <= inner ? 17 : textW(trip.title, 14 * k) <= inner ? 14 : 12;
  out.push(
    `<rect x="${f2(bx)}" y="${f2(by)}" width="${block.w}" height="${f2(block.h)}" fill="${C.paper}" stroke="${C['rule-strong']}" stroke-width="0.2"/>`,
    `<text x="${f2(bx + 6 * k)}" y="${f2(by + 10 * k)}" font-size="${f2(6.8 * PT * k)}" font-weight="700" letter-spacing="0.16em" fill="${accent}">DIE ROUTE</text>`,
    `<text x="${f2(bx + 6 * k)}" y="${f2(by + 19.5 * k)}" font-size="${f2(titleSize * PT * k)}" font-weight="800" letter-spacing="-0.01em" fill="${C.ink}">${esc(clip(trip.title, titleSize * k, inner))}</text>`,
    `<text x="${f2(bx + 6 * k)}" y="${f2(by + 26.5 * k)}" font-size="${f2(8 * PT * k)}" font-weight="600" fill="${C['ink-soft']}">${esc(facts)}</text>`,
    `<path d="M${f2(bx + 6 * k)} ${f2(by + 32 * k)}h${f2(inner)}" stroke="${C.ink}" stroke-width="${f2(0.35 * k)}"/>`,
  );
  // Zeilen spaltenweise von oben nach unten; Tagesmarke als Pille (mehrtägig „12–14“), Titel bündig
  const colGap = LEGEND_COL_GAP * k;
  const colW = (inner - (block.cols - 1) * colGap) / block.cols;
  const perCol = Math.ceil((block.rows.length + (block.more ? 1 : 0)) / block.cols);
  const pillOf = (label: string) => Math.max(4.2, textW(label, 6.6) + 1.8) * k;
  const pillMax = Math.max(4.2 * k, ...block.rows.map((r) => pillOf(r.label)));
  const slot = (i: number) => ({
    x: bx + 6 * k + Math.floor(i / perCol) * (colW + colGap),
    y: by + (LEGEND_ROW_Y + (i % perCol) * LEGEND_ROW) * k,
  });
  const rowRects: Rect[] = [];
  block.rows.forEach((row, i) => {
    const { x, y } = slot(i);
    const pw = pillOf(row.label);
    const kmW = row.km ? textW(row.km, 7 * k) + 3 * k : 0;
    const tx = x + pillMax + 2.4 * k;
    rowRects.push({ x0: x, y0: y - 2.1 * k, x1: x + colW, y1: y + 2.1 * k });
    out.push(
      `<rect x="${f2(x)}" y="${f2(y - 2.1 * k)}" width="${f2(pw)}" height="${f2(4.2 * k)}" rx="${f2(2.1 * k)}" fill="${C.ink}"/>`,
      `<text x="${f2(x + pw / 2)}" y="${f2(y + 0.85 * k)}" font-size="${f2(6.6 * PT * k)}" font-weight="800" fill="${C.paper}" text-anchor="middle">${esc(row.label)}</text>`,
      `<text x="${f2(tx)}" y="${f2(y + 1 * k)}" font-size="${f2(7.6 * PT * k)}" font-weight="600" fill="${C.ink}">${esc(clip(row.title, 7.6 * k, x + colW - tx - kmW))}</text>`,
    );
    if (row.km) {
      out.push(
        `<text x="${f2(x + colW)}" y="${f2(y + 1 * k)}" font-size="${f2(7 * PT * k)}" fill="${C.muted}" text-anchor="end">${esc(row.km)}</text>`,
      );
    }
  });
  if (block.more) {
    const { x, y } = slot(block.rows.length);
    rowRects.push({ x0: x, y0: y - 2.1 * k, x1: x + colW, y1: y + 2.1 * k });
    out.push(
      `<text x="${f2(x + pillMax + 2.4 * k)}" y="${f2(y + 1 * k)}" font-size="${f2(7.6 * PT * k)}" font-style="italic" fill="${C.muted}">… und ${block.more} weitere</text>`,
    );
  }
  if (modeRows.length) {
    const y0 = by + (LEGEND_ROW_Y + perCol * LEGEND_ROW + 2) * k;
    modeRows.forEach((mode, i) => {
      const x = bx + 6 * k + (i % 2) * (inner / 2);
      const y = y0 + Math.floor(i / 2) * 5.2 * k;
      const st = transportStyle(mode, accent);
      const dash = st.dash ? ` stroke-dasharray="${st.dash}"` : '';
      out.push(
        `<path d="M${f2(x)} ${f2(y)}h${f2(9 * k)}" stroke="${st.color}" stroke-width="${f2(1.1 * k)}" stroke-linecap="${mode === 'foot' ? 'round' : 'butt'}"${dash}/>`,
        `<text x="${f2(x + 11 * k)}" y="${f2(y + 0.9 * k)}" font-size="${f2(6.8 * PT * k)}" fill="${C['ink-soft']}">${esc(TRANSPORT_LABELS[mode])}</text>`,
      );
    });
  }
  const bar = nice(proj.kmPerMm * 30);
  const barMm = bar / proj.kmPerMm;
  const sy = by + block.h - 7 * k;
  out.push(
    `<path d="M${f2(bx + 6 * k)} ${f2(sy)}h${f2(barMm)}" stroke="${C.ink}" stroke-width="0.5"/>`,
    `<path d="M${f2(bx + 6 * k)} ${f2(sy - 1.2 * k)}v${f2(2.4 * k)}M${f2(bx + 6 * k + barMm)} ${f2(sy - 1.2 * k)}v${f2(2.4 * k)}" stroke="${C.ink}" stroke-width="0.3"/>`,
    `<text x="${f2(bx + 8 * k + barMm)}" y="${f2(sy + 1.1 * k)}" font-size="${f2(6.4 * PT * k)}" fill="${C.muted}">${bar} km</text>`,
    `<text x="${f2(bx + 6 * k + inner)}" y="${f2(sy + 1.1 * k)}" font-size="${f2(5.8 * PT * k)}" fill="${C.muted}" text-anchor="end">Karte: Natural Earth</text>`,
  );

  const body = out.join('\n');
  const style = opts.fontCss ? `<style>${opts.fontCss}</style>` : '';
  const doc = (x0: number) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f2(W / 2)}mm" height="${f2(H)}mm" viewBox="${f2(x0)} 0 ${f2(W / 2)} ${f2(H)}">${style}\n${body}\n</svg>`;
  return {
    left: doc(0),
    right: doc(W / 2),
    legend: {
      box: { x0: bx, y0: by, x1: bx + block.w, y1: by + block.h },
      rows: rowRects,
      columns: block.cols,
      k,
      grouped: block.grouped,
      hidden: block.more,
      markers: taken.slice(2, 2 + markerCount),
      route: routePts.map((r): Pt => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2]),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Locator-Karte eines Eintrags: ganze Reise, gefahrener Teil in Akzent, Ort als Punkt.

export type LocatorOptions = { sizeMm: number; accent: string };

export function locatorSvg(trip: TripDetail, entryId: string, layers: GeoLayers, opts: LocatorOptions): string | null {
  const entry = trip.entries.find((e) => e.id === entryId);
  if (!entry?.location) return null;
  const route = tripLines(trip);
  const geo = route.flat();
  for (const e of trip.entries) if (e.location) geo.push([e.location.lon, e.location.lat]);
  if (geo.length < 2) return null;
  const s = opts.sizeMm;
  const box: Box = { x: 0, y: 0, w: s, h: s };
  const proj = Projection.fit(geo, { x: s * 0.12, y: s * 0.12, w: s * 0.76, h: s * 0.76 });
  const view = viewOf(proj, box, 1);
  const tol = 0.12;
  const visited = new Set(
    [...trip.countries, ...trip.entries.map((e) => e.country)].map((c) => findCountry(c)?.iso).filter(Boolean),
  );
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${s}mm" height="${s}mm" viewBox="0 0 ${s} ${s}">`,
    `<rect width="${s}" height="${s}" fill="${C['map-water']}"/>`,
  ];
  for (const f of layers.countries) {
    if (!polygons(f).some((p) => p[0] && intersects(ringBox(p[0]), view))) continue;
    const d = areaPath(f, proj, view, tol);
    if (!d) continue;
    const fill = visited.has(iso2(f)) ? C['map-land'] : C['map-land-2'];
    out.push(`<path d="${d}" fill="${fill}" stroke="${C['map-border']}" stroke-width="0.12" fill-rule="evenodd"/>`);
  }
  // Gefahrener Teil: bis zum Routenpunkt, der dem Ort des Eintrags am nächsten liegt.
  const here = proj.p([entry.location.lon, entry.location.lat]);
  let bestLine = 0;
  let bestIdx = 0;
  let bestDist = Infinity;
  route.forEach((l, li) =>
    l.forEach((p, pi) => {
      const q = proj.p(p);
      const d = Math.hypot(q[0] - here[0], q[1] - here[1]);
      if (d < bestDist) {
        bestDist = d;
        bestLine = li;
        bestIdx = pi;
      }
    }),
  );
  const projected = route.map((l) =>
    simplify(
      l.map((p) => proj.p(p)),
      0.15,
    ),
  );
  const done = route.map((l, li) =>
    li < bestLine
      ? simplify(
          l.map((p) => proj.p(p)),
          0.15,
        )
      : li === bestLine
        ? simplify(
            l.slice(0, bestIdx + 1).map((p) => proj.p(p)),
            0.15,
          )
        : [],
  );
  out.push(
    `<path d="${pathD(projected, false)}" fill="none" stroke="${C['rule-strong']}" stroke-width="0.45" stroke-linejoin="round" stroke-linecap="round"/>`,
    `<path d="${pathD(done, false)}" fill="none" stroke="${opts.accent}" stroke-width="0.6" stroke-linejoin="round" stroke-linecap="round"/>`,
    `<circle cx="${f2(here[0])}" cy="${f2(here[1])}" r="1.5" fill="${opts.accent}" stroke="${C.paper}" stroke-width="0.5"/>`,
    `<rect x="0.06" y="0.06" width="${s - 0.12}" height="${s - 0.12}" fill="none" stroke="${C['rule-strong']}" stroke-width="0.12"/>`,
    '</svg>',
  );
  return out.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Kapitelkarte: Silhouette der Kapitelländer auf dunklem Grund, Routenabschnitt in Akzent.

export type ChapterMapOptions = {
  wMm: number;
  hMm: number;
  accent: string;
  relief?: ReliefFn | null | undefined;
};

/** Größe der Kapitelkarte auf der Kapitelseite (mm). */
export const CHAPTER_MAP_MM = { w: 78, h: 74 };

type Flat = { seg: number; idx: number; at: Pt };

/** Routenpunkt, der einem Ort am nächsten liegt (über alle Teilstücke). */
function nearestOnRoute(flat: Flat[], p: Pt): number {
  let best = 0;
  let bestD = Infinity;
  flat.forEach((f, i) => {
    const d = (f.at[0] - p[0]) ** 2 + ((f.at[1] - p[1]) * 1.4) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

export async function chapterMapSvg(
  trip: TripDetail,
  chapter: Chapter,
  prev: Chapter | undefined,
  isLast: boolean,
  layers: GeoLayers,
  opts: ChapterMapOptions,
): Promise<string | null> {
  const { wMm: w, hMm: h } = opts;
  const entries = chapter.allEntryIds
    .map((id) => trip.entries.find((e) => e.id === id))
    .filter((e) => !!e?.location) as (TripDetail['entries'][number] & { location: { lat: number; lon: number } })[];
  const segments = routeSegments(trip);
  const flat: Flat[] = segments.flatMap((s, seg) => s.points.map((at, idx) => ({ seg, idx, at: at as Pt })));
  // Abschnitt: vom letzten Ort des Vorkapitels bis zum letzten Ort dieses Kapitels
  const prevLoc = prev?.allEntryIds
    .map((id) => trip.entries.find((e) => e.id === id)?.location)
    .filter(Boolean)
    .at(-1);
  const lastLoc = entries.at(-1)?.location;
  let a = prevLoc ? nearestOnRoute(flat, [prevLoc.lon, prevLoc.lat]) : 0;
  let b = isLast || !lastLoc ? flat.length - 1 : nearestOnRoute(flat, [lastLoc.lon, lastLoc.lat]);
  if (a > b) [a, b] = [b, a];
  const section = flat.slice(a, b + 1);
  const sectionLines: { seg: number; mode: TransportMode; points: Pt[] }[] = [];
  for (const f of section) {
    const last = sectionLines.at(-1);
    if (last?.seg === f.seg) last.points.push(f.at);
    else sectionLines.push({ seg: f.seg, mode: segments[f.seg]!.mode, points: [f.at] });
  }

  // Länder des Kapitels
  const isoSet = new Set(
    (chapter.country ? [chapter.country] : entries.map((e) => e.country))
      .map((c) => (c ? findCountry(c)?.iso : undefined))
      .filter(Boolean),
  );
  const chapterCountries = layers.countries.filter((f) => isoSet.has(iso2(f)));
  const geo: Pt[] = [...section.map((f) => f.at), ...entries.map((e) => [e.location.lon, e.location.lat] as Pt)];
  if (chapter.mode === 'country') {
    // ganze Silhouette (größte Teilfläche und alles in ihrer Nähe)
    for (const f of chapterCountries) {
      const polys = polygons(f).filter((p) => p[0]);
      const areaOf = (p: number[][][]) => {
        const bb = ringBox(p[0]!);
        return (bb[2] - bb[0]) * (bb[3] - bb[1]);
      };
      const main = polys.reduce((m, p) => (areaOf(p) > areaOf(m) ? p : m), polys[0]!);
      if (!main) continue;
      const mb = ringBox(main[0]!);
      const pad = Math.max(mb[2] - mb[0], mb[3] - mb[1]) * 0.15;
      for (const p of polys) {
        const bb = ringBox(p[0]!);
        if (bb[2] < mb[0] - pad || bb[0] > mb[2] + pad || bb[3] < mb[1] - pad || bb[1] > mb[3] + pad) continue;
        geo.push([bb[0], bb[1]], [bb[2], bb[3]]);
      }
    }
  }
  if (geo.length < 2) return null;
  const box: Box = { x: 0, y: 0, w, h };
  const proj = Projection.fit(geo, { x: w * 0.06, y: h * 0.06, w: w * 0.88, h: h * 0.88 });
  const view = viewOf(proj, box, 1);
  const tol = 0.12;
  const deep = C.deep!;
  const soft = C['deep-soft']!;
  const out: string[] = [`<rect width="${w}" height="${h}" fill="${deep}"/>`];
  const shown = chapter.mode === 'country' ? chapterCountries : countriesIn(layers, view);
  const paths = shown.map((f) => ({ d: areaPath(f, proj, view, tol), hi: isoSet.has(iso2(f)) })).filter((p) => p.d);
  let shaded = false;
  if (opts.relief) {
    const g = viewOf(proj, box, 0);
    const r = await opts.relief(g, w * 8, h * 8, { shadow: '#183039', base: soft, light: '#2f5866' });
    if (r) {
      shaded = true;
      const a0 = proj.p([r.box.lon0, r.box.lat1]);
      const z = proj.p([r.box.lon1, r.box.lat0]);
      const dHi = paths
        .filter((p) => p.hi)
        .map((p) => p.d)
        .join('');
      out.push(
        `<defs><clipPath id="ch"><path d="${dHi}" clip-rule="evenodd"/></clipPath></defs>`,
        `<image href="${r.href}" x="${f2(a0[0])}" y="${f2(a0[1])}" width="${f2(z[0] - a0[0])}" height="${f2(z[1] - a0[1])}" preserveAspectRatio="none" clip-path="url(#ch)"/>`,
      );
    }
  }
  for (const p of paths) {
    const fill = p.hi ? (shaded ? 'none' : soft) : '#1b333b';
    out.push(
      `<path d="${p.d}" fill="${fill}" stroke="${p.hi ? '#3b6370' : deep}" stroke-width="0.25" stroke-linejoin="round" fill-rule="evenodd"/>`,
    );
  }
  // ganze Route dezent, Abschnitt in Farbe
  const whole = pathD(
    segments.map((s) =>
      simplify(
        s.points.map((p) => proj.p(p)),
        0.2,
      ),
    ),
    false,
  );
  out.push(
    `<path d="${whole}" fill="none" stroke="#4d6f79" stroke-width="0.45" stroke-linejoin="round" stroke-linecap="round"/>`,
  );
  for (const s of sectionLines) {
    if (s.points.length < 2) continue;
    const st = transportStyle(s.mode, opts.accent);
    const d = pathD(
      [
        simplify(
          s.points.map((p) => proj.p(p)),
          0.2,
        ),
      ],
      false,
    );
    const dash = st.dash ? ` stroke-dasharray="${st.dash}"` : '';
    out.push(
      `<path d="${d}" fill="none" stroke="${st.color}" stroke-width="1" stroke-linejoin="round" stroke-linecap="round"${dash}/>`,
    );
  }
  const markers = entries.map((e) => ({ e, at: proj.p([e.location.lon, e.location.lat]) }));
  const placed: Pt[] = [];
  for (const { e, at } of markers) {
    if (placed.some((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) < 3.2)) continue;
    placed.push(at);
    const d = dayOf(trip, e);
    const label = d ? String(d.day) : '';
    const r = Math.max(2.2, textW(label, 7) / 2 + 0.9);
    out.push(
      `<circle cx="${f2(at[0])}" cy="${f2(at[1])}" r="${f2(r)}" fill="${opts.accent}" stroke="${deep}" stroke-width="0.5"/>`,
      label
        ? `<text x="${f2(at[0])}" y="${f2(at[1] + 7 * PT * 0.36)}" font-size="${f2(7 * PT)}" font-weight="800" fill="${C.paper}" text-anchor="middle">${esc(label)}</text>`
        : '',
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">\n${out.join('\n')}\n</svg>`;
}

// ---------------------------------------------------------------------------------------------
// Umschlag-Rückseite (Phase 6)

export type CoverMapOptions = {
  /** Größe der Karte (mm): Rückseite samt Beschnitt bis zum Band. */
  wMm: number;
  hMm: number;
  /** Beschnitt/Einschlag (mm) oben und außen; die Route bleibt innerhalb des sicheren Bereichs. */
  bleedMm: number;
  accent: string;
  relief?: ReliefFn | null | undefined;
};

/** Ganze Route auf „Papier“, ohne Legende: Tagespunkte, Start und Ziel. */
export async function coverMapSvg(trip: TripDetail, layers: GeoLayers, opts: CoverMapOptions): Promise<string | null> {
  const { wMm: w, hMm: h, bleedMm: b, accent } = opts;
  const geo = tripLines(trip).flat();
  for (const e of trip.entries) if (e.location) geo.push([e.location.lon, e.location.lat]);
  if (geo.length < 2) return null;
  const box: Box = { x: 0, y: 0, w, h };
  const inner: Box = { x: b + 14, y: b + 12, w: w - 2 * b - 28, h: h - b - 22 };
  const proj = Projection.fit(geo, inner);
  const view = viewOf(proj, box, 6);
  const visited = new Set(
    [...trip.countries, ...trip.entries.map((e) => e.country)].map((c) => findCountry(c)?.iso).filter(Boolean),
  );
  const base = await baseMap(layers, {
    proj,
    view,
    area: box,
    visited,
    tol: 0.18,
    relief: opts.relief,
    id: 'cv',
    border: 0.22,
  });
  const out: string[] = [...base.svg, ...routeSvg(trip, proj, accent, 1.15)];
  for (const m of dayMarkers(trip, proj, 4)) {
    out.push(
      `<circle cx="${f2(m.at[0])}" cy="${f2(m.at[1])}" r="1.1" fill="${C.ink}" stroke="${C.paper}" stroke-width="0.45"/>`,
    );
  }
  const first = proj.p(geo[0]!);
  const last = proj.p(tripLines(trip).flat().at(-1) ?? geo.at(-1)!);
  out.push(
    `<circle cx="${f2(first[0])}" cy="${f2(first[1])}" r="2" fill="${accent}" stroke="${C.paper}" stroke-width="0.7"/>`,
    `<circle cx="${f2(last[0])}" cy="${f2(last[1])}" r="2" fill="${C.paper}" stroke="${accent}" stroke-width="0.8"/>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f2(w)}mm" height="${f2(h)}mm" viewBox="0 0 ${f2(w)} ${f2(h)}">\n${out.join('\n')}\n</svg>`;
}
