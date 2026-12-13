// Regelbasiertes Auto-Layout, Vorstufe zu Phase 3 (PLAN.md 5).
//
// Ablauf:
//   1. Gerüst: Titelseite, „Reise in Zahlen“, Übersichtskarte (wenn vorhanden), Einträge, Schluss.
//   2. Seitenbudget: Gesamtseiten = max(Mindestseiten, auf 4 aufgerundete natürliche Seitenzahl).
//      Die Seiten für Einträge werden per Rucksack-DP so auf die Einträge verteilt, dass die Summe
//      der Seitenkosten minimal wird (Einträge mit vielen Bildern bekommen mehr Seiten).
//   3. Je Eintrag: Tagesauftakt (Tageskopf, Text, Mosaik darunter randabfallend), danach
//      Bildseiten. Eine DP teilt die Bildfolge in zusammenhängende Gruppen, je Gruppe sucht die
//      Mosaik-Engine die beste Aufteilung (Beschnitt, dpi, Mindestgröße).
//   4. Abwechslung: linke Seiten werden gespiegelt, gleiche Aufteilungen hintereinander kosten extra.
//
// Noch nicht enthalten (Phase 3): gemessene Texthöhe statt Schätzung, Kapitel, Panoramen über die
// Doppelseite, Gewichte compact/generous, Heldenbild-Wahl, Neu-Generieren mit `manual`-Seiten.

import { createBook, type Book, type Frame, type Page, type Slot } from './book.ts';
import { getFormat, pageSide, pageSizeMm, type FormatId, type FormatPreset } from './formats.ts';
import { contentBoxMm, type RectMm, type Side } from './layouts.ts';
import { bestMosaic, coverDpi, cropLoss, type MosaicResult } from './mosaic.ts';
import { tripMediaKey } from './placements.ts';
import { inlinesToText, type TextBlock } from './text.ts';
import { blockLength, splitTextParts } from './textParts.ts';
import type { MediaItem, TripDetail, TripEntry } from './trip.ts';

export type AutoBookAssets = {
  /**
   * Übersichtskarte als Doppelseite (Dateinamen unter `books/<id>/assets/`): linke und rechte
   * Seite, jeweils randabfallend inklusive Beschnitt.
   */
  map?: { left: string; right: string };
  /** Ortsmarke je Eintrag (Dateiname), erscheint im Tageskopf. */
  locators?: Record<string, string>;
};

export type AutoBookInput = {
  id: string;
  trip: TripDetail;
  formatId?: FormatId;
  now?: Date;
  assets?: AutoBookAssets;
  subtitle?: string;
};

/** Typografische Kennwerte für die Textschätzung (Brottext 9,5 pt, Zeilenabstand 1,45). */
export const AUTO_TEXT = {
  lineMm: 9.5 * 1.45 * (25.4 / 72),
  /** Mittlere Zeichenbreite Figtree 9,5 pt in mm (konservativ). */
  charMm: 1.78,
  paragraphGapMm: 0.55 * 9.5 * (25.4 / 72),
  columnGapMm: 6,
} as const;

/** Höhe des Tageskopfs in mm (Fortschrittslinie, Tag, Kicker, Titel, Metazeile). */
export const DAY_HEADER_MM = 40;
const GUTTER_MM = 2;
/** Unter dieser Höhe bekommt der Tagesauftakt kein Mosaik mehr. */
const MIN_OPENER_MOSAIC_MM = 72;
const OPENER_MAX_IMAGES = 4;
const PAGE_MAX_IMAGES = 6;

type Img = MediaItem & { key: string };

function imageSlot(key: string): Slot {
  return { type: 'image', media: key, zoom: 1, offset: { x: 0, y: 0 } };
}

const round = (n: number) => Math.round(n * 100) / 100;
const frame = (r: RectMm, columns?: 1 | 2): Frame => ({
  x: round(r.x),
  y: round(r.y),
  w: round(r.w),
  h: round(r.h),
  ...(columns ? { columns } : {}),
});

/** Geschätzte Satzhöhe in mm für Blöcke in `columns` Spalten der Breite `columnMm`. */
export function estimateTextHeightMm(blocks: TextBlock[], columnMm: number, columns: 1 | 2): number {
  const perLine = Math.max(10, Math.floor(columnMm / AUTO_TEXT.charMm));
  let lines = 0;
  let gaps = 0;
  for (const b of blocks) {
    if (b.type === 'list') {
      for (const item of b.items) lines += Math.ceil((inlinesToText(item).length * 1.05) / (perLine - 3));
    } else {
      lines += Math.max(1, Math.ceil((blockLength(b) * 1.05) / perLine));
    }
    gaps++;
  }
  const height = lines * AUTO_TEXT.lineMm + Math.max(0, gaps - 1) * AUTO_TEXT.paragraphGapMm;
  if (columns === 1) return height;
  return height / 2 + AUTO_TEXT.lineMm; // Spaltenausgleich
}

/** Zeichenbudget eines Textrahmens (konservativ, für `splitTextParts`). */
export function textBudgetChars(heightMm: number, columnMm: number, columns: 1 | 2): number {
  const lines = Math.floor(heightMm / AUTO_TEXT.lineMm) - 1;
  const perLine = Math.floor(columnMm / AUTO_TEXT.charMm);
  return Math.max(200, Math.floor(lines * columns * perLine * 0.82));
}

function columnWidth(box: RectMm, columns: 1 | 2): number {
  return columns === 1 ? box.w : (box.w - AUTO_TEXT.columnGapMm) / 2;
}

// ---------------------------------------------------------------------------------------------
// Tagesauftakt

type OpenerPlan = {
  /** Textabschnitte: [0] auf dem Auftakt, weitere auf Textseiten. */
  budgets: number[];
  parts: number;
  /** Textrahmenhöhe auf dem Auftakt. */
  textHeightMm: number;
  /** Höhe vom oberen Beschnittrand bis zur Oberkante des Mosaiks, oder null (kein Mosaik). */
  mosaicTop: number | null;
};

function planOpener(format: FormatPreset, blocks: TextBlock[]): OpenerPlan {
  const box = contentBoxMm(format, 'right');
  const page = pageSizeMm(format);
  const col = columnWidth(box, 2);
  const textTop = box.y + DAY_HEADER_MM + 3;
  const textMax = box.y + box.h - textTop;
  const hasText = blocks.length > 0;
  const est = hasText ? estimateTextHeightMm(blocks, col, 2) : 0;
  const withImagesMax = page.h - textTop - 6 - MIN_OPENER_MOSAIC_MM;
  if (est <= withImagesMax) {
    const textHeightMm = hasText ? Math.ceil(est + AUTO_TEXT.lineMm) : 0;
    const mosaicTop = hasText ? textTop + textHeightMm + 6 : textTop;
    return { budgets: [1e9], parts: 1, textHeightMm, mosaicTop };
  }
  // Langer Text: Auftakt nur mit Text, weitere Abschnitte auf zweispaltigen Textseiten.
  const budgets = [textBudgetChars(textMax, col, 2), textBudgetChars(box.h, col, 2)];
  const parts = splitTextParts(blocks, budgets).length;
  return { budgets, parts, textHeightMm: textMax, mosaicTop: null };
}

// ---------------------------------------------------------------------------------------------
// Bildgruppen

type Group = { kind: 'opener' | 'photo'; images: Img[]; result: MosaicResult | null; inset: boolean };

function areaFor(format: FormatPreset, kind: 'opener' | 'photo', mosaicTop: number | null): RectMm | null {
  const page = pageSizeMm(format);
  if (kind === 'photo') return { x: 0, y: 0, w: page.w, h: page.h };
  if (mosaicTop === null) return null;
  return { x: 0, y: mosaicTop, w: page.w, h: page.h - mosaicTop };
}

/** Einzelbild mit Rand (ohne Beschnitt) im Satzspiegel, wenn randabfallend zu viel verloren ginge. */
function insetSingle(format: FormatPreset, img: Img): { rect: RectMm; score: number } {
  const page = pageSizeMm(format);
  const margin = format.bleedMm + 14;
  const avail = { w: page.w - 2 * margin, h: page.h - 2 * margin };
  const aspect = img.width / img.height;
  let w = avail.w;
  let h = w / aspect;
  if (h > avail.h) {
    h = avail.h;
    w = h * aspect;
  }
  const rect = { x: (page.w - w) / 2, y: (page.h - h) / 2, w, h };
  const white = 1 - (w * h) / (page.w * page.h);
  const dpi = coverDpi(img, rect);
  let score = white * 2;
  if (dpi < format.dpiBad) score += 1000;
  else if (dpi < format.dpiWarn) score += 0.6 + (2 * (format.dpiWarn - dpi)) / format.dpiWarn;
  return { rect, score };
}

const COUNT_PENALTY: Record<number, number> = { 1: 0.35, 2: 0.08, 3: 0, 4: 0, 5: 0.08, 6: 0.22 };

function groupCost(format: FormatPreset, kind: 'opener' | 'photo', images: Img[], area: RectMm, avoid?: string) {
  const result = bestMosaic(images, {
    area,
    gutterMm: GUTTER_MM,
    dpiWarn: format.dpiWarn,
    dpiBad: format.dpiBad,
    minSideMm: kind === 'opener' ? 30 : 36,
    ...(avoid ? { avoidSignature: avoid } : {}),
  });
  let score = (result?.score ?? 1000) + (COUNT_PENALTY[images.length] ?? 0.5);
  let inset = false;
  if (kind === 'photo' && images.length === 1) {
    // Ein Bild auf der Seite: randabfallend wie im Bildband, solange die Auflösung reicht und
    // nicht zu viel wegfällt; sonst mit Rand.
    const img = images[0]!;
    const dpi = coverDpi(img, area);
    const loss = cropLoss(img, area);
    if (dpi >= format.dpiBad && loss <= 0.3) {
      const warn = dpi < format.dpiWarn ? 0.25 + (format.dpiWarn - dpi) / format.dpiWarn : 0;
      score = 0.3 + warn + loss * 0.6 + COUNT_PENALTY[1]!;
    }
    const alt = insetSingle(format, img);
    if (alt.score + COUNT_PENALTY[1]! < score) {
      score = alt.score + COUNT_PENALTY[1]!;
      inset = true;
    }
  }
  return { result, score, inset };
}

type EntryLayout = { cost: number; groups: Group[] };

/**
 * Teilt die Bilder eines Eintrags auf den Auftakt und genau `photoPages` Bildseiten auf
 * (zusammenhängende Gruppen, minimale Summe der Seitenkosten). `null`, wenn unmöglich.
 */
function layoutEntry(
  format: FormatPreset,
  images: Img[],
  opener: OpenerPlan,
  photoPages: number,
  cache: Map<string, ReturnType<typeof groupCost>>,
): EntryLayout | null {
  const n = images.length;
  const openerArea = areaFor(format, 'opener', opener.mosaicTop);
  const photoArea = areaFor(format, 'photo', null)!;
  const cost = (kind: 'opener' | 'photo', start: number, len: number) => {
    const key = `${kind}:${start}:${len}`;
    let c = cache.get(key);
    if (!c) {
      c = groupCost(format, kind, images.slice(start, start + len), kind === 'opener' ? openerArea! : photoArea);
      cache.set(key, c);
    }
    return c;
  };

  // Auftakt-Gruppe: 0 Bilder nur ohne Mosaikfläche oder ohne Bilder.
  const openerOptions: number[] = [];
  if (!openerArea || n === 0) openerOptions.push(0);
  else for (let k = 1; k <= Math.min(OPENER_MAX_IMAGES, n); k++) openerOptions.push(k);

  let best: EntryLayout | null = null;
  for (const k0 of openerOptions) {
    const rest = n - k0;
    if (photoPages === 0 ? rest !== 0 : rest < photoPages || rest > photoPages * PAGE_MAX_IMAGES) continue;
    // f[p][i]: minimale Kosten, Bilder k0..k0+i auf p Bildseiten
    const f: number[][] = Array.from({ length: photoPages + 1 }, () => Array<number>(rest + 1).fill(Infinity));
    const from: number[][] = Array.from({ length: photoPages + 1 }, () => Array<number>(rest + 1).fill(-1));
    f[0]![0] = 0;
    for (let p = 1; p <= photoPages; p++) {
      for (let i = 1; i <= rest; i++) {
        for (let len = 1; len <= Math.min(PAGE_MAX_IMAGES, i); len++) {
          const prev = f[p - 1]![i - len]!;
          if (prev === Infinity) continue;
          const c = prev + cost('photo', k0 + i - len, len).score;
          if (c < f[p]![i]!) {
            f[p]![i] = c;
            from[p]![i] = len;
          }
        }
      }
    }
    const photoCost = f[photoPages]![rest]!;
    if (photoCost === Infinity) continue;
    const openerCost = k0 > 0 ? cost('opener', 0, k0).score : openerArea ? 1.5 : 0;
    const total = openerCost + photoCost;
    if (best && total >= best.cost) continue;
    const groups: Group[] = [];
    let i = rest;
    for (let p = photoPages; p >= 1; p--) {
      const len = from[p]![i]!;
      const start = k0 + i - len;
      const c = cost('photo', start, len);
      groups.unshift({ kind: 'photo', images: images.slice(start, start + len), result: c.result, inset: c.inset });
      i -= len;
    }
    const oc = k0 > 0 ? cost('opener', 0, k0) : null;
    groups.unshift({ kind: 'opener', images: images.slice(0, k0), result: oc?.result ?? null, inset: false });
    best = { cost: total, groups };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Buch

type EntryPlan = {
  entry: TripEntry;
  images: Img[];
  opener: OpenerPlan;
  /** Feste Seiten des Eintrags: Auftakt + Textseiten. */
  basePages: number;
  /** Kosten je Anzahl Bildseiten (Index = Bildseiten); Infinity = unmöglich. */
  options: Map<number, EntryLayout>;
};

function mirror(r: RectMm, pageW: number, side: Side): RectMm {
  return side === 'left' ? { ...r, x: pageW - r.x - r.w } : r;
}

export type AutoBookReport = {
  pages: number;
  images: number;
  placedImages: number;
  fillerPages: number;
  perEntry: { entryId: string; pages: number; images: number }[];
};

export function buildAutoBook(input: AutoBookInput): { book: Book; report: AutoBookReport } {
  const { trip } = input;
  const book = createBook({
    id: input.id,
    trip,
    title: trip.title,
    subtitle: input.subtitle ?? '',
    ...(input.formatId ? { formatId: input.formatId } : {}),
    ...(input.now ? { now: input.now } : {}),
  });
  book.theme.accent = '#e0502b';
  const format = getFormat(book.formatId);
  const page = pageSizeMm(format);

  // Einträge planen
  const plans: EntryPlan[] = trip.entries.map((entry) => {
    const images: Img[] = entry.media.map((m) => ({ ...m, key: `${entry.id}/${m.name}` }));
    const opener = planOpener(format, entry.blocks);
    return { entry, images, opener, basePages: opener.parts, options: new Map() };
  });

  for (const plan of plans) {
    const cache = new Map<string, ReturnType<typeof groupCost>>();
    const n = plan.images.length;
    const minPhoto = Math.max(0, Math.ceil((n - (plan.opener.mosaicTop === null ? 0 : OPENER_MAX_IMAGES)) / 6));
    const maxPhoto = Math.max(minPhoto, n - (plan.opener.mosaicTop === null ? 0 : 1));
    for (let p = minPhoto; p <= maxPhoto; p++) {
      const l = layoutEntry(format, plan.images, plan.opener, p, cache);
      if (l) plan.options.set(p, l);
    }
  }

  // Gerüst und Seitenbudget
  const hasMap = !!input.assets?.map;
  const fixed = 2 + (hasMap ? 2 : 0) + 1; // Titel, Karte (Doppelseite), Zahlen, Schluss
  // Natürliche Seitenzahl: etwa vier Bilder je Bildseite.
  const natural = plans.reduce((s, p) => {
    const rest = Math.max(0, p.images.length - (p.opener.mosaicTop === null ? 0 : 3));
    return s + p.basePages + Math.ceil(rest / 4);
  }, 0);
  const total = Math.max(format.minPages, Math.ceil((fixed + natural) / 4) * 4);
  const budget = total - fixed;

  // Rucksack: genau `budget` Eintragsseiten, minimale Kosten
  const dp: number[] = Array<number>(budget + 1).fill(Infinity);
  dp[0] = 0;
  const choice: Map<number, number>[] = [];
  for (const plan of plans) {
    const next = Array<number>(budget + 1).fill(Infinity);
    const pick = new Map<number, number>();
    for (let used = 0; used <= budget; used++) {
      if (dp[used] === Infinity) continue;
      for (const [photo, layout] of plan.options) {
        const u = used + plan.basePages + photo;
        if (u > budget) continue;
        const c = dp[used]! + layout.cost;
        if (c < next[u]!) {
          next[u] = c;
          pick.set(u, photo);
        }
      }
    }
    choice.push(pick);
    dp.splice(0, dp.length, ...next);
  }
  // Ziel: genau das Budget; sonst die größte erreichbare Seitenzahl (Rest = Füllseiten)
  let target = budget;
  while (target > 0 && dp[target] === Infinity) target--;
  const chosen: number[] = Array<number>(plans.length).fill(0);
  {
    let u = target;
    for (let e = plans.length - 1; e >= 0; e--) {
      // Rückwärts: Vorgänger finden, der zu `u` geführt hat (neu rechnen, da `dp` überschrieben)
      const photo = choice[e]!.get(u);
      if (photo === undefined) throw new Error('Auto-Layout: Seitenverteilung nicht rekonstruierbar');
      chosen[e] = photo;
      u -= plans[e]!.basePages + photo;
    }
  }
  const fillerPages = budget - target;

  // Seiten bauen
  const pages: Page[] = [];
  const add = (p: Omit<Page, 'id' | 'manual'>) => {
    pages.push({ id: `p${String(pages.length + 1).padStart(3, '0')}`, manual: false, ...p });
  };
  const side = () => pageSide(pages.length);
  const full: RectMm = { x: 0, y: 0, w: page.w, h: page.h };

  // 1 Titel
  const all = plans.flatMap((p) => p.images);
  const titleKey = trip.titleImage ? tripMediaKey(trip.titleImage.name) : pickTitleImage(all, format)?.key;
  const titleImageH = Math.round(page.h * 0.66);
  add({
    kind: 'title',
    layoutId: 'auto-title',
    slots: titleKey ? { image: imageSlot(titleKey) } : {},
    frames: titleKey ? { image: frame({ x: 0, y: 0, w: page.w, h: titleImageH }) } : {},
  });
  // 2–3 Karte als Doppelseite
  const map = input.assets?.map;
  if (map) {
    for (const asset of [map.left, map.right]) {
      add({ kind: 'map', layoutId: 'auto-map', slots: { map: { type: 'map', asset } }, frames: { map: frame(full) } });
    }
  }
  // Reise in Zahlen
  add({ kind: 'stats', layoutId: 'auto-stats', slots: {}, frames: {} });

  let prevSignature: string | undefined;
  let placedImages = 0;
  const perEntry: AutoBookReport['perEntry'] = [];
  plans.forEach((plan, e) => {
    const layout = plan.options.get(chosen[e]!)!;
    const startPages = pages.length;
    const { entry, opener } = plan;
    const box = () => contentBoxMm(format, side());
    // Auftakt
    {
      const s = side();
      const b = box();
      const header: Slot = { type: 'entryHeader' };
      const locator = input.assets?.locators?.[entry.id];
      if (locator) header.locator = locator;
      const slots: Record<string, Slot> = { header };
      const frames: Record<string, Frame> = { header: frame({ x: b.x, y: b.y, w: b.w, h: DAY_HEADER_MM }) };
      if (entry.blocks.length > 0) {
        slots.text = { type: 'text', part: 0, ...(opener.parts > 1 ? { budgets: opener.budgets } : {}) };
        frames.text = frame({ x: b.x, y: b.y + DAY_HEADER_MM + 3, w: b.w, h: opener.textHeightMm }, 2);
      }
      const group = layout.groups[0]!;
      group.images.forEach((img, i) => {
        const id = `img${i + 1}`;
        slots[id] = imageSlot(img.key);
        frames[id] = frame(mirror(group.result!.frames[i]!, page.w, s));
      });
      placedImages += group.images.length;
      add({ kind: 'entry', entryId: entry.id, layoutId: 'auto-day', slots, frames });
    }
    // Textseiten
    for (let part = 1; part < opener.parts; part++) {
      const b = box();
      add({
        kind: 'entry',
        entryId: entry.id,
        layoutId: 'auto-text',
        slots: { text: { type: 'text', part, budgets: opener.budgets } },
        frames: { text: frame(b, 2) },
      });
    }
    // Bildseiten
    for (const group of layout.groups.slice(1)) {
      const s = side();
      let result = group.result;
      if (!group.inset && group.images.length > 1) {
        // Abwechslung zur Vorseite
        const again = groupCost(format, 'photo', group.images, full, prevSignature);
        if (again.result) result = again.result;
      }
      const slots: Record<string, Slot> = {};
      const frames: Record<string, Frame> = {};
      group.images.forEach((img, i) => {
        const id = `img${i + 1}`;
        slots[id] = imageSlot(img.key);
        frames[id] = frame(group.inset ? insetSingle(format, img).rect : mirror(result!.frames[i]!, page.w, s));
      });
      prevSignature = result?.signature;
      placedImages += group.images.length;
      add({ kind: 'entry', entryId: entry.id, layoutId: 'auto-photos', slots, frames });
    }
    perEntry.push({ entryId: entry.id, pages: pages.length - startPages, images: plan.images.length });
  });

  for (let i = 0; i < fillerPages; i++) add({ kind: 'blank', layoutId: 'blank', slots: {} });
  add({ kind: 'closing', layoutId: 'auto-closing', slots: {}, frames: {} });

  return {
    book: { ...book, pages },
    report: { pages: pages.length, images: all.length, placedImages, fillerPages, perEntry },
  };
}

/** Titelbild ohne eigenes Trip-Titelbild: Querformat mit bester Auflösung im Titelrahmen. */
function pickTitleImage(images: Img[], format: FormatPreset): Img | undefined {
  const page = pageSizeMm(format);
  const f = { w: page.w, h: page.h * 0.66 };
  return [...images].map((img) => ({ img, s: coverDpi(img, f) - 300 * cropLoss(img, f) })).sort((a, b) => b.s - a.s)[0]
    ?.img;
}
