// Seiten-Operationen des Editors (PLAN.md 6, Reiter „Seite“): einfügen, löschen, verschieben.
//
// Alle Funktionen sind rein (Book → Book). Danach gleicht `settlePages` die Füllseiten vor dem
// Schluss aus, damit Mindestseiten und Vielfaches von 4 stimmen, und spiegelt frei berechnete
// Seiten, die durch die Verschiebung die Seite (links/rechts) gewechselt haben.

import { entryImages, settlePages } from './autoBook.ts';
import type { Book, Page } from './book.ts';
import { getFormat } from './formats.ts';
import type { TripDetail } from './trip.ts';

export type InsertKind = 'image' | 'blank';

/** Seiten, die nicht gelöscht oder verschoben werden dürfen (Titel vorn, Schluss hinten). */
export function isFixedPage(page: Page): boolean {
  return page.kind === 'title' || page.kind === 'closing';
}

/**
 * Fügt nach `afterPageId` eine Seite ein: `image` = randabfallendes Einzelbild (Hauptbild des
 * Eintrags der Nachbarseite, im Editor tauschbar), `blank` = Leerseite. Die neue Seite gilt als
 * manuell und wird nicht als Füllseite entfernt. Beim Neusetzen eines Eintrags (`relayoutEntry`)
 * bleibt sie aber NICHT erhalten: Die Bildseite gehört zum Eintrag und wird wie alle seine Seiten
 * (auch manuelle) durch den neuen Vorschlag ersetzt. Nur die Leerseite gehört zu keinem Eintrag.
 */
export function insertPage(book: Book, trip: TripDetail, afterPageId: string, kind: InsertKind): Book {
  const at = book.pages.findIndex((p) => p.id === afterPageId);
  if (at < 0) throw new Error(`Seite ${afterPageId} nicht gefunden`);
  const ref = book.pages[at]!;
  const insertAt = ref.kind === 'closing' ? at : at + 1;
  let page: Page = { id: '', kind: 'blank', layoutId: 'blank', slots: {}, manual: true };
  if (kind === 'image') {
    const entry = trip.entries.find((e) => e.id === ref.entryId) ?? trip.entries.find((e) => e.media.length > 0);
    const images = entry ? entryImages(book, entry) : [];
    const img = images.find((m) => m.hero) ?? images[0];
    if (img && entry) {
      page = {
        id: '',
        kind: 'entry',
        entryId: entry.id,
        layoutId: 'image-bleed-full',
        slots: { img1: { type: 'image', media: img.key, zoom: 1, offset: { x: 0, y: 0 } } },
        manual: true,
      };
    }
  }
  const pages = [...book.pages.slice(0, insertAt), page, ...book.pages.slice(insertAt)];
  return { ...book, pages: settlePages(pages, book.pages, getFormat(book.formatId)) };
}

/** Löscht eine Seite (nicht Titel/Schluss); fehlende Seiten füllt der Ausgleich mit Leerseiten. */
export function removePage(book: Book, pageId: string): Book {
  const page = book.pages.find((p) => p.id === pageId);
  if (!page || isFixedPage(page)) return book;
  const pages = book.pages.filter((p) => p !== page);
  return { ...book, pages: settlePages(pages, book.pages, getFormat(book.formatId)) };
}

/** Verschiebt eine Seite um `delta` Plätze (nicht vor den Titel, nicht hinter den Schluss). */
export function movePage(book: Book, pageId: string, delta: number): Book {
  const from = book.pages.findIndex((p) => p.id === pageId);
  const page = book.pages[from];
  if (!page || isFixedPage(page) || delta === 0) return book;
  const first = book.pages.findIndex((p) => !isFixedPage(p));
  const closing = book.pages.findIndex((p) => p.kind === 'closing');
  const last = (closing >= 0 ? closing : book.pages.length) - 1;
  const to = Math.min(last, Math.max(first, from + delta));
  if (to === from) return book;
  const pages = book.pages.filter((p) => p !== page);
  pages.splice(to, 0, page);
  const marked = pages.map((p) => (p === page && !p.manual ? { ...p, manual: true } : p));
  // Die verschobene Seite ist ein neues Objekt; für die Spiegelung zählt ihr alter Platz.
  const old = book.pages.map((p) => (p === page ? marked[to]! : p));
  return { ...book, pages: settlePages(marked, old, getFormat(book.formatId)) };
}
