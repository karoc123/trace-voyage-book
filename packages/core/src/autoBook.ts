// Regelbasiertes Auto-Layout (PLAN.md 5, Phase 3).
//
// Ablauf:
//   1. Gerüst: Titel → (Reisende) → (Übersichtskarte als Doppelseite) → (Reise in Zahlen) →
//      Einträge → (Füllseiten) → Schluss. Die Karte muss auf einer Doppelseite liegen; mit
//      Reisende-Seite rückt deshalb „Reise in Zahlen“ vor die Karte.
//   2. Je Eintrag (`EntryState`): ausgeschlossene Einträge und Bilder fallen weg, das Hauptbild
//      (`heroMedia`, sonst das erste Bild) soll im größten Rahmen seiner Seite liegen, das Gewicht
//      steuert Bilder je Seite (kompakt 5–6, normal 3–4, großzügig 1–2) und Mindestgrößen.
//   3. Tagesauftakt: Tageskopf, Text mit gemessener Höhe (`measure`, auf halbe Rasterzeilen
//      gerundet), Mosaik auf der Restfläche. Passt der Text nicht auf zwei Drittel der Seite, läuft
//      er zweispaltig auf Textseiten weiter.
//   4. Seitenbudget: Gesamtseiten = max(Mindestseiten, auf 4 aufgerundete natürliche Seitenzahl).
//      Eine Rucksack-DP verteilt die Seiten auf die Einträge (minimale Summe der Seitenkosten), je
//      Eintrag teilt eine DP die Bildfolge in zusammenhängende Gruppen. Je Seite liefert die
//      Mosaik-Engine eine Rangliste (Platz 1 wird gesetzt, der Rest sind Alternativen im Editor).
//   5. Abwechslung: gleiche Aufteilung wie Vor- oder Nachbarseite kostet extra. Randabfallende
//      Bilder laufen auf beiden Seiten einer Doppelseite bis in den Bund (wie im Bildband).
//   6. Auffüllen: fehlende Seiten werden bevorzugt eine Bildseite „Momente“ aus Hauptbildern,
//      sonst Leerseiten.
//
// Für den Editor (Phase 4): `layoutBook` (ganzes Buch neu), `regenerateBook` (verwirft alle
// Anpassungen), `relayoutEntry` (nur die Seiten eines Eintrags), `pageAlternatives` und
// `applyAlternative` (Rangliste einer Bildseite).

import { bookChapters, type Chapter } from './chapters.ts';
import { createBook, type Book, type EntryState, type EntryWeight, type Frame, type Page, type Slot } from './book.ts';
import { getFormat, pageSide, pageSizeMm, type FormatId, type FormatPreset } from './formats.ts';
import { contentBoxMm, getLayout, type RectMm, type Side } from './layouts.ts';
import { coverDpi, cropLoss, rankMosaics, type MosaicResult } from './mosaic.ts';
import { tripMediaKey } from './placements.ts';
import { markdownToBlocks, type TextBlock } from './text.ts';
import {
  BODY_TEXT,
  columnHeightMm,
  estimateMeasure,
  lineHeightMm,
  metricMeasure,
  type FontSet,
  type TextMeasure,
} from './textMeasure.ts';
import { blockLength, splitTextParts } from './textParts.ts';
import type { MediaItem, TripDetail, TripEntry } from './trip.ts';

export type AutoBookAssets = {
  /**
   * Übersichtskarte als Doppelseite (Dateinamen unter `books/<id>/assets/`): linke und rechte
   * Seite, jeweils randabfallend inklusive Beschnitt.
   */
  map?: {
    left: string;
    right: string;
    /** Etappen bzw. Gruppen, die nicht mehr in die Legende passten („… und N weitere“). */
    legendHidden?: number;
  };
  /** Ortsmarke je Eintrag (Dateiname), erscheint im Tageskopf. */
  locators?: Record<string, string>;
  /** Kapitelkarte je Kapitelschlüssel (Dateiname), erscheint auf der Kapitelseite. */
  chapters?: Record<string, string>;
  /** Karte der ganzen Route für die Cover-Rückseite (Phase 6). */
  coverMap?: string;
};

/** Gemeinsame Optionen aller Layout-Funktionen. */
export type LayoutOptions = {
  assets?: AutoBookAssets;
  /** Texthöhe (PLAN.md 5); Standard: Zeichenzahl-Schätzung. */
  measure?: TextMeasure;
};

/**
 * Was der Editor im Browser braucht, um genauso zu setzen wie der Server (PLAN.md 12, Phase 4):
 * vorhandene Karten-Dateien und die Zeichenbreiten der Buchschrift (`null` = Schätzung).
 */
export type LayoutContext = { assets: AutoBookAssets; fonts: FontSet | null };

export function layoutOptionsFromContext(ctx: LayoutContext): LayoutOptions {
  return { assets: ctx.assets, measure: ctx.fonts ? metricMeasure(ctx.fonts) : estimateMeasure };
}

export type AutoBookInput = LayoutOptions & {
  id: string;
  trip: TripDetail;
  formatId?: FormatId;
  now?: Date;
  subtitle?: string;
  accent?: string;
  /** Profilbilder der Reisenden (Name → Datei unter `books/<id>/assets/`). */
  avatars?: Record<string, string>;
};

export const AUTO_ACCENT = '#e0502b';

/** Typografische Kennwerte (Brottext 9,5 pt, Zeilenabstand 1,45). */
export const AUTO_TEXT = {
  lineMm: lineHeightMm(BODY_TEXT),
  /** Mittlere Zeichenbreite Figtree 9,5 pt in mm (konservativ). */
  charMm: 1.78,
  paragraphGapMm: BODY_TEXT.paragraphEm * BODY_TEXT.fontPt * (25.4 / 72),
  columnGapMm: 6,
} as const;

/** Höhe des Tageskopfs in mm (Fortschrittslinie, Tag, Kicker, Titel, Metazeile). */
export const DAY_HEADER_MM = 40;
const GUTTER_MM = 2;
/** Abstand Text → Mosaik. */
const TEXT_GAP_MM = 4;
/** Unter dieser Höhe bekommt der Tagesauftakt kein Mosaik mehr. */
const MIN_OPENER_MOSAIC_MM = 72;
/**
 * Kosten einer Füllseite. Hoch genug, dass kleine Bücher Bilder lieber großzügiger setzen als
 * Leerseiten zu erzeugen, aber niedriger als ein kompakter Eintrag mit einem Bild je Seite.
 */
const FILLER_COST = 2.5;

type WeightRule = {
  /** Richtwert Bilder je Bildseite. */
  lo: number;
  hi: number;
  openerMax: number;
  pageMax: number;
  /** Mindestseite eines Rahmens auf Bildseiten. */
  minSideMm: number;
};

export const WEIGHT_RULES: Record<EntryWeight, WeightRule> = {
  compact: { lo: 5, hi: 6, openerMax: 5, pageMax: 6, minSideMm: 45 },
  normal: { lo: 3, hi: 4, openerMax: 4, pageMax: 6, minSideMm: 55 },
  generous: { lo: 1, hi: 2, openerMax: 2, pageMax: 3, minSideMm: 80 },
};

const DEFAULT_STATE: EntryState = { included: true, reviewed: false, weight: 'normal', excludedMedia: [] };

type Img = MediaItem & { key: string; hero?: boolean };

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

/** Text eines Eintrags im Buch: Override aus dem Editor oder der Text aus dem Data-Repo. */
export function entryTextBlocks(book: Pick<Book, 'entries'>, entry: TripEntry): TextBlock[] {
  const override = book.entries[entry.id]?.textOverrideMd;
  return override === undefined ? entry.blocks : markdownToBlocks(override, { title: entry.title });
}

/** Geschätzte Satzhöhe in mm (Kompatibilität; das Layout nutzt `measure`). */
export function estimateTextHeightMm(blocks: TextBlock[], columnMm: number, columns: 1 | 2): number {
  return columnHeightMm(estimateMeasure, blocks, columnMm, columns);
}

/** Zeichenbudget eines Textrahmens (konservativ, für `splitTextParts`). */
export function textBudgetChars(heightMm: number, columnMm: number, columns: 1 | 2, charMm: number = AUTO_TEXT.charMm) {
  const lines = Math.floor(heightMm / AUTO_TEXT.lineMm) - 1;
  const perLine = Math.floor(columnMm / charMm);
  return Math.max(200, Math.floor(lines * columns * perLine * 0.88));
}

function columnWidth(box: RectMm, columns: 1 | 2): number {
  return columns === 1 ? box.w : (box.w - AUTO_TEXT.columnGapMm) / 2;
}

/** Halbe Zeile des 12er-Seitenrasters (inklusive Beschnitt, Steg 2 mm). */
function halfRowMm(format: FormatPreset): number {
  return (pageSizeMm(format).h + GUTTER_MM) / 24;
}

type Ctx = {
  book: Book;
  trip: TripDetail;
  format: FormatPreset;
  page: { w: number; h: number };
  measure: TextMeasure;
  assets: AutoBookAssets;
  /**
   * Bilder, die schon groß auf einer Kapitel- oder der Schlussseite stehen (Phase 7): Sie fehlen
   * auf den Eintragsseiten, solange der Eintrag noch andere Bilder hat – so wiederholt sich nichts.
   */
  reserved: ReadonlySet<string>;
};

function makeCtx(book: Book, trip: TripDetail, opts: LayoutOptions): Ctx {
  const format = getFormat(book.formatId);
  return {
    book,
    trip,
    format,
    page: pageSizeMm(format),
    measure: opts.measure ?? estimateMeasure,
    assets: opts.assets ?? {},
    reserved: new Set(),
  };
}

// ---------------------------------------------------------------------------------------------
// Tagesauftakt

type OpenerPlan = {
  /** Textabschnitte: [0] auf dem Auftakt, weitere auf Textseiten. */
  budgets: number[];
  parts: number;
  /** Textrahmenhöhe auf dem Auftakt. */
  textHeightMm: number;
  /** Oberkante des Mosaiks (Seitenkoordinaten), oder null (kein Mosaik). */
  mosaicTop: number | null;
};

function planOpener(ctx: Ctx, blocks: TextBlock[]): OpenerPlan {
  const { format, page, measure } = ctx;
  const box = contentBoxMm(format, 'right');
  const col = columnWidth(box, 2);
  const textTop = box.y + DAY_HEADER_MM + 3;
  const textMax = box.y + box.h - textTop;
  const half = halfRowMm(format);
  if (blocks.length === 0) {
    return { budgets: [1e9], parts: 1, textHeightMm: 0, mosaicTop: Math.ceil((textTop - 1) / half) * half };
  }
  const h2 = columnHeightMm(measure, blocks, col, 2);
  // Passt der Text auf zwei Drittel der Fläche unter dem Kopf und bleibt Platz für Bilder?
  const mosaicTop = Math.ceil((textTop + h2 + TEXT_GAP_MM) / half) * half;
  if (h2 <= (textMax * 2) / 3 && page.h - mosaicTop >= MIN_OPENER_MOSAIC_MM) {
    return { budgets: [1e9], parts: 1, textHeightMm: Math.ceil(h2 * 10) / 10, mosaicTop };
  }
  // Langer Text: Auftakt nur mit Text, weitere Abschnitte auf zweispaltigen Textseiten. Budgets aus
  // der gemessenen Zeichendichte dieses Textes.
  const chars = blocks.reduce((n, b) => n + blockLength(b), 0);
  const single = measure(blocks, col, BODY_TEXT);
  const lines = Math.max(1, single / AUTO_TEXT.lineMm);
  const charMm = col / Math.max(10, chars / lines);
  const budgets = [textBudgetChars(textMax, col, 2, charMm), textBudgetChars(box.h, col, 2, charMm)];
  const parts = splitTextParts(blocks, budgets).length;
  return { budgets, parts, textHeightMm: textMax, mosaicTop: null };
}

// ---------------------------------------------------------------------------------------------
// Bildgruppen

type GroupKind = 'opener' | 'photo';

/** Fläche (Koordinaten einer rechten Seite, Bund links bei x = 0). */
function areaFor(ctx: Ctx, kind: GroupKind, mosaicTop: number | null): RectMm | null {
  const { page } = ctx;
  if (kind === 'photo') return { x: 0, y: 0, w: page.w, h: page.h };
  if (mosaicTop === null) return null;
  return { x: 0, y: mosaicTop, w: page.w, h: page.h - mosaicTop };
}

/** Einzelbild mit Rand (ohne Beschnitt) im Satzspiegel, wenn randabfallend zu viel verloren ginge. */
function insetSingle(ctx: Ctx, img: Img): { rect: RectMm; score: number } {
  const { format, page } = ctx;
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
const INSET_PENALTY = 1.2;

/** Eine Variante für eine Bildgruppe; Rahmen in Koordinaten einer rechten Seite. */
export type GroupLayout = {
  frames: RectMm[];
  score: number;
  signature: string;
  /** Mit Rand statt randabfallend (Einzelbild). */
  inset: boolean;
  worstDpi: number;
};

function rankGroup(
  ctx: Ctx,
  kind: GroupKind,
  images: Img[],
  area: RectMm,
  weight: EntryWeight,
  avoid: readonly string[] = [],
  limit = 1,
): GroupLayout[] {
  const { format } = ctx;
  const rule = WEIGHT_RULES[weight];
  const results: GroupLayout[] = rankMosaics(
    images,
    {
      area,
      gutterMm: GUTTER_MM,
      dpiWarn: format.dpiWarn,
      dpiBad: format.dpiBad,
      minSideMm: kind === 'opener' ? 40 : rule.minSideMm,
      avoidSignatures: avoid,
    },
    limit,
  ).map((r: MosaicResult) => ({
    frames: r.frames,
    score: r.score + (COUNT_PENALTY[images.length] ?? 0.5),
    signature: r.signature,
    inset: false,
    worstDpi: r.worstDpi,
  }));
  if (kind === 'photo' && images.length === 1) {
    // Ein Bild auf der Seite: randabfallend wie im Bildband, solange die Auflösung reicht und
    // nicht zu viel wegfällt; sonst mit Rand.
    const img = images[0]!;
    const dpi = coverDpi(img, area);
    const loss = cropLoss(img, area);
    const single = results[0];
    if (single && dpi >= format.dpiBad && loss <= 0.3) {
      const warn = dpi < format.dpiWarn ? 0.25 + (format.dpiWarn - dpi) / format.dpiWarn : 0;
      single.score = 0.3 + warn + loss * 0.6 + COUNT_PENALTY[1]!;
    }
    const alt = insetSingle(ctx, img);
    results.push({
      frames: [alt.rect],
      // Eingerückte Einzelbilder wirken schwach (klein, viel Weißraum): nur wenn nichts anderes geht.
      score: alt.score + COUNT_PENALTY[1]! + INSET_PENALTY,
      signature: 'inset',
      inset: true,
      worstDpi: coverDpi(img, alt.rect),
    });
    results.sort((a, b) => a.score - b.score);
  }
  return results.slice(0, Math.max(1, limit));
}

type EntryLayout = { cost: number; groups: { kind: GroupKind; images: Img[] }[] };

type EntryPlan = {
  entry: TripEntry;
  state: EntryState;
  images: Img[];
  blocks: TextBlock[];
  opener: OpenerPlan;
  /** Feste Seiten des Eintrags: Auftakt + Textseiten. */
  basePages: number;
  /** Bilder, die auf einer Kapitel- oder der Schlussseite stehen statt auf den Eintragsseiten. */
  held: number;
  /** Layout je Anzahl Bildseiten. */
  options: Map<number, EntryLayout>;
};

/**
 * Teilt die Bilder eines Eintrags auf den Auftakt und genau `photoPages` Bildseiten auf
 * (zusammenhängende Gruppen, minimale Summe der Seitenkosten). `null`, wenn unmöglich.
 */
function layoutEntry(
  ctx: Ctx,
  plan: Omit<EntryPlan, 'options' | 'basePages' | 'held'>,
  photoPages: number,
  cache: Map<string, number>,
) {
  const { images, opener, state } = plan;
  const rule = WEIGHT_RULES[state.weight];
  const n = images.length;
  const openerArea = areaFor(ctx, 'opener', opener.mosaicTop);
  const photoArea = areaFor(ctx, 'photo', null)!;
  const cost = (kind: GroupKind, start: number, len: number) => {
    const key = `${kind}:${start}:${len}`;
    let c = cache.get(key);
    if (c === undefined) {
      const group = images.slice(start, start + len);
      c = rankGroup(ctx, kind, group, kind === 'opener' ? openerArea! : photoArea, state.weight)[0]?.score ?? 1000;
      cache.set(key, c);
    }
    return c;
  };

  const openerOptions: number[] = [];
  if (!openerArea || n === 0) openerOptions.push(0);
  else for (let k = 1; k <= Math.min(rule.openerMax, n); k++) openerOptions.push(k);

  let best: EntryLayout | null = null;
  for (const k0 of openerOptions) {
    const rest = n - k0;
    if (photoPages === 0 ? rest !== 0 : rest < photoPages || rest > photoPages * rule.pageMax) continue;
    const f: number[][] = Array.from({ length: photoPages + 1 }, () => Array<number>(rest + 1).fill(Infinity));
    const from: number[][] = Array.from({ length: photoPages + 1 }, () => Array<number>(rest + 1).fill(-1));
    f[0]![0] = 0;
    for (let p = 1; p <= photoPages; p++) {
      for (let i = 1; i <= rest; i++) {
        for (let len = 1; len <= Math.min(rule.pageMax, i); len++) {
          const prev = f[p - 1]![i - len]!;
          if (prev === Infinity) continue;
          const c = prev + cost('photo', k0 + i - len, len);
          if (c < f[p]![i]!) {
            f[p]![i] = c;
            from[p]![i] = len;
          }
        }
      }
    }
    const photoCost = f[photoPages]![rest]!;
    if (photoCost === Infinity) continue;
    const openerCost = k0 > 0 ? cost('opener', 0, k0) : openerArea ? 1.5 : 0;
    // Gewicht: Abweichung vom Richtwert Bilder je Bildseite. Zu dicht wiegt schwer (der Nutzer
    // will Platz), zu luftig leicht (besser als Leerseiten, wenn das Buch Mindestseiten braucht).
    const avg = photoPages > 0 ? rest / photoPages : rule.lo;
    const weightCost = photoPages * (0.8 * Math.max(0, avg - rule.hi) + 0.3 * Math.max(0, rule.lo - avg));
    const total = openerCost + photoCost + weightCost;
    if (best && total >= best.cost) continue;
    const groups: EntryLayout['groups'] = [];
    let i = rest;
    for (let p = photoPages; p >= 1; p--) {
      const len = from[p]![i]!;
      const start = k0 + i - len;
      groups.unshift({ kind: 'photo', images: images.slice(start, start + len) });
      i -= len;
    }
    groups.unshift({ kind: 'opener', images: images.slice(0, k0) });
    best = { cost: total, groups };
  }
  return best;
}

function heroKeyOf(entry: TripEntry, state: EntryState): string | undefined {
  const h = state.heroMedia;
  if (!h) return undefined;
  return h.includes('/') ? h : `${entry.id}/${h}`;
}

/** Bilder eines Eintrags nach `EntryState` (ohne ausgeschlossene, Hauptbild markiert). */
export function entryImages(
  book: Pick<Book, 'entries' | 'media'>,
  entry: TripEntry,
): (MediaItem & { key: string; hero: boolean })[] {
  const state = book.entries[entry.id] ?? DEFAULT_STATE;
  const excluded = new Set(state.excludedMedia.map((m) => (m.includes('/') ? m : `${entry.id}/${m}`)));
  const images = entry.media
    .map((m) => ({ ...m, key: `${entry.id}/${m.name}` }))
    .filter((m) => !excluded.has(m.key))
    .map((m) => ({ ...m, focal: book.media[m.key]?.focal ?? m.focal, hero: false }));
  const heroKey = heroKeyOf(entry, state);
  const hero = images.find((m) => m.key === heroKey) ?? images[0];
  if (hero) hero.hero = true;
  return images;
}

function planEntry(ctx: Ctx, entry: TripEntry): EntryPlan | null {
  const state = ctx.book.entries[entry.id] ?? DEFAULT_STATE;
  if (!state.included) return null;
  const all: Img[] = entryImages(ctx.book, entry);
  const free = all.filter((img) => !ctx.reserved.has(img.key));
  const images: Img[] = free.length > 0 ? free : all;
  if (images.length > 0 && !images.some((img) => img.hero)) images[0] = { ...images[0]!, hero: true };
  const blocks = entryTextBlocks(ctx.book, entry);
  const opener = planOpener(ctx, blocks);
  const base = { entry, state, images, blocks, opener };
  const options = new Map<number, EntryLayout>();
  const cache = new Map<string, number>();
  const rule = WEIGHT_RULES[state.weight];
  const n = images.length;
  const openerCap = opener.mosaicTop === null ? 0 : rule.openerMax;
  const minPhoto = Math.max(0, Math.ceil((n - openerCap) / rule.pageMax));
  const maxPhoto = Math.max(minPhoto, n - (opener.mosaicTop === null ? 0 : 1));
  for (let p = minPhoto; p <= maxPhoto; p++) {
    const l = layoutEntry(ctx, base, p, cache);
    if (l) options.set(p, l);
  }
  return { ...base, basePages: opener.parts, held: all.length - images.length, options };
}

/** Natürliche Seitenzahl eines Eintrags (Richtwert des Gewichts). */
function naturalPages(plan: EntryPlan): number {
  const rule = WEIGHT_RULES[plan.state.weight];
  const onOpener = plan.opener.mosaicTop === null ? 0 : Math.min(3, rule.openerMax);
  const rest = Math.max(0, plan.images.length - onOpener);
  return plan.basePages + Math.ceil(rest / ((rule.lo + rule.hi) / 2));
}

function bestOption(plan: EntryPlan): number {
  let best = -1;
  let cost = Infinity;
  for (const [p, l] of plan.options) {
    if (l.cost < cost) {
      cost = l.cost;
      best = p;
    }
  }
  return Math.max(0, best);
}

// ---------------------------------------------------------------------------------------------
// Seiten bauen

function mirrorRect(r: RectMm, pageW: number, side: Side): RectMm {
  return side === 'left' ? { ...r, x: pageW - r.x - r.w } : r;
}

/** Spiegelt eine frei berechnete Seite (linke ↔ rechte Seite). */
export function mirrorPage(page: Page, pageW: number): Page {
  if (!page.frames || page.layoutId === 'auto-map') return page;
  const frames: Record<string, Frame> = {};
  for (const [id, f] of Object.entries(page.frames)) frames[id] = { ...f, x: round(pageW - f.x - f.w) };
  return { ...page, frames };
}

type Builder = {
  pages: Page[];
  /** Signaturen der Mosaike je Seite (für Abwechslung). */
  signatures: (string | undefined)[];
};

function newPage(b: Builder, p: Omit<Page, 'id' | 'manual'>, signature?: string): void {
  b.pages.push({ id: '', manual: false, ...p });
  b.signatures.push(signature);
}

/**
 * Wählt die Aufteilung einer Gruppe für die Seite an Position `index`: Abwechslung zu den beiden
 * Vorseiten. Randabfallende Bilder laufen auf beiden Seiten bis in den Bund.
 */
function placeGroup(
  ctx: Ctx,
  b: Builder,
  kind: GroupKind,
  images: Img[],
  mosaicTop: number | null,
  weight: EntryWeight,
): GroupLayout | null {
  if (images.length === 0) return null;
  const index = b.pages.length;
  const avoid = [b.signatures[index - 1], b.signatures[index - 2]].filter((s): s is string => !!s);
  return rankGroup(ctx, kind, images, areaFor(ctx, kind, mosaicTop)!, weight, avoid)[0]!;
}

function imagesToSlots(ctx: Ctx, images: Img[], layout: GroupLayout, side: Side) {
  const slots: Record<string, Slot> = {};
  const frames: Record<string, Frame> = {};
  images.forEach((img, i) => {
    const id = `img${i + 1}`;
    slots[id] = imageSlot(img.key);
    frames[id] = frame(mirrorRect(layout.frames[i]!, ctx.page.w, side));
  });
  return { slots, frames };
}

/** Seiten eines Eintrags mit `photoPages` Bildseiten, angehängt an `b`. */
function buildEntryPages(ctx: Ctx, b: Builder, plan: EntryPlan, photoPages: number): number {
  const layout = plan.options.get(photoPages) ?? plan.options.get(bestOption(plan));
  const { entry, opener, state } = plan;
  let placed = 0;
  // Auftakt
  {
    const side = pageSide(b.pages.length);
    const box = contentBoxMm(ctx.format, side);
    const header: Slot = { type: 'entryHeader' };
    const locator = ctx.book.options.entryLocator ? ctx.assets.locators?.[entry.id] : undefined;
    if (locator) header.locator = locator;
    let slots: Record<string, Slot> = { header };
    let frames: Record<string, Frame> = { header: frame({ x: box.x, y: box.y, w: box.w, h: DAY_HEADER_MM }) };
    if (plan.blocks.length > 0) {
      slots.text = { type: 'text', part: 0, ...(opener.parts > 1 ? { budgets: opener.budgets } : {}) };
      frames.text = frame({ x: box.x, y: box.y + DAY_HEADER_MM + 3, w: box.w, h: opener.textHeightMm }, 2);
    }
    const group = layout?.groups[0];
    const g = group ? placeGroup(ctx, b, 'opener', group.images, opener.mosaicTop, state.weight) : null;
    if (group && g) {
      const s = imagesToSlots(ctx, group.images, g, side);
      slots = { ...slots, ...s.slots };
      frames = { ...frames, ...s.frames };
      placed += group.images.length;
    }
    newPage(b, { kind: 'entry', entryId: entry.id, layoutId: 'auto-day', slots, frames }, g?.signature);
  }
  // Textseiten
  for (let part = 1; part < opener.parts; part++) {
    const box = contentBoxMm(ctx.format, pageSide(b.pages.length));
    newPage(b, {
      kind: 'entry',
      entryId: entry.id,
      layoutId: 'auto-text',
      slots: { text: { type: 'text', part, budgets: opener.budgets } },
      frames: { text: frame(box, 2) },
    });
  }
  // Bildseiten
  for (const group of layout?.groups.slice(1) ?? []) {
    const side = pageSide(b.pages.length);
    const g = placeGroup(ctx, b, 'photo', group.images, null, state.weight)!;
    const { slots, frames } = imagesToSlots(ctx, group.images, g, side);
    placed += group.images.length;
    newPage(b, { kind: 'entry', entryId: entry.id, layoutId: 'auto-photos', slots, frames }, g.signature);
  }
  return placed;
}

function hasTravelersPage(book: Book): boolean {
  return book.options.travelersPage && book.travelers.length > 0;
}

/** Titelbild ohne eigenes Trip-Titelbild: Querformat mit bester Auflösung im Titelrahmen. */
function pickTitleImage(images: Img[], format: FormatPreset): Img | undefined {
  const page = pageSizeMm(format);
  const f = { w: page.w, h: page.h * 0.66 };
  return [...images].map((img) => ({ img, s: coverDpi(img, f) - 300 * cropLoss(img, f) })).sort((a, b) => b.s - a.s)[0]
    ?.img;
}

/**
 * Bild für die Schlussseite: ein Bild der letzten Einträge, das im Querstreifen gut aussieht –
 * lieber das letzte Bild als das Hauptbild (das steht groß auf dem Tagesauftakt). Das Bild wird
 * danach auf den Eintragsseiten ausgelassen (`Ctx.reserved`), wenn der Eintrag weitere Bilder hat.
 */
function pickClosingImage(ctx: Ctx, perEntry: Img[][], avoid: ReadonlySet<string>): Img | undefined {
  const f = closingImageRect(ctx);
  const candidates = [...perEntry]
    .reverse()
    .flatMap((images) => images.filter((i) => (i.hero || i === images.at(-1)) && images.length > 1));
  return candidates
    .filter((i) => !avoid.has(i.key) && coverDpi(i, f) >= ctx.format.dpiWarn)
    .map((img, rank) => ({ img, s: cropLoss(img, f) + rank * 0.05 + (img.hero ? 0.3 : 0) }))
    .sort((a, b) => a.s - b.s)[0]?.img;
}

function closingImageRect(ctx: Ctx): RectMm {
  return { x: 0, y: 0, w: ctx.page.w, h: Math.round(ctx.page.h * 0.46) };
}

/** Bildbereich der Kapitelseite: randabfallend oben, darunter das dunkle Feld. */
export function chapterImageRect(page: { w: number; h: number }): RectMm {
  return { x: 0, y: 0, w: page.w, h: Math.round(page.h * 0.56) };
}

/** Kapitelbild: das Hauptbild eines Kapiteleintrags, das im Querstreifen am besten aussieht. */
function pickChapterImage(ctx: Ctx, chapter: Chapter, avoid: Set<string>): Img | undefined {
  const f = chapterImageRect(ctx.page);
  const entries = chapter.entryIds.flatMap((id) => ctx.trip.entries.filter((e) => e.id === id));
  const images = entries.flatMap((e) => entryImages(ctx.book, e));
  return images
    .map((img) => ({
      img,
      s:
        (coverDpi(img, f) >= ctx.format.dpiWarn ? 0 : 10) +
        cropLoss(img, f) * 2 +
        // Das Hauptbild steht groß auf der folgenden Eintragsseite – lieber ein anderes Bild.
        (img.hero && images.length > 1 ? 0.8 : 0) +
        (avoid.has(img.key) ? 5 : 0),
    }))
    .sort((a, b) => a.s - b.s)[0]?.img;
}

function chapterPage(ctx: Ctx, chapter: Chapter, avoid: Set<string>, picked?: Img): Omit<Page, 'id' | 'manual'> {
  const img = picked ?? pickChapterImage(ctx, chapter, avoid);
  if (img) avoid.add(img.key);
  return withChapterMap(ctx, {
    kind: 'chapter',
    layoutId: 'auto-chapter',
    chapter: chapter.key,
    slots: img ? { image: imageSlot(img.key) } : {},
    frames: img ? { image: frame(chapterImageRect(ctx.page)) } : {},
  });
}

/** Kapitelkarte (Server-Datei `kapitel-<key>.svg`) als `map`-Slot eintragen oder entfernen. */
function withChapterMap<P extends Pick<Page, 'slots' | 'chapter'>>(ctx: Ctx, page: P): P {
  const asset = page.chapter ? ctx.assets.chapters?.[page.chapter] : undefined;
  const current = page.slots.map;
  if (current?.type === 'map' ? current.asset === asset : !asset) return page;
  const { map: _old, ...slots } = page.slots;
  return { ...page, slots: asset ? { ...slots, map: { type: 'map', asset } } : slots };
}

export type AutoBookReport = {
  pages: number;
  images: number;
  placedImages: number;
  fillerPages: number;
  perEntry: { entryId: string; pages: number; images: number }[];
};

type Skeleton = { front: number; hasMap: boolean };

function frontPages(ctx: Ctx, b: Builder, all: Img[]): Skeleton {
  const { book, page } = ctx;
  // Titel (abschaltbar: dann beginnt das Buch mit dem nächsten Vorspannteil oder dem ersten Eintrag)
  if (book.options.titlePage) newPage(b, titlePage(ctx, all));
  if (hasTravelersPage(book)) newPage(b, { kind: 'travelers', layoutId: 'auto-travelers', slots: {}, frames: {} });
  const map = book.options.overviewMap ? ctx.assets.map : undefined;
  const stats = book.options.statsPage;
  // Die Karte braucht eine Doppelseite (links gerade Seitenzahl).
  if (stats && map && pageSide(b.pages.length) === 'right') {
    newPage(b, { kind: 'stats', layoutId: 'auto-stats', slots: {}, frames: {} });
  }
  if (map) {
    if (pageSide(b.pages.length) === 'right') newPage(b, { kind: 'blank', layoutId: 'blank', slots: {} });
    const full = frame({ x: 0, y: 0, w: page.w, h: page.h });
    for (const asset of [map.left, map.right]) {
      newPage(b, { kind: 'map', layoutId: 'auto-map', slots: { map: { type: 'map', asset } }, frames: { map: full } });
    }
  }
  if (stats && !b.pages.some((p) => p.kind === 'stats')) {
    newPage(b, { kind: 'stats', layoutId: 'auto-stats', slots: {}, frames: {} });
  }
  return { front: b.pages.length, hasMap: !!map };
}

function titlePage(ctx: Ctx, all: Img[]): Omit<Page, 'id' | 'manual'> {
  const { trip, format, page } = ctx;
  const titleKey = trip.titleImage ? tripMediaKey(trip.titleImage.name) : pickTitleImage(all, format)?.key;
  const titleImageH = Math.round(page.h * 0.66);
  return {
    kind: 'title',
    layoutId: 'auto-title',
    slots: titleKey ? { image: imageSlot(titleKey) } : {},
    frames: titleKey ? { image: frame({ x: 0, y: 0, w: page.w, h: titleImageH }) } : {},
  };
}

/** Bild der Titelseite (falls vorhanden), damit Kapitel- und Schlussbild es nicht wiederholen. */
function titleImageKey(pages: readonly Page[]): string | undefined {
  const img = pages[0]?.kind === 'title' ? pages[0].slots.image : undefined;
  return img?.type === 'image' ? img.media : undefined;
}

/** Füllseiten: zuerst „Momente“ aus Hauptbildern (mindestens drei), dann Leerseiten. */
function fillerPages(ctx: Ctx, b: Builder, plans: EntryPlan[], count: number): void {
  for (let i = 0; i < count; i++) {
    const heroes = plans.flatMap((p) => p.images.filter((img) => img.hero)).map((img) => ({ ...img, hero: false }));
    if (i === 0 && heroes.length >= 3) {
      const pick =
        heroes.length <= 6 ? heroes : heroes.filter((_, k) => k % Math.ceil(heroes.length / 6) === 0).slice(0, 6);
      const g = placeGroup(ctx, b, 'photo', pick, null, 'normal');
      if (g && g.score < 100) {
        const { slots, frames } = imagesToSlots(ctx, pick, g, pageSide(b.pages.length));
        newPage(b, { kind: 'blank', layoutId: 'auto-moments', slots, frames }, g.signature);
        continue;
      }
    }
    newPage(b, { kind: 'blank', layoutId: 'blank', slots: {} });
  }
}

/**
 * Schlussseite. Ausgeschaltet (`closingPage: false`) bleibt sie als letzte Seite stehen (Seitenausgleich,
 * feste Position), aber schlicht: kein Bild, kein Text – nur die Barcode-Zone bleibt frei.
 */
function closingPageOf(ctx: Ctx, img: Img | undefined): Omit<Page, 'id' | 'manual'> {
  if (!ctx.book.options.closingPage) return { kind: 'closing', layoutId: PLAIN_CLOSING_LAYOUT, slots: {}, frames: {} };
  return {
    kind: 'closing',
    layoutId: 'auto-closing',
    slots: img ? { image: imageSlot(img.key) } : {},
    frames: img ? { image: frame(closingImageRect(ctx)) } : {},
  };
}

/** Layout der ausgeschalteten Schlussseite (leer, Barcode-Zone frei). */
export const PLAIN_CLOSING_LAYOUT = 'auto-closing-plain';

function finish(b: Builder): Page[] {
  return b.pages.map((p, i) => ({ ...p, id: `p${String(i + 1).padStart(3, '0')}` }));
}

/** Zielseitenzahl: mindestens `minPages`, Vielfaches von `pageMultiple`. */
export function targetPageCount(format: FormatPreset, pages: number): number {
  return Math.max(format.minPages, Math.ceil(pages / format.pageMultiple) * format.pageMultiple);
}

/**
 * Berechnet alle Seiten eines Buches aus Trip und Buchzustand (`entries`, `media`, `options`,
 * `travelers`). Manuelle Seiten werden ersetzt; für Änderungen an einem Eintrag `relayoutEntry`.
 */
export function layoutBook(
  book: Book,
  trip: TripDetail,
  opts: LayoutOptions = {},
): { book: Book; report: AutoBookReport } {
  const base = makeCtx(book, trip, opts);
  const included = trip.entries.filter((e) => (book.entries[e.id] ?? DEFAULT_STATE).included);
  const allImages = included.map((e) => entryImages(book, e));
  const b: Builder = { pages: [], signatures: [] };
  const { front } = frontPages(base, b, allImages.flat());
  const chapters = bookChapters(book, trip);
  // Kapitel- und Schlussbilder vorab wählen und auf den Eintragsseiten auslassen (Phase 7).
  const avoid = new Set<string>();
  const title = titleImageKey(b.pages);
  if (title) avoid.add(title);
  const chapterImages = new Map<string, Img>();
  for (const c of chapters) {
    const img = pickChapterImage(base, c, avoid);
    if (img) {
      chapterImages.set(c.key, img);
      avoid.add(img.key);
    }
  }
  const closingImg = book.options.closingPage ? pickClosingImage(base, allImages, avoid) : undefined;
  const reserved = new Set([...chapterImages.values()].map((i) => i.key));
  if (closingImg) reserved.add(closingImg.key);
  const ctx: Ctx = { ...base, reserved };
  const plans = trip.entries.map((e) => planEntry(ctx, e)).filter((p): p is EntryPlan => p !== null);

  // Seitenbudget
  const fixed = front + 1 + chapters.length;
  const natural = plans.reduce((s, p) => s + naturalPages(p), 0);
  const total = targetPageCount(ctx.format, fixed + natural);
  const budget = total - fixed;

  // Rucksack: genau `budget` Eintragsseiten, minimale Kosten
  let dp: number[] = Array<number>(budget + 1).fill(Infinity);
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
    dp = next;
  }
  // Seitenzahl der Einträge: Summe der Kosten plus Füllseiten für den Rest
  let target = -1;
  for (let u = 0; u <= budget; u++) {
    if (dp[u] === Infinity) continue;
    if (target < 0 || dp[u]! + FILLER_COST * (budget - u) < dp[target]! + FILLER_COST * (budget - target)) target = u;
  }
  if (target < 0) target = 0;
  const chosen: number[] = plans.map(bestOption);
  if (dp[target] !== Infinity) {
    let u = target;
    for (let e = plans.length - 1; e >= 0; e--) {
      const photo = choice[e]!.get(u);
      if (photo === undefined) break;
      chosen[e] = photo;
      u -= plans[e]!.basePages + photo;
    }
  }

  let placedImages = 0;
  const perEntry: AutoBookReport['perEntry'] = [];
  plans.forEach((plan, e) => {
    const chapter = chapters.find((c) => c.entryIds[0] === plan.entry.id);
    if (chapter) newPage(b, chapterPage(ctx, chapter, avoid, chapterImages.get(chapter.key)));
    const start = b.pages.length;
    placedImages += buildEntryPages(ctx, b, plan, chosen[e]!) + plan.held;
    perEntry.push({ entryId: plan.entry.id, pages: b.pages.length - start, images: plan.images.length });
  });
  const fill = Math.max(0, targetPageCount(ctx.format, b.pages.length + 1) - b.pages.length - 1);
  fillerPages(ctx, b, plans, fill);
  newPage(b, closingPageOf(ctx, closingImg));

  const pages = finish(b);
  return {
    book: { ...book, pages },
    report: {
      pages: pages.length,
      images: plans.reduce((n, p) => n + p.images.length, 0),
      placedImages,
      fillerPages: fill,
      perEntry,
    },
  };
}

/** Neues Buch mit Vorschlag (CLI, `POST /api/books`). */
export function buildAutoBook(input: AutoBookInput): { book: Book; report: AutoBookReport } {
  const { trip } = input;
  const book = createBook({
    id: input.id,
    trip,
    title: trip.title,
    subtitle: input.subtitle ?? '',
    accent: input.accent ?? AUTO_ACCENT,
    ...(input.formatId ? { formatId: input.formatId } : {}),
    ...(input.now ? { now: input.now } : {}),
  });
  if (input.avatars) {
    book.travelers = book.travelers.map((t) => {
      const avatar = input.avatars?.[t.name];
      return avatar ? { ...t, avatarAsset: avatar } : t;
    });
  }
  // Reisende-Seite im Vorschlag nur mit Profilbild (im Editor auch ohne, dann mit Initialen)
  book.options.travelersPage = book.travelers.some((t) => !!t.avatarAsset);
  return layoutBook(book, trip, input);
}

/**
 * „Neu generieren“ (PLAN.md 5.3): verwirft alle Anpassungen (Eintragszustände, Bildausschnitte,
 * manuelle Seiten) und rechnet das Buch neu. Titel, Format, Farbe, Optionen und Reisende bleiben.
 */
export function regenerateBook(
  book: Book,
  trip: TripDetail,
  opts: LayoutOptions & { now?: Date } = {},
): { book: Book; report: AutoBookReport } {
  const fresh = createBook({ id: book.id, trip, formatId: book.formatId, ...(opts.now ? { now: opts.now } : {}) });
  const reset: Book = { ...book, entries: fresh.entries, media: {}, generated: fresh.generated };
  return layoutBook(reset, trip, opts);
}

// ---------------------------------------------------------------------------------------------
// Editor-Schnittstellen (Phase 4)

/**
 * Rechnet nur die Seiten eines Eintrags neu (nach Gewicht, Hauptbild, Ausschluss, Text).
 * Seiten anderer Einträge bleiben unverändert; ändert sich die Seitenzahl, werden die folgenden
 * frei berechneten Seiten gespiegelt (Seitenwechsel links/rechts) und die Füllseiten vor dem
 * Schluss so angepasst, dass Mindestseiten und Vielfaches von 4 stimmen.
 * Ein ausgeschlossener Eintrag verliert seine Seiten; ein wieder eingeschlossener wird an seiner
 * chronologischen Stelle eingefügt.
 */
export function relayoutEntry(book: Book, trip: TripDetail, entryId: string, opts: LayoutOptions = {}): Book {
  const reserved = new Set<string>();
  for (const p of book.pages) {
    const img = p.slots.image;
    if ((p.kind === 'chapter' || p.kind === 'closing') && img?.type === 'image') reserved.add(img.media);
  }
  const ctx: Ctx = { ...makeCtx(book, trip, opts), reserved };
  const entry = trip.entries.find((e) => e.id === entryId);
  if (!entry) throw new Error(`Eintrag ${entryId} nicht im Trip`);
  const old = book.pages;
  const own = old.flatMap((p, i) => (p.entryId === entryId ? [i] : []));
  let at: number;
  if (own.length > 0) at = own[0]!;
  else {
    // Einfügestelle: nach den Seiten des letzten vorangehenden Eintrags
    const order = trip.entries.map((e) => e.id);
    const before = new Set(order.slice(0, order.indexOf(entryId)));
    const lastBefore = old.reduce((m, p, i) => (p.entryId && before.has(p.entryId) ? i : m), -1);
    const firstEntry = old.findIndex((p) => p.kind === 'entry');
    at = lastBefore >= 0 ? lastBefore + 1 : firstEntry >= 0 ? firstEntry : old.findIndex((p) => p.kind === 'closing');
    if (at < 0) at = old.length;
  }
  const kept = old.filter((p) => p.entryId !== entryId);
  const b: Builder = { pages: kept.slice(0, at), signatures: kept.slice(0, at).map(() => undefined) };
  const plan = planEntry(ctx, entry);
  if (plan) {
    // Seitenzahl wie im ganzen Buch: Kosten des Eintrags plus nötige Füllseiten
    const others = kept.filter((p) => !isFillerPage(p)).length;
    let best = bestOption(plan);
    let bestCost = Infinity;
    for (const [photo, layout] of plan.options) {
      const content = others + plan.basePages + photo;
      const cost = layout.cost + FILLER_COST * (targetPageCount(ctx.format, content) - content);
      if (cost < bestCost) {
        bestCost = cost;
        best = photo;
      }
    }
    buildEntryPages(ctx, b, plan, best);
  }

  const pages = fixChapterPages(ctx, [...b.pages, ...kept.slice(at)], bookChapters(book, trip));
  return { ...book, pages: settlePages(pages, old, ctx.format) };
}

/**
 * Kapitelseiten in Ordnung bringen: ungültige entfernen (Kapitel ohne Einträge, anderer Modus),
 * vorhandene direkt vor die erste Seite ihres ersten Eintrags stellen, fehlende neu anlegen.
 * Vorhandene Seiten behalten Objekt und ID (Bildausschnitt, manuelle Änderungen).
 */
function fixChapterPages(ctx: Ctx, pages: Page[], chapters: Chapter[]): Page[] {
  const valid = new Set(chapters.map((c) => c.key));
  const existing = new Map<string, Page>();
  const out = pages.filter((p) => {
    if (p.kind !== 'chapter') return true;
    if (p.chapter && valid.has(p.chapter) && !existing.has(p.chapter)) existing.set(p.chapter, p);
    return false;
  });
  const avoid = new Set<string>();
  const title = titleImageKey(out);
  if (title) avoid.add(title);
  for (const p of existing.values()) if (p.slots.image?.type === 'image') avoid.add(p.slots.image.media);
  for (const c of chapters) {
    const at = out.findIndex((p) => p.entryId === c.entryIds[0]);
    if (at < 0) continue;
    const page = existing.get(c.key);
    out.splice(at, 0, page ? withChapterMap(ctx, page) : { id: '', manual: false, ...chapterPage(ctx, c, avoid) });
  }
  return out;
}

/** Optionen, die nur die Darstellung ändern (kein Neusatz nötig). */
const RENDER_ONLY_OPTIONS = ['pageNumbers', 'entryHeader', 'mapStyle', 'mapPhotos'] as const;

/**
 * Buchoptionen ändern (Editor): Vorspann (Titel, Reisende, Karte, Zahlen) neu zusammenstellen,
 * Kapitelseiten und Ortsmarken anpassen, Eintragsseiten samt Anpassungen behalten. Die Seitenzahl
 * wird wie beim Neusatz eines Eintrags ausgeglichen.
 */
export function applyBookOptions(
  book: Book,
  trip: TripDetail,
  options: Book['options'],
  opts: LayoutOptions = {},
): Book {
  const next: Book = { ...book, options };
  const structural = (Object.keys(options) as (keyof Book['options'])[]).some(
    (k) =>
      !(RENDER_ONLY_OPTIONS as readonly string[]).includes(k) &&
      JSON.stringify(options[k]) !== JSON.stringify(book.options[k]),
  );
  if (!structural) return next;
  const ctx = makeCtx(next, trip, opts);
  const old = book.pages;
  // Vorspann: alles vor der ersten Kapitel-, Eintrags- oder Schlussseite
  let bodyAt = old.findIndex((p) => p.kind === 'chapter' || p.kind === 'entry' || p.kind === 'closing');
  if (bodyAt < 0) bodyAt = old.length;
  const b: Builder = { pages: [], signatures: [] };
  const included = trip.entries.filter((e) => (next.entries[e.id] ?? DEFAULT_STATE).included);
  const perEntry = included.map((e) => entryImages(next, e));
  frontPages(ctx, b, perEntry.flat());
  // Titelseite: vorhandene behalten; ausgeschaltet beiseitelegen, beim Einschalten zurückholen
  const parked: NonNullable<Book['parked']> = { ...next.parked };
  const oldTitle = old[0]?.kind === 'title' ? old[0] : undefined;
  if (options.titlePage) {
    const keep = oldTitle ?? parked.title;
    if (keep) b.pages[0] = keep;
    delete parked.title;
  } else if (oldTitle) parked.title = oldTitle;
  // Unveränderte Vorspannseiten behalten ihr Objekt (und damit ihre ID)
  const front = b.pages.map(
    (p) =>
      old
        .slice(0, bodyAt)
        .find(
          (o) => o.kind === p.kind && o.layoutId === p.layoutId && JSON.stringify(o.slots) === JSON.stringify(p.slots),
        ) ?? p,
  );
  const locators = options.entryLocator ? (ctx.assets.locators ?? {}) : {};
  const body = old.slice(bodyAt).map((p) => {
    const h = p.slots.header;
    if (h?.type !== 'entryHeader' || !p.entryId) return p;
    const locator = locators[p.entryId];
    if (locator === h.locator) return p;
    return { ...p, slots: { ...p.slots, header: locator ? { ...h, locator } : { type: 'entryHeader' as const } } };
  });
  // Schlussseite: ein-/ausschalten ohne Neusatz der Einträge
  const closingAt = body.findIndex((p) => p.kind === 'closing');
  const closing = body[closingAt];
  if (closing && options.closingPage !== (closing.layoutId !== PLAIN_CLOSING_LAYOUT)) {
    if (!options.closingPage) {
      parked.closing = closing;
      body[closingAt] = { ...closingPageOf(ctx, undefined), id: closing.id, manual: false };
    } else {
      body[closingAt] = { ...reopenClosing(ctx, [...front, ...body], parked.closing, perEntry), id: closing.id };
      delete parked.closing;
    }
  }
  const pages = fixChapterPages(ctx, [...front, ...body], bookChapters(next, trip));
  const { parked: _old, ...rest } = next;
  return {
    ...rest,
    ...(parked.title || parked.closing ? { parked } : {}),
    pages: settlePages(pages, old, ctx.format),
  };
}

/**
 * Gestaltete Schlussseite wieder einschalten: die beiseitegelegte, wenn ihr Bild nicht inzwischen auf
 * einer anderen Seite steht (die Einträge wurden ohne Reservierung gesetzt); sonst ein neues Schlussbild
 * aus den Bildern, die gerade nirgends stehen – oder die Seite ohne Bild.
 */
function reopenClosing(
  ctx: Ctx,
  pages: readonly Page[],
  parked: Page | undefined,
  perEntry: Img[][],
): Omit<Page, 'id'> {
  const used = new Set<string>();
  for (const p of pages) for (const s of Object.values(p.slots)) if (s.type === 'image') used.add(s.media);
  const img = parked?.slots.image;
  if (parked && parked.layoutId !== PLAIN_CLOSING_LAYOUT && (img?.type !== 'image' || !used.has(img.media))) {
    return parked;
  }
  return { ...closingPageOf(ctx, pickClosingImage(ctx, perEntry, used)), manual: false };
}

/** Automatische Füllseite (Leerseite oder Momente-Seite), die der Seitenausgleich anpassen darf. */
export function isFillerPage(p: Page): boolean {
  return p.kind === 'blank' && !p.manual && (p.layoutId === 'blank' || p.layoutId === 'auto-moments');
}

/**
 * Seitenzahl, die `settlePages` aus dieser Seitenfolge macht: Seiten ohne die Füllseiten direkt
 * vor dem Schluss, aufgerundet auf Mindestseiten und Vielfaches (z. B. 4). Für Vorab-Hinweise im
 * Editor („das Buch wächst von 40 auf 44 Seiten“).
 */
export function settledPageCount(pages: readonly Page[], format: FormatPreset): number {
  const closingAt = pages.findIndex((p) => p.kind === 'closing');
  const end = closingAt >= 0 ? closingAt : pages.length;
  let start = end;
  while (start > 0 && isFillerPage(pages[start - 1]!)) start--;
  return targetPageCount(format, pages.length - (end - start));
}

/**
 * Von Hand angepasste Seiten eines Eintrags (`manual`). `relayoutEntry` ersetzt beim Neusetzen alle
 * Seiten des Eintrags, auch diese – der Editor fragt deshalb vorher nach.
 */
export function manualEntryPages(book: Pick<Book, 'pages'>, entryId: string): number {
  return book.pages.filter((p) => p.entryId === entryId && p.manual).length;
}

/**
 * Bringt eine geänderte Seitenfolge wieder in Ordnung: Füllseiten direkt vor dem Schluss so
 * anpassen, dass Mindestseiten und Vielfaches von 4 stimmen (Leerseiten zuerst entfernen, die
 * Momente-Seite zuletzt), frei berechnete Seiten spiegeln, die gegenüber `old` die Seite gewechselt
 * haben, und IDs vergeben (vorhandene bleiben).
 */
export function settlePages(pages: Page[], old: Page[], format: FormatPreset): Page[] {
  const pageW = pageSizeMm(format).w;
  const closingAt = pages.findIndex((p) => p.kind === 'closing');
  const head = closingAt >= 0 ? pages.slice(0, closingAt) : [...pages];
  const tail = closingAt >= 0 ? pages.slice(closingAt) : [];
  const fillers: Page[] = [];
  while (head.length > 0 && isFillerPage(head.at(-1)!)) fillers.unshift(head.pop()!);
  const content = head.length + tail.length;
  const need = targetPageCount(format, content) - content;
  while (fillers.length > need) {
    const blank = fillers.findLastIndex((p) => p.layoutId === 'blank');
    fillers.splice(blank >= 0 ? blank : fillers.length - 1, 1);
  }
  while (fillers.length < need) fillers.push({ id: '', kind: 'blank', layoutId: 'blank', slots: {}, manual: false });

  const oldIndex = new Map(old.map((p, i) => [p, i]));
  const moved = [...head, ...fillers, ...tail].map((p, k) => {
    const was = oldIndex.get(p);
    return was !== undefined && (k - was) % 2 !== 0 ? mirrorPage(p, pageW) : p;
  });
  return renumber(moved, old);
}

/** Vergibt IDs neu, behält aber vorhandene IDs unveränderter Seiten. */
function renumber(pages: Page[], old: Page[]): Page[] {
  const used = new Set<string>();
  const oldIds = new Set(old.map((p) => p.id));
  let n = old.length;
  const fresh = () => {
    let id: string;
    do id = `p${String(++n).padStart(3, '0')}`;
    while (oldIds.has(id) || used.has(id));
    return id;
  };
  return pages.map((p) => {
    const id = p.id && !used.has(p.id) ? p.id : fresh();
    used.add(id);
    return { ...p, id };
  });
}

export type PageAlternative = {
  /** Rang (0 = aktuell bestes Layout). */
  rank: number;
  score: number;
  signature: string;
  /** Rahmen je Slot-ID (nur Bilder; Kopf und Text bleiben). */
  frames: Record<string, Frame>;
  worstDpi: number;
};

/** Frei berechnete Bildseiten, deren Bilder das Mosaik neu aufteilen darf. */
export const IMAGE_PAGE_LAYOUTS = ['auto-photos', 'auto-day', 'auto-moments'] as const;

export function isImagePage(page: Pick<Page, 'layoutId'>): boolean {
  return (IMAGE_PAGE_LAYOUTS as readonly string[]).includes(page.layoutId);
}

/** Bild-Slots einer Seite als `[slotId, media]` in Slot-Reihenfolge. */
export function pageImageSlots(page: Pick<Page, 'slots'>): [string, string][] {
  return Object.entries(page.slots).flatMap(([id, s]) =>
    s.type === 'image' ? [[id, s.media] as [string, string]] : [],
  );
}

/** Höchstzahl Bilder auf einer Bildseite (Gewicht des Eintrags; Momente wie „normal“). */
export function imagePageCapacity(book: Pick<Book, 'entries'>, page: Pick<Page, 'layoutId' | 'entryId'>): number {
  const weight = (page.entryId && book.entries[page.entryId]?.weight) || 'normal';
  const rule = WEIGHT_RULES[weight];
  return page.layoutId === 'auto-day' ? rule.openerMax : rule.pageMax;
}

/** Ab dieser Bewertung gilt eine Aufteilung als unbrauchbar (Auflösung, extreme Ausschnitte). */
export const UNUSABLE_SCORE = 100;

/**
 * Bildfläche einer frei berechneten Bildseite in Koordinaten einer rechten Seite: Bildseiten und
 * Momente randabfallend über die ganze Seite (bis in den Bund), der Tagesauftakt unter dem Text.
 * Beim Auftakt zählt die Oberkante der vorhandenen Bilder, ohne Bilder die Unterkante von Text bzw.
 * Kopf (wie `planOpener`). `null`: kein Platz für Bilder (langer Text).
 */
function imageArea(ctx: Ctx, page: Page): { kind: GroupKind; area: RectMm } | null {
  if (page.layoutId !== 'auto-day') return { kind: 'photo', area: areaFor(ctx, 'photo', null)! };
  const imgs = pageImageSlots(page).flatMap(([id]) => (page.frames?.[id] ? [page.frames[id]] : []));
  let top: number;
  if (imgs.length > 0) top = Math.min(...imgs.map((f) => f.y));
  else {
    const half = halfRowMm(ctx.format);
    const text = page.frames?.text;
    const header = page.frames?.header;
    if (text) top = Math.ceil((text.y + text.h + TEXT_GAP_MM) / half) * half;
    else if (header) top = Math.ceil((header.y + header.h + 3 - 1) / half) * half;
    else return null;
    if (ctx.page.h - top < MIN_OPENER_MOSAIC_MM) return null;
  }
  return { kind: 'opener', area: areaFor(ctx, 'opener', top)! };
}

/** Eine Aufteilung für eine Bildseite, Rahmen bereits für deren Seite (links/rechts) gespiegelt. */
export type ImagePageLayout = { frames: Frame[]; score: number; signature: string; worstDpi: number };

/**
 * Rangliste der Aufteilungen, wenn auf der Bildseite `page` an Position `pageIndex` die Bilder
 * `media` (in dieser Reihenfolge) liegen sollen. Die Fläche kommt von der Seite selbst (siehe
 * `imageArea`), die Rahmen sind für `pageSide(pageIndex)` gespiegelt. Leer, wenn die Seite keine
 * Bildseite ist, ein Bild nicht (mehr) zum Buch gehört oder kein Platz für Bilder ist.
 */
export function rankImagePage(
  book: Book,
  trip: TripDetail,
  page: Page,
  pageIndex: number,
  media: readonly string[],
  opts: LayoutOptions & { limit?: number } = {},
): ImagePageLayout[] {
  if (!isImagePage(page) || media.length === 0) return [];
  const ctx = makeCtx(book, trip, opts);
  const byKey = new Map<string, Img>();
  for (const e of trip.entries) for (const img of entryImages(book, e)) byKey.set(img.key, img);
  const imgs = media.map((m) => byKey.get(m));
  if (imgs.some((i) => !i)) return [];
  const where = imageArea(ctx, page);
  if (!where) return [];
  const side = pageSide(pageIndex);
  const weight = (page.entryId && book.entries[page.entryId]?.weight) || 'normal';
  return rankGroup(ctx, where.kind, imgs as Img[], where.area, weight, [], opts.limit ?? 1).map((g) => ({
    frames: g.frames.map((f) => frame(mirrorRect(f, ctx.page.w, side))),
    score: g.score,
    signature: g.signature,
    worstDpi: g.worstDpi,
  }));
}

/**
 * Rangliste der Aufteilungen für die Bilder einer frei berechneten Bildseite (`auto-photos`,
 * `auto-day`, `auto-moments`): gleiche Bilder, gleiche Fläche, verschiedene Aufteilungen.
 * Platz 0 ist die beste Variante; der Editor zeigt die übrigen als „Alternativen“.
 * Andere Bildzahlen: `fewerImagesOption` und `pullImageToPage` (imageMoves.ts).
 */
export function pageAlternatives(
  book: Book,
  trip: TripDetail,
  pageId: string,
  opts: LayoutOptions & { limit?: number } = {},
): PageAlternative[] {
  const index = book.pages.findIndex((p) => p.id === pageId);
  const page = book.pages[index];
  if (!page) return [];
  const slots = pageImageSlots(page);
  const ranked = rankImagePage(
    book,
    trip,
    page,
    index,
    slots.map(([, m]) => m),
    { ...opts, limit: opts.limit ?? 6 },
  );
  return ranked.map((g, rank) => {
    const frames: Record<string, Frame> = {};
    slots.forEach(([id], i) => (frames[id] = g.frames[i]!));
    return { rank, score: g.score, signature: g.signature, frames, worstDpi: g.worstDpi };
  });
}

/** Übernimmt eine Alternative (nur Bildrahmen der Seite); die Seite gilt danach als manuell. */
export function applyAlternative(book: Book, pageId: string, alt: PageAlternative): Book {
  return {
    ...book,
    pages: book.pages.map((p) =>
      p.id === pageId ? { ...p, frames: { ...(p.frames ?? {}), ...alt.frames }, manual: true } : p,
    ),
  };
}

/** Ist das Layout eine frei berechnete Seite des Auto-Layouts? */
export function isAutoLayout(layoutId: string): boolean {
  return !!getLayout(layoutId)?.dynamic;
}
