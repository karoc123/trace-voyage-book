// Seiten-Layouts als Slot-Listen auf einem 12×12-Raster (PLAN.md 5.1).
//
// Phase 2 (Durchstich Druck) bringt nur eine kleine, feste Auswahl mit, die alle Seitentypen des
// Drucks abdeckt (randabfallend, Mosaik, Text ein- und zweispaltig, Doppelseiten-Panorama). Die
// eigentliche Layout-Bibliothek mit Bewertungsfunktion folgt in Phase 3.
//
// Koordinaten: Das Raster liegt im Satzspiegel (Endformat minus Sicherheitsränder), Steg 2 mm.
// Spalten zählen vom Bund aus (Spalte 0 liegt am Bund). Auf rechten Seiten ist das links, auf linken
// Seiten wird automatisch gespiegelt. `bleed` zieht die genannten Kanten bis an den Seitenrand
// inklusive Beschnitt.

import type { Page } from './book.ts';
import type { FormatPreset } from './formats.ts';
import { pageSizeMm } from './formats.ts';

export type Edge = 'top' | 'bottom' | 'inner' | 'outer';
export type GridRect = { col: number; row: number; cols: number; rows: number };
export type Side = 'left' | 'right';

export type LayoutSlot = {
  id: string;
  kind: 'image' | 'text' | 'entryHeader' | 'map';
  grid: GridRect;
  /** Frei berechneter Rahmen (Seitenkoordinaten inkl. Beschnitt); hat Vorrang vor `grid`/`bleed`. */
  frame?: RectMm;
  bleed?: Edge[];
  /** Nur Text: Spaltenzahl. */
  columns?: 1 | 2;
  /**
   * Nur Bild: Teil eines Doppelseiten-Panoramas. Das Bild wird auf die ganze Doppelseite eingepasst,
   * jede Seite zeigt ihre Hälfte (inklusive Beschnitt am Bund).
   */
  spread?: Side;
};

export type LayoutTemplate = {
  id: string;
  label: string;
  slots: LayoutSlot[];
  /** Seitenzahl außen unten zeigen (wenn im Buch eingeschaltet). */
  pageNumber: boolean;
  /** Slots kommen aus `page.frames` (Auto-Layout), nicht aus `slots`. */
  dynamic?: boolean;
};

export const GRID = { cols: 12, rows: 12, gutterMm: 2 } as const;

const FULL: GridRect = { col: 0, row: 0, cols: 12, rows: 12 };
const ALL_EDGES: Edge[] = ['top', 'bottom', 'inner', 'outer'];

function header(): LayoutSlot {
  return { id: 'header', kind: 'entryHeader', grid: { col: 0, row: 0, cols: 12, rows: 2 } };
}

const LAYOUT_LIST: LayoutTemplate[] = [
  {
    id: 'title-image',
    label: 'Titel mit Bild',
    pageNumber: false,
    slots: [{ id: 'image', kind: 'image', grid: FULL, bleed: ALL_EDGES }],
  },
  { id: 'blank', label: 'Leerseite', pageNumber: false, slots: [] },
  { id: 'closing', label: 'Schlussseite', pageNumber: false, slots: [] },
  {
    id: 'entry-text-only',
    label: 'Tageskopf und Text',
    pageNumber: true,
    slots: [header(), { id: 'text', kind: 'text', grid: { col: 0, row: 2, cols: 12, rows: 10 }, columns: 2 }],
  },
  {
    id: 'entry-text-1',
    label: 'Tageskopf, Text, Bild randabfallend unten',
    pageNumber: false,
    slots: [
      header(),
      { id: 'text', kind: 'text', grid: { col: 0, row: 2, cols: 12, rows: 4 }, columns: 2 },
      { id: 'img1', kind: 'image', grid: { col: 0, row: 6, cols: 12, rows: 6 }, bleed: ['bottom', 'inner', 'outer'] },
    ],
  },
  {
    id: 'entry-text-2',
    label: 'Tageskopf, Text, zwei Bilder',
    pageNumber: true,
    slots: [
      header(),
      { id: 'text', kind: 'text', grid: { col: 0, row: 2, cols: 12, rows: 4 }, columns: 2 },
      { id: 'img1', kind: 'image', grid: { col: 0, row: 6, cols: 6, rows: 6 } },
      { id: 'img2', kind: 'image', grid: { col: 6, row: 6, cols: 6, rows: 6 } },
    ],
  },
  {
    id: 'text-2col',
    label: 'Textseite zweispaltig',
    pageNumber: true,
    slots: [{ id: 'text', kind: 'text', grid: FULL, columns: 2 }],
  },
  {
    id: 'image-bleed-full',
    label: 'Ein Bild, randabfallend',
    pageNumber: false,
    slots: [{ id: 'img1', kind: 'image', grid: FULL, bleed: ALL_EDGES }],
  },
  {
    id: 'image-bleed-top',
    label: 'Querformat oben randabfallend',
    pageNumber: true,
    slots: [
      { id: 'img1', kind: 'image', grid: { col: 0, row: 0, cols: 12, rows: 8 }, bleed: ['top', 'inner', 'outer'] },
    ],
  },
  {
    id: 'mosaic-2',
    label: 'Zwei Bilder nebeneinander',
    pageNumber: true,
    slots: [
      { id: 'img1', kind: 'image', grid: { col: 0, row: 0, cols: 6, rows: 12 } },
      { id: 'img2', kind: 'image', grid: { col: 6, row: 0, cols: 6, rows: 12 } },
    ],
  },
  {
    id: 'mosaic-3',
    label: 'Ein großes, zwei kleine Bilder',
    pageNumber: true,
    slots: [
      { id: 'img1', kind: 'image', grid: { col: 5, row: 0, cols: 7, rows: 12 } },
      { id: 'img2', kind: 'image', grid: { col: 0, row: 0, cols: 5, rows: 6 } },
      { id: 'img3', kind: 'image', grid: { col: 0, row: 6, cols: 5, rows: 6 } },
    ],
  },
  {
    id: 'mosaic-4',
    label: 'Vier Bilder',
    pageNumber: true,
    slots: [
      { id: 'img1', kind: 'image', grid: { col: 0, row: 0, cols: 6, rows: 6 } },
      { id: 'img2', kind: 'image', grid: { col: 6, row: 0, cols: 6, rows: 6 } },
      { id: 'img3', kind: 'image', grid: { col: 0, row: 6, cols: 6, rows: 6 } },
      { id: 'img4', kind: 'image', grid: { col: 6, row: 6, cols: 6, rows: 6 } },
    ],
  },
  {
    id: 'mosaic-6',
    label: 'Sechs Bilder',
    pageNumber: true,
    slots: [0, 1, 2].flatMap((r) => [
      { id: `img${r * 2 + 1}`, kind: 'image' as const, grid: { col: 0, row: r * 4, cols: 6, rows: 4 } },
      { id: `img${r * 2 + 2}`, kind: 'image' as const, grid: { col: 6, row: r * 4, cols: 6, rows: 4 } },
    ]),
  },
  // Frei berechnete Layouts des Auto-Layouts (Mosaik-Engine); Rahmen stehen in `page.frames`.
  { id: 'auto-title', label: 'Titelseite (frei)', pageNumber: false, slots: [], dynamic: true },
  { id: 'auto-stats', label: 'Reise in Zahlen (frei)', pageNumber: false, slots: [], dynamic: true },
  { id: 'auto-map', label: 'Übersichtskarte (frei)', pageNumber: false, slots: [], dynamic: true },
  { id: 'auto-day', label: 'Tagesauftakt mit Mosaik (frei)', pageNumber: false, slots: [], dynamic: true },
  { id: 'auto-text', label: 'Tageskopf und Text (frei)', pageNumber: true, slots: [], dynamic: true },
  { id: 'auto-photos', label: 'Bildmosaik (frei)', pageNumber: false, slots: [], dynamic: true },
  { id: 'auto-closing', label: 'Schlussseite (frei)', pageNumber: false, slots: [], dynamic: true },
  { id: 'auto-closing-plain', label: 'Schlussseite (leer, Barcode-Zone)', pageNumber: false, slots: [], dynamic: true },
  { id: 'auto-travelers', label: 'Reisende (frei)', pageNumber: false, slots: [], dynamic: true },
  { id: 'auto-moments', label: 'Momente (frei)', pageNumber: false, slots: [], dynamic: true },
  { id: 'auto-chapter', label: 'Kapitelseite (frei)', pageNumber: false, slots: [], dynamic: true },
  {
    id: 'panorama-left',
    label: 'Panorama über die Doppelseite (links)',
    pageNumber: false,
    slots: [{ id: 'img1', kind: 'image', grid: FULL, bleed: ALL_EDGES, spread: 'left' }],
  },
  {
    id: 'panorama-right',
    label: 'Panorama über die Doppelseite (rechts)',
    pageNumber: false,
    slots: [{ id: 'img1', kind: 'image', grid: FULL, bleed: ALL_EDGES, spread: 'right' }],
  },
];

export const LAYOUTS: ReadonlyMap<string, LayoutTemplate> = new Map(LAYOUT_LIST.map((l) => [l.id, l]));

export function getLayout(id: string): LayoutTemplate | undefined {
  return LAYOUTS.get(id);
}

export type RectMm = { x: number; y: number; w: number; h: number };

/**
 * Layout einer konkreten Seite: Raster-Layouts direkt aus der Bibliothek, frei berechnete Layouts
 * mit Slots aus `page.frames` (Art aus dem Slot-Typ).
 */
export function pageLayout(page: Pick<Page, 'layoutId' | 'slots' | 'frames'>): LayoutTemplate | undefined {
  const base = getLayout(page.layoutId);
  if (!base?.dynamic) return base;
  const slots: LayoutSlot[] = [];
  for (const [id, f] of Object.entries(page.frames ?? {})) {
    const type = page.slots[id]?.type;
    const kind: LayoutSlot['kind'] =
      type === 'text' ? 'text' : type === 'entryHeader' ? 'entryHeader' : type === 'map' ? 'map' : 'image';
    const slot: LayoutSlot = {
      id,
      kind,
      grid: { col: 0, row: 0, cols: 12, rows: 12 },
      frame: { x: f.x, y: f.y, w: f.w, h: f.h },
    };
    if (f.columns) slot.columns = f.columns;
    slots.push(slot);
  }
  return { ...base, slots };
}

/** Satzspiegel einer Seite in Seitenkoordinaten (Ursprung oben links an der Beschnittkante). */
export function contentBoxMm(format: FormatPreset, side: Side): RectMm {
  const { bleedMm: b, safeMm: s, trimMm: t } = format;
  const left = side === 'right' ? s.inner : s.outer;
  return { x: b + left, y: b + s.top, w: t.w - s.inner - s.outer, h: t.h - s.top - s.bottom };
}

/** Rahmen eines Slots in mm, Seitenkoordinaten inklusive Beschnitt. */
export function slotFrameMm(format: FormatPreset, slot: LayoutSlot, side: Side): RectMm {
  if (slot.frame) return slot.frame;
  const box = contentBoxMm(format, side);
  const g = GRID.gutterMm;
  const cellW = (box.w - (GRID.cols - 1) * g) / GRID.cols;
  const cellH = (box.h - (GRID.rows - 1) * g) / GRID.rows;
  const { col, row, cols, rows } = slot.grid;
  const leftCol = side === 'right' ? col : GRID.cols - col - cols;
  let x = box.x + leftCol * (cellW + g);
  let y = box.y + row * (cellH + g);
  let right = x + cols * cellW + (cols - 1) * g;
  let bottom = y + rows * cellH + (rows - 1) * g;

  const page = pageSizeMm(format);
  const bleed = new Set(slot.bleed ?? []);
  const leftEdge: Edge = side === 'right' ? 'inner' : 'outer';
  const rightEdge: Edge = side === 'right' ? 'outer' : 'inner';
  if (bleed.has('top')) y = 0;
  if (bleed.has('bottom')) bottom = page.h;
  if (bleed.has(leftEdge)) x = 0;
  if (bleed.has(rightEdge)) right = page.w;
  return { x, y, w: right - x, h: bottom - y };
}

/**
 * Rahmen, auf den ein Bild eingepasst wird. Normalerweise der Slot selbst; beim Panorama die ganze
 * Doppelseite, verschoben so, dass die Seite ihren Teil zeigt (Seitenkoordinaten).
 */
export function imageFitFrameMm(format: FormatPreset, slot: LayoutSlot, side: Side): RectMm {
  if (!slot.spread) return slotFrameMm(format, slot, side);
  const { trimMm: t, bleedMm: b } = format;
  // Doppelseite: links Beschnitt + Endformat, rechts Endformat + Beschnitt; der Bund liegt bei b + t.w.
  const spread = { w: 2 * t.w + 2 * b, h: t.h + 2 * b };
  // Die rechte Seite beginnt (mit ihrem eigenen Beschnitt) 3 mm vor dem Bund.
  const x = slot.spread === 'left' ? 0 : -t.w;
  return { x, y: 0, w: spread.w, h: spread.h };
}
