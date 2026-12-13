// Mosaik-Engine für Bildseiten (Vorstufe des Auto-Layouts, PLAN.md 5).
//
// Statt fester Raster werden alle „Guillotine“-Aufteilungen einer Fläche für eine geordnete
// Bildfolge aufgezählt: Jeder Knoten teilt seine Fläche entweder in eine Zeile (nebeneinander) oder
// eine Spalte (übereinander), die Kinder wechseln die Richtung. Jeder Teilbaum hat eine natürliche
// Breite `p·H + q` bei Höhe H (Bildseitenverhältnisse plus Stege), daraus ergeben sich Rahmen, die
// den Seitenverhältnissen der Bilder möglichst nahekommen. Hochformate bekommen so schmale, hohe
// Rahmen statt quer beschnitten zu werden.
//
// Bewertung (kleiner = besser): Beschnittverlust (flächengewichtet und schlimmster Einzelwert),
// effektive Auflösung (unter `dpiWarn` Strafe, unter `dpiBad` ausgeschlossen), zu kleine Rahmen und
// optional zu große Ähnlichkeit zur Vorseite.

import type { RectMm } from './layouts.ts';
import { MM_PER_INCH } from './units.ts';

export type MosaicImage = { width: number; height: number };

export type MosaicNode = { leaf: number } | { dir: 'row' | 'col'; children: MosaicNode[] };

export type MosaicOptions = {
  area: RectMm;
  gutterMm: number;
  dpiWarn: number;
  dpiBad: number;
  /** Rahmen mit kürzerer Seite darunter werden bestraft. */
  minSideMm?: number;
  /** Signatur der Vorseite; gleiche Aufteilung kostet etwas (Abwechslung). */
  avoidSignature?: string;
  /** Höchstens so viele Kinder je Knoten. */
  maxChildren?: number;
};

export type MosaicResult = {
  frames: RectMm[];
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

function place(
  node: MosaicNode,
  rect: RectMm,
  aspects: number[],
  g: number,
  out: RectMm[],
  nat: Map<MosaicNode, Natural> = new Map(),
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
    let x = rect.x;
    kids.forEach((c, i) => {
      const w = (avail * sizes[i]!) / total;
      place(c, { x, y: rect.y, w, h: rect.h }, aspects, g, out, nat);
      x += w + g;
    });
  } else {
    const avail = rect.h - g * (k - 1);
    const sizes = naturals.map((n) => Math.max(1e-3, (rect.w - n.q) / n.p));
    const total = sizes.reduce((a, b) => a + b, 0);
    let y = rect.y;
    kids.forEach((c, i) => {
      const h = (avail * sizes[i]!) / total;
      place(c, { x: rect.x, y, w: rect.w, h }, aspects, g, out, nat);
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

export function scoreFrames(
  images: MosaicImage[],
  frames: RectMm[],
  opts: Pick<MosaicOptions, 'dpiWarn' | 'dpiBad' | 'minSideMm' | 'area'>,
): Omit<MosaicResult, 'frames' | 'signature'> {
  const areaTotal = opts.area.w * opts.area.h;
  const minSide = opts.minSideMm ?? 32;
  let score = 0;
  let weighted = 0;
  let maxLoss = 0;
  let worstDpi = Infinity;
  images.forEach((img, i) => {
    const f = frames[i]!;
    if (f.w <= 1 || f.h <= 1) {
      score += 1000;
      return;
    }
    const frac = (f.w * f.h) / areaTotal;
    const loss = cropLoss(img, f);
    weighted += frac * loss;
    maxLoss = Math.max(maxLoss, loss);
    const dpi = coverDpi(img, f);
    worstDpi = Math.min(worstDpi, dpi);
    if (dpi < opts.dpiBad) score += 1000;
    else if (dpi < opts.dpiWarn) score += 0.6 + (2 * (opts.dpiWarn - dpi)) / opts.dpiWarn;
    const side = Math.min(f.w, f.h);
    if (side < minSide) score += (1.5 * (minSide - side)) / minSide;
    // Extrem schmale Streifen sehen auch ohne großen Verlust unruhig aus.
    const ratio = Math.max(f.w / f.h, f.h / f.w);
    if (ratio > 2.4) score += (ratio - 2.4) * 0.5;
  });
  score += weighted * 2.2;
  if (maxLoss > 0.4) score += (maxLoss - 0.4) * 5;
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

/**
 * Beste Aufteilung der Fläche für die Bilder. Bilder dürfen innerhalb der Seite nach
 * Seitenverhältnis umsortiert werden (Lesereihenfolge bleibt innerhalb gleicher Formate erhalten).
 * `frames[i]` gehört immer zu `images[i]`.
 */
export function bestMosaic(images: MosaicImage[], opts: MosaicOptions): MosaicResult | null {
  if (images.length === 0) return null;
  let best: MosaicResult | null = null;
  // Umsortieren nur bis 5 Bilder voll, darüber höchstens 8 Varianten (Laufzeit).
  const orders = aspectOrders(images).slice(0, images.length <= 5 ? 120 : 8);
  for (const order of orders) {
    const aspects = order.map((i) => images[i]!.width / images[i]!.height);
    const ordered = order.map((i) => images[i]!);
    // Kleine Strafe für Umsortieren, damit bei Gleichstand die Originalfolge gewinnt.
    const moved = order.some((v, i) => v !== i) ? 0.02 : 0;
    for (const tree of mosaicTrees(images.length, opts.maxChildren ?? 4)) {
      const placed: RectMm[] = [];
      place(tree, opts.area, aspects, opts.gutterMm, placed);
      const s = scoreFrames(ordered, placed, opts);
      const signature = treeSignature(tree);
      const score = s.score + moved + (signature === opts.avoidSignature && images.length > 1 ? 0.08 : 0);
      if (!best || score < best.score) {
        const frames: RectMm[] = [];
        order.forEach((orig, pos) => (frames[orig] = placed[pos]!));
        best = { frames, signature, ...s, score };
      }
    }
  }
  return best;
}
