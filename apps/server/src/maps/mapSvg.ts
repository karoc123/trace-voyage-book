// Karten des Auto-Layouts als SVG (PLAN.md 7.2, Stil „Papier“): Übersichtskarte über eine ganze
// Seite (mit Beschnitt) und kleine Locator-Karten für die Tagesköpfe. Vektor statt Rasterbild: im
// PDF gestochen scharf, keine dpi-Frage. Alle Farben deckend (keine Transparenz, PLAN.md 3.2);
// Schriften werden als Daten-URL eingebettet, weil ein SVG in `<img>` keine fremden Dateien lädt.

import {
  displayEntryTitle,
  entryDay,
  entryDistanceKm,
  findCountry,
  formatNumber,
  tripCountriesDe,
  tripDayCount,
  type TripDetail,
} from '@tvb/core';
import { THEME_TOKENS } from '@tvb/render/tokens';
import type { GeoFeature, GeoLayers } from './naturalEarth.ts';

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
};

type Marker = { at: Pt; label: string };

function dayLabel(days: number[]): string {
  const d = [...new Set(days)].sort((a, b) => a - b);
  if (d.length === 1) return String(d[0]);
  const consecutive = d.every((x, i) => i === 0 || x === d[i - 1]! + 1);
  if (consecutive) return `${d[0]}–${d.at(-1)}`;
  return d.length === 2 ? `${d[0]}·${d[1]}` : `${d[0]}…${d.at(-1)}`;
}

/** Tagesmarker; nahe beieinanderliegende Orte werden zusammengefasst („3–4“). */
function dayMarkers(trip: TripDetail, proj: Projection, minDist: number): Marker[] {
  const groups: { at: Pt; days: number[] }[] = [];
  for (const e of trip.entries) {
    if (!e.location) continue;
    const d = entryDay(trip, e);
    const at = proj.p([e.location.lon, e.location.lat]);
    const days = d ? Array.from({ length: d.lastDay - d.day + 1 }, (_, i) => d.day + i) : [];
    const near = groups.find((g) => Math.hypot(g.at[0] - at[0], g.at[1] - at[1]) < minDist);
    if (near) near.days.push(...days);
    else groups.push({ at, days });
  }
  return groups.filter((g) => g.days.length > 0).map((g) => ({ at: g.at, label: dayLabel(g.days) }));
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
export function overviewMapSpread(
  trip: TripDetail,
  layers: GeoLayers,
  opts: SpreadOptions,
): { left: string; right: string } {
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

  // Legende: eine Zeile je Eintrag
  const legendRows = trip.entries
    .map((e) => {
      const d = entryDay(trip, e);
      const km = entryDistanceKm(trip, e);
      return {
        label: d ? dayLabel(Array.from({ length: d.lastDay - d.day + 1 }, (_, i) => d.day + i)) : '',
        title: plain(displayEntryTitle(e.title)),
        km: km !== undefined && km >= 1 ? `${formatNumber(km)} km` : '',
      };
    })
    .filter((r) => r.label && r.title)
    .slice(0, 24);
  const blockOf = (k: number) => ({ k, w: 84 * k, h: (44 + legendRows.length * 6.2 + 12) * k });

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
  // Legende so groß wie möglich: steht die Route auf einer Seite, trägt die Legende die andere.
  type Choice = {
    proj: Projection;
    blockAt: { x: number; y: number };
    block: ReturnType<typeof blockOf>;
    score: number;
  };
  let best: Choice | null = null;
  for (const k of [1.45, 1.25, 1]) {
    const block = blockOf(k);
    if (block.h > leftSafe.h) continue;
    const blockSpots = spotsOf(block);
    for (const area of [rightSafe, leftSafe, fullSafe]) {
      const proj = Projection.fit(geo, inset(area));
      const pts = geo.map((g) => proj.p(g));
      const markers = dayMarkers(trip, proj, 6);
      const inGutter = markers.filter((m) => m.at[0] > gutter.x0 - 3 && m.at[0] < gutter.x1 + 3).length;
      for (const c of blockSpots) {
        const r: Rect = { x0: c.x - 5, y0: c.y - 5, x1: c.x + block.w + 5, y1: c.y + block.h + 5 };
        if (pts.some((p) => p[0] > r.x0 && p[0] < r.x1 && p[1] > r.y0 && p[1] < r.y1)) continue;
        const score = proj.scale * (1 - 0.15 * inGutter);
        if (!best || score > best.score + 1e-9) best = { proj, blockAt: c, block, score };
      }
    }
  }
  if (!best) {
    // Notfall: Route auf die rechte Seite, Legende links oben
    const block = blockOf(1);
    best = { proj: Projection.fit(geo, inset(rightSafe)), blockAt: spotsOf(block)[0]!, block, score: 0 };
  }
  const block = best.block;
  const k = block.k;
  const proj = best.proj;
  const view = viewOf(proj, { x: 0, y: 0, w: W, h: H }, 6);
  const tol = 0.18;
  const visited = new Set(
    [...trip.countries, ...trip.entries.map((e) => e.country)].map((c) => findCountry(c)?.iso).filter(Boolean),
  );

  const out: string[] = [];
  out.push(`<rect x="-1" y="-1" width="${W + 2}" height="${H + 2}" fill="${C['map-water']}"/>`);
  const countries = layers.countries.filter((f) => polygons(f).some((p) => p[0] && intersects(ringBox(p[0]), view)));
  for (const f of countries) {
    const d = areaPath(f, proj, view, tol);
    if (!d) continue;
    const fill = visited.has(iso2(f)) ? C['map-land'] : C['map-land-2'];
    out.push(
      `<path d="${d}" fill="${fill}" stroke="${C['map-border']}" stroke-width="0.22" stroke-linejoin="round" fill-rule="evenodd"/>`,
    );
  }
  for (const f of layers.lakes) {
    if (Number(f.properties?.scalerank ?? 10) > 6) continue;
    const d = areaPath(f, proj, view, tol);
    if (d) out.push(`<path d="${d}" fill="${C['map-water']}" stroke="${C['map-water-deep']}" stroke-width="0.15"/>`);
  }
  for (const f of layers.rivers) {
    if (Number(f.properties?.scalerank ?? 10) > 6 || f.properties?.featurecla === 'Lake Centerline') continue;
    const d = linePath(f, proj, view, tol);
    if (d)
      out.push(
        `<path d="${d}" fill="none" stroke="${C['map-water-deep']}" stroke-width="0.3" stroke-linecap="round"/>`,
      );
  }

  // Route mit weißer Kontur
  const routeD = pathD(
    routeLines.map((l) =>
      simplify(
        l.map((p) => proj.p(p)),
        0.25,
      ),
    ),
    false,
  );
  const line = THEME_TOKENS.line as Record<string, string>;
  const casing = parseFloat(line['route-casing'] ?? '2.1');
  const width = parseFloat(line.route ?? '1.1');
  out.push(
    `<path d="${routeD}" fill="none" stroke="${C.paper}" stroke-width="${casing}" stroke-linejoin="round" stroke-linecap="round"/>`,
    `<path d="${routeD}" fill="none" stroke="${accent}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"/>`,
  );

  const { x: bx, y: by } = best.blockAt;
  const taken: Rect[] = [gutter, { x0: bx - 3, y0: by - 3, x1: bx + block.w + 3, y1: by + block.h + 3 }];
  const markerSvg: string[] = [];
  for (const m of dayMarkers(trip, proj, 6)) {
    const size = 8.2 * PT;
    const r = Math.max(2.6, textW(m.label, 8.2) / 2 + 1.1);
    taken.push({ x0: m.at[0] - r - 1, y0: m.at[1] - r - 1, x1: m.at[0] + r + 1, y1: m.at[1] + r + 1 });
    markerSvg.push(
      `<circle cx="${f2(m.at[0])}" cy="${f2(m.at[1])}" r="${f2(r)}" fill="${C.ink}" stroke="${C.paper}" stroke-width="0.6"/>`,
      `<text x="${f2(m.at[0])}" y="${f2(m.at[1] + size * 0.36)}" font-size="${f2(size)}" font-weight="800" fill="${C.paper}" text-anchor="middle">${esc(m.label)}</text>`,
    );
  }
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
  legendRows.forEach((row, i) => {
    const y = by + (39 + i * 6.2) * k;
    const r = Math.max(2.1, textW(row.label, 6.6) / 2 + 0.9) * k;
    const kmW = row.km ? textW(row.km, 7 * k) + 3 * k : 0;
    out.push(
      `<circle cx="${f2(bx + 8.1 * k)}" cy="${f2(y)}" r="${f2(r)}" fill="${C.ink}"/>`,
      `<text x="${f2(bx + 8.1 * k)}" y="${f2(y + 0.85 * k)}" font-size="${f2(6.6 * PT * k)}" font-weight="800" fill="${C.paper}" text-anchor="middle">${esc(row.label)}</text>`,
      `<text x="${f2(bx + 8.1 * k + r + 2.4 * k)}" y="${f2(y + 1 * k)}" font-size="${f2(7.6 * PT * k)}" font-weight="600" fill="${C.ink}">${esc(clip(row.title, 7.6 * k, inner - 6.6 * k - r - kmW))}</text>`,
    );
    if (row.km) {
      out.push(
        `<text x="${f2(bx + 6 * k + inner)}" y="${f2(y + 1 * k)}" font-size="${f2(7 * PT * k)}" fill="${C.muted}" text-anchor="end">${esc(row.km)}</text>`,
      );
    }
  });
  const bar = nice(proj.kmPerMm * 30);
  const barMm = bar / proj.kmPerMm;
  const sy = by + block.h - 7 * k;
  out.push(
    `<path d="M${f2(bx + 6 * k)} ${f2(sy)}h${f2(barMm)}" stroke="${C.ink}" stroke-width="0.5"/>`,
    `<path d="M${f2(bx + 6 * k)} ${f2(sy - 1.2 * k)}v${f2(2.4 * k)}M${f2(bx + 6 * k + barMm)} ${f2(sy - 1.2 * k)}v${f2(2.4 * k)}" stroke="${C.ink}" stroke-width="0.3"/>`,
    `<text x="${f2(bx + 8 * k + barMm)}" y="${f2(sy + 1.1 * k)}" font-size="${f2(6.4 * PT * k)}" fill="${C.muted}">${bar} km</text>`,
    `<text x="${f2(bx + 6 * k + inner)}" y="${f2(sy + 1.1 * k)}" font-size="${f2(5.8 * PT * k)}" fill="${C.muted}" text-anchor="end">Natural Earth</text>`,
  );

  const body = out.join('\n');
  const style = opts.fontCss ? `<style>${opts.fontCss}</style>` : '';
  const doc = (x0: number) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f2(W / 2)}mm" height="${f2(H)}mm" viewBox="${f2(x0)} 0 ${f2(W / 2)} ${f2(H)}">${style}\n${body}\n</svg>`;
  return { left: doc(0), right: doc(W / 2) };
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
