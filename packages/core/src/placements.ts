// Bildplatzierungen eines Buchs mit effektiver Auflösung (Grundlage für dpi-Signal und Preflight).

import type { Book } from './book.ts';
import { getFormat, pageSide } from './formats.ts';
import { dpiLevel, fitImage, type DpiLevel } from './imageFit.ts';
import { getLayout, imageFitFrameMm } from './layouts.ts';
import type { MediaItem, TripDetail } from './trip.ts';

/** Bilder eines Trips nach Schlüssel `<entryId>/<name>` (wie in `Book.media` und Bild-Slots). */
export function mediaIndex(trip: TripDetail): Map<string, MediaItem & { entryId: string }> {
  const map = new Map<string, MediaItem & { entryId: string }>();
  for (const entry of trip.entries) {
    for (const m of entry.media) map.set(`${entry.id}/${m.name}`, { ...m, entryId: entry.id });
  }
  return map;
}

export type Placement = {
  pageIndex: number;
  slotId: string;
  media: string;
  dpi: number;
  level: DpiLevel;
};

export type PlacementProblem = { pageIndex: number; slotId: string; problem: 'layout-unknown' | 'media-missing' };

export function imagePlacements(
  book: Book,
  trip: TripDetail,
): { placements: Placement[]; problems: PlacementProblem[] } {
  const format = getFormat(book.formatId);
  const media = mediaIndex(trip);
  const placements: Placement[] = [];
  const problems: PlacementProblem[] = [];
  book.pages.forEach((page, pageIndex) => {
    const layout = getLayout(page.layoutId);
    if (!layout) {
      problems.push({ pageIndex, slotId: '', problem: 'layout-unknown' });
      return;
    }
    for (const slotDef of layout.slots) {
      const slot = page.slots[slotDef.id];
      if (slotDef.kind !== 'image' || slot?.type !== 'image') continue;
      const item = media.get(slot.media);
      if (!item) {
        problems.push({ pageIndex, slotId: slotDef.id, problem: 'media-missing' });
        continue;
      }
      const frame = imageFitFrameMm(format, slotDef, pageSide(pageIndex));
      const { dpi } = fitImage({ frame, image: item, zoom: slot.zoom });
      placements.push({ pageIndex, slotId: slotDef.id, media: slot.media, dpi, level: dpiLevel(dpi, format) });
    }
  });
  return { placements, problems };
}
