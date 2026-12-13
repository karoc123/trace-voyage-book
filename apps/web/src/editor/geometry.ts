// Geometrie für Trefferflächen und Ausschnittmodus. Rein (ohne DOM), mm in Seitenkoordinaten
// inklusive Beschnitt – dieselben Rahmen, die `<BookPage>` zeichnet.

import {
  dpiLevel,
  fitImage,
  getFormat,
  imageFitFrameMm,
  pageLayout,
  pageSide,
  slotFrameMm,
  type Book,
  type DpiLevel,
  type FocalPoint,
  type MediaItem,
  type RectMm,
} from '@tvb/core';

export type SlotGeom = {
  slotId: string;
  kind: 'image' | 'text' | 'entryHeader' | 'map';
  /** Sichtbarer Rahmen auf der Seite. */
  frame: RectMm;
  /** Rahmen, auf den das Bild eingepasst wird (Panorama: ganze Doppelseite). */
  fitFrame: RectMm;
  media?: string;
  zoom?: number;
  offset?: { x: number; y: number };
  dpi?: number;
  level?: DpiLevel;
};

export type MediaLookup = ReadonlyMap<string, MediaItem>;

export function pageSlots(book: Book, pageIndex: number, media: MediaLookup): SlotGeom[] {
  const page = book.pages[pageIndex];
  const layout = page ? pageLayout(page) : undefined;
  if (!page || !layout) return [];
  const format = getFormat(book.formatId);
  const side = pageSide(pageIndex);
  return layout.slots.map((def) => {
    const geom: SlotGeom = {
      slotId: def.id,
      kind: def.kind,
      frame: slotFrameMm(format, def, side),
      fitFrame: imageFitFrameMm(format, def, side),
    };
    const slot = page.slots[def.id];
    if (def.kind === 'image' && slot?.type === 'image') {
      geom.media = slot.media;
      geom.zoom = slot.zoom;
      geom.offset = slot.offset;
      const item = media.get(slot.media);
      if (item) {
        const { dpi } = fitImage({ frame: geom.fitFrame, image: item, zoom: slot.zoom });
        geom.dpi = dpi;
        geom.level = dpiLevel(dpi, format);
      }
    }
    return geom;
  });
}

export type CropState = {
  frame: { w: number; h: number };
  image: { width: number; height: number };
  focal: FocalPoint;
  zoom: number;
  offset: { x: number; y: number };
};

/** Bereich, in dem die Bildmitte liegen darf, ohne dass Ränder sichtbar werden (Bildanteile). */
function centerRange(s: CropState) {
  const fit = fitImage({ frame: s.frame, image: s.image, zoom: s.zoom });
  const hx = Math.min(0.5, s.frame.w / (2 * fit.w));
  const hy = Math.min(0.5, s.frame.h / (2 * fit.h));
  return { x: [hx, 1 - hx] as const, y: [hy, 1 - hy] as const, w: fit.w, h: fit.h };
}

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));

/** Bildpunkt (Anteile), der in der Rahmenmitte liegt. */
export function cropCenter(s: CropState): FocalPoint {
  const r = centerRange(s);
  return {
    x: clamp(s.focal.x + s.offset.x, r.x),
    y: clamp(s.focal.y + s.offset.y, r.y),
  };
}

function withCenter(s: CropState, c: FocalPoint, zoom = s.zoom): CropState {
  const next = { ...s, zoom };
  const r = centerRange(next);
  const x = clamp(c.x, r.x);
  const y = clamp(c.y, r.y);
  return { ...next, offset: { x: x - s.focal.x, y: y - s.focal.y } };
}

/** Bild um (dx, dy) mm verschieben (wie mit dem Finger gezogen). */
export function panCrop(s: CropState, dxMm: number, dyMm: number): CropState {
  const c = cropCenter(s);
  const r = centerRange(s);
  return withCenter(s, { x: c.x - dxMm / r.w, y: c.y - dyMm / r.h });
}

export const MAX_ZOOM = 4;

/** Zoom ändern, die Bildmitte bleibt (soweit möglich) stehen. */
export function zoomCrop(s: CropState, zoom: number): CropState {
  return withCenter(s, cropCenter(s), Math.min(MAX_ZOOM, Math.max(1, zoom)));
}

/** Effektive dpi beim aktuellen Zoom. */
export function cropDpi(s: CropState): number {
  return fitImage({ frame: s.frame, image: s.image, zoom: s.zoom }).dpi;
}
