// Mosaik-Engine für Bildseiten (Vorstufe des Auto-Layouts, PLAN.md 5).
//
// Statt fester Raster werden alle „Guillotine“-Aufteilungen einer Fläche für eine geordnete
// Bildfolge aufgezählt: Jeder Knoten teilt seine Fläche entweder in eine Zeile (nebeneinander) oder
// eine Spalte (übereinander), die Kinder wechseln die Richtung. Jeder Teilbaum hat eine natürliche
// Breite `p·H + q` bei Höhe H (Bildseitenverhältnisse plus Stege), daraus ergeben sich Rahmen, die
// den Seitenverhältnissen der Bilder möglichst nahekommen. Hochformate bekommen so schmale, hohe
// Rahmen statt quer beschnitten zu werden.
//
// Phase 3: Die Teilungen werden auf ein 12er-Raster der Fläche gelegt (Rasterlinien inklusive
// Steg), so stehen Bildkanten seitenübergreifend auf denselben Linien.
//
// Bewertung (kleiner = besser, siehe `scoreFrames`): Beschnittverlust (flächengewichtet, schlimmster
// Einzelwert, harte Strafe für extreme Ausschnitte), Fokuspunkt nahe am Ausschnittrand, effektive
// Auflösung (unter `dpiWarn` Strafe, unter `dpiBad` ausgeschlossen), zu schmale oder zu kleine
// Rahmen, Hauptbild nicht im größten Rahmen, gleiche Aufteilung wie Vor- oder Nachbarseite.

import type { RectMm } from './layouts.ts';
import { MM_PER_INCH } from './units.ts';

export type MosaicImage = {
  width: number;
  height: number;
  /** Bildwichtigster Punkt (0..1); Standard Bildmitte. */
  focal?: { x: number; y: number } | undefined;
  /** Hauptbild: soll im größten Rahmen liegen. */
  hero?: boolean | undefined;
};

export type MosaicNode = { leaf: number } | { dir: 'row' | 'col'; children: MosaicNode[] };

export type MosaicOptions = {
  area: RectMm;
  gutterMm: number;
  dpiWarn: number;
  dpiBad: number;
  /** Rahmen mit kürzerer Seite darunter werden bestraft. */
  minSideMm?: number;
  /** Signaturen der Vor- und Nachbarseite; gleiche Aufteilung kostet etwas (Abwechslung). */
  avoidSignatures?: readonly string[];
  /** Rastereinheiten je Achse (Standard 12, 0 = frei). */
  grid?: number;
  /** Jeder Rahmen soll mindestens `minAreaShare / n` der Fläche haben (Standard 0,45). */
  minAreaShare?: number;
  /** Höchstens so viele Kinder je Knoten. */
  maxChildren?: number;
};

export type MosaicResult = {
  frames: RectMm[];
  /** Lage der Bilder (Indizes in `images`) in Reihenfolge der Aufteilung. */
  order: number[];
  score: number;
  signature: string;
  worstDpi: number;
  /** Flächengewichteter Beschnittverlust 0..1. */
  cropLoss: number;
  maxCropLoss: number;
};

type Natural = { p: number; q: number };

const memo = new Map<string, MosaicNode[]>();

/** Alle Zerlegungen von n in k ≥ 2 zusammenhängende, nichtleere Teile (als Teilgrößen). */
function compositions(n: number, maxParts: number): number[][] {
  const out: number[][] = [];
  const rec = (rest: number, acc: number[]) => {
    if (rest === 0) {
      if (acc.length >= 2) out.push(acc);
      return;
    }
    if (acc.length >= maxParts) return;
    for (let s = 1; s <= rest; s++) rec(rest - s, [...acc, s]);
  };
  rec(n, []);
  return out;
}

function product<T>(lists: T[][]): T[][] {
  return lists.reduce<T[][]>((acc, list) => acc.flatMap((a) => list.map((x) => [...a, x])), [[]]);
}

/** Alle Guillotine-Bäume über die Bilder `start..start+n-1`, Wurzel in Richtung `dir`. */
function treesDir(start: number, n: number, dir: 'row' | 'col', maxChildren: number): MosaicNode[] {
  if (n === 1) return [{ leaf: start }];
  const key = `${start}:${n}:${dir}:${maxChildren}`;
  const cached = memo.get(key);
  if (cached) return cached;
  const other = dir === 'row' ? 'col' : 'row';
  const result: MosaicNode[] = [];
  for (const parts of compositions(n, maxChildren)) {
    let s = start;
    const options = parts.map((size) => {
      const opts = treesDir(s, size, other, maxChildren);
      s += size;
      return opts;
    });
    for (const children of product(options)) result.push({ dir, children });
  }
  memo.set(key, result);
  return result;
}

export function mosaicTrees(n: number, maxChildren = 4): MosaicNode[] {
  if (n < 1) return [];
  if (n === 1) return [{ leaf: 0 }];
  return [...treesDir(0, n, 'row', maxChildren), ...treesDir(0, n, 'col', maxChildren)];
}

function natural(node: MosaicNode, aspects: number[], g: number): Natural {
  if ('leaf' in node) return { p: aspects[node.leaf]!, q: 0 };
  const kids = node.children.map((c) => natural(c, aspects, g));
  const k = kids.length;
  if (node.dir === 'row') {
    return { p: kids.reduce((s, c) => s + c.p, 0), q: kids.reduce((s, c) => s + c.q, 0) + g * (k - 1) };
  }
  const inv = kids.reduce((s, c) => s + 1 / c.p, 0);
  const p = 1 / inv;
  return { p, q: (kids.reduce((s, c) => s + c.q / c.p, 0) - g * (k - 1)) * p };
}

type Snap = { x: { origin: number; unit: number }; y: { origin: number; unit: number } } | null;

/**
 * Legt die Grenzen zwischen Kindern auf Rasterlinien: Ein Kind beginnt bei `origin + k·unit` und
 * endet einen Steg vor der nächsten Linie. Jedes Kind behält mindestens eine Einheit.
 */
function snapSizes(start: number, avail: number, sizes: number[], g: number, axis: { origin: number; unit: number }) {
  const k = sizes.length;
  const end = start + avail + g * (k - 1);
  const first = Math.round((start - axis.origin) / axis.unit);
  const last = Math.round((end + g - axis.origin) / axis.unit);
  if (last - first < k) return null;
  const total = sizes.reduce((a, b) => a + b, 0);
  const out: number[] = [];
  let pos = start;
  let unitPos = first;
  let acc = 0;
  for (let i = 0; i < k - 1; i++) {
    acc += sizes[i]!;
    const ideal = start + (avail * acc) / total + g * (i + 1);
    let u = Math.round((ideal - axis.origin) / axis.unit);
    u = Math.max(unitPos + 1, Math.min(last - (k - 1 - i), u));
    const next = axis.origin + u * axis.unit;
    out.push(next - g - pos);
    pos = next;
    unitPos = u;
  }
  out.push(end - pos);
  return out.every((s) => s > 0) ? out : null;
}

function place(
  node: MosaicNode,
  rect: RectMm,
  aspects: number[],
  g: number,
  out: RectMm[],
  nat: Map<MosaicNode, Natural> = new Map(),
  snap: Snap = null,
): void {
  if ('leaf' in node) {
    out[node.leaf] = rect;
    return;
  }
  const kids = node.children;
  const k = kids.length;
  const naturals = kids.map((c) => {
    let n = nat.get(c);
    if (!n) {
      n = natural(c, aspects, g);
      nat.set(c, n);
    }
    return n;
  });
  if (node.dir === 'row') {
    const avail = rect.w - g * (k - 1);
    const sizes = naturals.map((n) => Math.max(1e-3, n.p * rect.h + n.q));
    const total = sizes.reduce((a, b) => a + b, 0);
    const widths = (snap && snapSizes(rect.x, avail, sizes, g, snap.x)) || sizes.map((s) => (avail * s) / total);
    let x = rect.x;
    kids.forEach((c, i) => {
      const w = widths[i]!;
      place(c, { x, y: rect.y, w, h: rect.h }, aspects, g, out, nat, snap);
      x += w + g;
    });
  } else {
    const avail = rect.h - g * (k - 1);
    const sizes = naturals.map((n) => Math.max(1e-3, (rect.w - n.q) / n.p));
    const total = sizes.reduce((a, b) => a + b, 0);
    const heights = (snap && snapSizes(rect.y, avail, sizes, g, snap.y)) || sizes.map((s) => (avail * s) / total);
    let y = rect.y;
    kids.forEach((c, i) => {
      const h = heights[i]!;
      place(c, { x: rect.x, y, w: rect.w, h }, aspects, g, out, nat, snap);
      y += h + g;
    });
  }
}

export function treeSignature(node: MosaicNode): string {
  if ('leaf' in node) return 'i';
  return `${node.dir === 'row' ? 'R' : 'C'}(${node.children.map(treeSignature).join(',')})`;
}

/** Effektive Auflösung eines Bildes, das einen Rahmen „cover“ füllt. */
export function coverDpi(image: MosaicImage, frame: { w: number; h: number }): number {
  const scale = Math.max(frame.w / image.width, frame.h / image.height);
  return MM_PER_INCH / scale;
}

/** Anteil des Bildes, der beim Füllen des Rahmens weggeschnitten wird (0..1). */
export function cropLoss(image: MosaicImage, frame: { w: number; h: number }): number {
  const r = frame.w / frame.h / (image.width / image.height);
  return 1 - Math.min(r, 1 / r);
}

/**
 * Wie nah der Fokuspunkt am Rand des sichtbaren Ausschnitts liegt (0 = am Rand, 0,5 = mittig),
 * je Achse; 0,5 auf Achsen ohne Beschnitt. Gleiche Rechnung wie `fitImage`.
 */
export function focalMargin(image: MosaicImage, frame: { w: number; h: number }): { x: number; y: number } {
  const s = Math.max(frame.w / image.width, frame.h / image.height);
  const axis = (visible: number, f: number) => {
    if (visible >= 0.999) return 0.5;
    const start = Math.min(1 - visible, Math.max(0, f - visible / 2));
    return Math.max(0, Math.min(f - start, start + visible - f)) / visible;
  };
  return {
    x: axis(frame.w / (s * image.width), image.focal?.x ?? 0.5),
    y: axis(frame.h / (s * image.height), image.focal?.y ?? 0.5),
  };
}

export type ScoreOptions = Pick<MosaicOptions, 'dpiWarn' | 'dpiBad' | 'minSideMm' | 'area' | 'minAreaShare'>;

export function scoreFrames(
  images: MosaicImage[],
  frames: RectMm[],
  opts: ScoreOptions,
): Omit<MosaicResult, 'frames' | 'signature' | 'order'> {
  const areaTotal = opts.area.w * opts.area.h;
  const minSide = opts.minSideMm ?? 32;
  const minShare = (opts.minAreaShare ?? 0.45) / images.length;
  let score = 0;
  let weighted = 0;
  let maxLoss = 0;
  let worstDpi = Infinity;
  let maxFrac = 0;
  let heroFrac = -1;
  images.forEach((img, i) => {
    const f = frames[i]!;
    if (f.w <= 1 || f.h <= 1) {
      score += 1000;
      return;
    }
    const frac = (f.w * f.h) / areaTotal;
    maxFrac = Math.max(maxFrac, frac);
    if (img.hero) heroFrac = frac;
    const loss = cropLoss(img, f);
    weighted += frac * loss;
    maxLoss = Math.max(maxLoss, loss);
    // Extreme Ausschnitte (schmale Streifen aus Hoch- oder Querformaten) schneiden Motive an.
    if (loss > 0.3) score += (loss - 0.3) * 3;
    // Fokuspunkt soll im Ausschnitt bleiben, nicht am Rand.
    const m = focalMargin(img, f);
    const edge = Math.min(m.x, m.y);
    if (edge < 0.22) score += (0.22 - edge) * 3 * Math.min(1, loss * 4);
    const dpi = coverDpi(img, f);
    worstDpi = Math.min(worstDpi, dpi);
    if (dpi < opts.dpiBad) score += 1000;
    else if (dpi < opts.dpiWarn) score += 0.6 + (2 * (opts.dpiWarn - dpi)) / opts.dpiWarn;
    const side = Math.min(f.w, f.h);
    if (side < minSide) score += (3 * (minSide - side)) / minSide;
    if (images.length > 1 && frac < minShare) score += (2 * (minShare - frac)) / minShare;
    // Extrem schmale Streifen sehen auch ohne großen Verlust unruhig aus.
    const ratio = Math.max(f.w / f.h, f.h / f.w);
    if (ratio > 2.2) score += (ratio - 2.2) * 0.8;
  });
  score += weighted * 2.2;
  if (maxLoss > 0.4) score += (maxLoss - 0.4) * 5;
  // Hauptbild im größten Rahmen
  if (heroFrac >= 0 && images.length > 1) {
    if (heroFrac < maxFrac * 0.97) score += 0.5 + (1 - heroFrac / maxFrac);
    if (images.length >= 3 && heroFrac < 0.3) score += (0.3 - heroFrac) * 2;
  }
  return { score, worstDpi, cropLoss: weighted, maxCropLoss: maxLoss };
}
/**
 * Reihenfolgen, die sich in der Folge der Seitenverhältnisse unterscheiden. Bilder gleichen
 * Verhältnisses behalten ihre ursprüngliche Reihenfolge; Rückgabe sind Indexfolgen.
 */
function aspectOrders(images: MosaicImage[]): number[][] {
  const classOf = images.map((i) => (i.width / i.height).toFixed(2));
  const seen = new Set<string>();
  const out: number[][] = [];
  const rec = (rest: number[], acc: number[]) => {
    if (rest.length === 0) {
      const key = acc.map((i) => classOf[i]).join('|');
      if (!seen.has(key)) {
        seen.add(key);
        out.push(acc);
      }
      return;
    }
    const usedClasses = new Set<string>();
    for (let k = 0; k < rest.length; k++) {
      const c = classOf[rest[k]!]!;
      if (usedClasses.has(c)) continue; // jeweils das erste Bild einer Klasse nehmen
      usedClasses.add(c);
      rec([...rest.slice(0, k), ...rest.slice(k + 1)], [...acc, rest[k]!]);
    }
  };
  rec(
    images.map((_, i) => i),
    [],
  );
  return out;
}

function gridSnap(opts: MosaicOptions): Snap {
  const n = opts.grid ?? 12;
  if (n <= 0) return null;
  const g = opts.gutterMm;
  return {
    x: { origin: opts.area.x, unit: (opts.area.w + g) / n },
    y: { origin: opts.area.y, unit: (opts.area.h + g) / n },
  };
}

/**
 * Rangliste der Aufteilungen (beste zuerst), je Baumstruktur höchstens ein Eintrag. Bilder dürfen
 * innerhalb der Seite nach Seitenverhältnis umsortiert werden (Lesereihenfolge bleibt innerhalb
 * gleicher Formate erhalten). `frames[i]` gehört immer zu `images[i]`.
 */
export function rankMosaics(images: MosaicImage[], opts: MosaicOptions, limit = 8): MosaicResult[] {
  if (images.length === 0) return [];
  const bySignature = new Map<string, MosaicResult>();
  const snap = gridSnap(opts);
  const avoid = new Set(opts.avoidSignatures ?? []);
  // Umsortieren nur bis 5 Bilder voll, darüber höchstens 8 Varianten (Laufzeit).
  const orders = aspectOrders(images).slice(0, images.length <= 5 ? 120 : 8);
  for (const order of orders) {
    const aspects = order.map((i) => images[i]!.width / images[i]!.height);
    const ordered = order.map((i) => images[i]!);
    // Kleine Strafe für Umsortieren, damit bei Gleichstand die Originalfolge gewinnt.
    const moved = order.some((v, i) => v !== i) ? 0.02 : 0;
    for (const tree of mosaicTrees(images.length, opts.maxChildren ?? 4)) {
      const placed: RectMm[] = [];
      place(tree, opts.area, aspects, opts.gutterMm, placed, new Map(), snap);
      const s = scoreFrames(ordered, placed, opts);
      const signature = treeSignature(tree);
      const score = s.score + moved + (avoid.has(signature) && images.length > 1 ? 0.12 : 0);
      const prev = bySignature.get(signature);
      if (!prev || score < prev.score) {
        const frames: RectMm[] = [];
        order.forEach((orig, pos) => (frames[orig] = placed[pos]!));
        bySignature.set(signature, { frames, order, signature, ...s, score });
      }
    }
  }
  return [...bySignature.values()].sort((a, b) => a.score - b.score).slice(0, limit);
}

/** Beste Aufteilung der Fläche für die Bilder (Platz 1 von `rankMosaics`). */
export function bestMosaic(images: MosaicImage[], opts: MosaicOptions): MosaicResult | null {
  return rankMosaics(images, opts, 1)[0] ?? null;
}
