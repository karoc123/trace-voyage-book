// Hart kodiertes Beispielbuch für den Durchstich Druck (PLAN.md 10, Phase 2).
//
// Erzeugt aus einem Trip immer genau 40 Seiten mit allen Seitentypen, die der Druck beherrschen muss:
// Titel mit randabfallendem Bild und eingerechneter Abdunklung, Eintragsseiten mit Tageskopf und Text,
// zweispaltige Textseiten (Silbentrennung), Mosaike, randabfallende Bilder, ein Doppelseiten-Panorama,
// Leerseiten und die Schlussseite mit freier Barcode-Zone. Die Regeln sind bewusst einfach; das
// eigentliche Auto-Layout kommt in Phase 3 und ersetzt diesen Baustein.

import { createBook, type Book, type Page, type Slot } from './book.ts';
import { getFormat, pageSizeMm, type FormatId } from './formats.ts';
import { fitImage } from './imageFit.ts';
import { entryTextParts } from './textParts.ts';
import type { MediaItem, TripDetail } from './trip.ts';

export const DEMO_PAGE_COUNT = 40;

type Img = MediaItem & { entryId: string };

const isLandscape = (m: MediaItem) => m.width > m.height;

function imageSlot(m: Img): Slot {
  return { type: 'image', media: `${m.entryId}/${m.name}`, zoom: 1, offset: { x: 0, y: 0 } };
}

/** Bildanzahlen je Folgeseite: möglichst Sechser- und Viererseiten, keine Einzelreste. */
export function chunkSizes(count: number): number[] {
  const out: number[] = [];
  let r = count;
  while (r > 0) {
    const take = r >= 8 || r === 6 ? 6 : r === 7 ? 3 : r === 5 ? 2 : r;
    out.push(take);
    r -= take;
  }
  return out;
}

const MOSAIC_FOR: Record<number, string> = { 2: 'mosaic-2', 3: 'mosaic-3', 4: 'mosaic-4', 6: 'mosaic-6' };

export type DemoBookInput = { id: string; trip: TripDetail; formatId?: FormatId; now?: Date };

export function buildDemoBook(input: DemoBookInput): Book {
  const { trip } = input;
  const book = createBook({
    id: input.id,
    trip,
    title: trip.title,
    subtitle: 'Durchstich Druck – Beispielbuch mit 40 Seiten',
    ...(input.formatId ? { formatId: input.formatId } : {}),
    ...(input.now ? { now: input.now } : {}),
  });
  const format = getFormat(book.formatId);
  const pageMm = pageSizeMm(format);
  const pages: Page[] = [];
  const add = (kind: Page['kind'], layoutId: string, slots: Record<string, Slot> = {}, entryId?: string) => {
    const page: Page = { id: `p${String(pages.length + 1).padStart(3, '0')}`, kind, layoutId, slots, manual: false };
    if (entryId !== undefined) page.entryId = entryId;
    pages.push(page);
  };
  const singleImagePage = (m: Img) => {
    if (isLandscape(m)) return add('entry', 'image-bleed-top', { img1: imageSlot(m) }, m.entryId);
    const dpi = fitImage({ frame: pageMm, image: m }).dpi;
    if (dpi >= format.dpiBad) return add('entry', 'image-bleed-full', { img1: imageSlot(m) }, m.entryId);
    return add('entry', 'mosaic-2', { img1: imageSlot(m), img2: { type: 'empty' } }, m.entryId);
  };

  const all: Img[] = trip.entries.flatMap((e) => e.media.map((m) => ({ ...m, entryId: e.id })));

  // 1: Titel – das Bild mit der besten Auflösung auf voller Seite.
  const titleImage = [...all].sort(
    (a, b) => fitImage({ frame: pageMm, image: b }).dpi - fitImage({ frame: pageMm, image: a }).dpi,
  )[0];
  add('title', 'title-image', titleImage ? { image: imageSlot(titleImage) } : {});
  // 2: Rückseite des Titels bleibt leer.
  add('blank', 'blank');

  let panoramaDone = false;
  for (const entry of trip.entries) {
    const queue: Img[] = entry.media.map((m) => ({ ...m, entryId: entry.id }));
    const parts = entryTextParts(entry.blocks);
    const head = { header: { type: 'entryHeader' } as const, text: { type: 'text', part: 0 } as const };

    if (queue.length === 0) {
      add('entry', 'entry-text-only', head, entry.id);
    } else if (queue.length === 1 || queue.length === 3 || isLandscape(queue[0]!)) {
      add('entry', 'entry-text-1', { ...head, img1: imageSlot(queue.shift()!) }, entry.id);
    } else {
      add(
        'entry',
        'entry-text-2',
        { ...head, img1: imageSlot(queue.shift()!), img2: imageSlot(queue.shift()!) },
        entry.id,
      );
    }
    for (let part = 1; part < parts.length; part++) {
      add('entry', 'text-2col', { text: { type: 'text', part } }, entry.id);
    }

    // Ein Panorama über die Doppelseite, beim ersten Eintrag mit vielen Bildern und einem Querformat.
    const panoIndex = queue.findIndex(isLandscape);
    if (!panoramaDone && queue.length >= 8 && panoIndex >= 0) {
      const [pano] = queue.splice(panoIndex, 1) as [Img];
      // Linke Hälfte muss auf einer geraden Seite (links) stehen.
      if ((pages.length + 1) % 2 === 1) singleImagePage(queue.shift()!);
      add('entry', 'panorama-left', { img1: imageSlot(pano) }, entry.id);
      add('entry', 'panorama-right', { img1: imageSlot(pano) }, entry.id);
      panoramaDone = true;
    }

    for (const size of chunkSizes(queue.length)) {
      const chunk = queue.splice(0, size);
      if (size === 1) {
        singleImagePage(chunk[0]!);
        continue;
      }
      const slots: Record<string, Slot> = {};
      chunk.forEach((m, i) => (slots[`img${i + 1}`] = imageSlot(m)));
      add('entry', MOSAIC_FOR[size]!, slots, entry.id);
    }
  }

  // Genau 40 Seiten: kürzen oder mit Leerseiten auffüllen, die letzte ist die Schlussseite.
  pages.splice(DEMO_PAGE_COUNT - 1);
  const last = pages.at(-1);
  if (last?.layoutId === 'panorama-left') pages.pop();
  while (pages.length < DEMO_PAGE_COUNT - 1) add('blank', 'blank');
  add('closing', 'closing');
  return { ...book, pages };
}
