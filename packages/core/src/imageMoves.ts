// Bildzahl einer frei berechneten Bildseite ändern (Editor, Reiter „Layout“ und „Bilder“).
//
// `pageAlternatives` teilt nur dieselben Bilder anders auf. Hier wandern Bilder zwischen den Seiten
// eines Eintrags, ohne dass eines das Buch verlässt:
//   - `fewerImagesOption` / `removeImageFromPage`: ein Bild weniger. Das verdrängte Bild rückt auf
//     die nächste Bildseite desselben Eintrags (die neu aufgeteilt wird) oder, wenn die voll ist
//     oder es dort nicht gut aussieht, auf eine neue Bildseite direkt danach. Auf der Momente-Seite
//     (Hauptbilder, die ohnehin auf ihren Eintragsseiten stehen) fällt es einfach weg.
//   - `pullImageCheck` / `pullImageToPage`: ein Bild des Eintrags von seiner Seite auf diese holen
//     (ausgeschlossene Bilder werden dabei wieder aufgenommen). Die Quellseite wird neu aufgeteilt;
//     eine leere Bildseite fällt weg.
//
// Alle betroffenen Seiten werden mit dem besten Mosaik für ihren endgültigen Platz (links/rechts)
// neu aufgeteilt und gelten danach als manuell. Bildausschnitte (Zoom, Verschiebung) bleiben wie bei
// `applyAlternative` erhalten. `settlePages` gleicht danach Füllseiten aus und spiegelt Seiten, die
// durch eine eingefügte oder entfallene Seite die Seite gewechselt haben.
//
// Verhalten beim Neusetzen: `relayoutEntry` (Gewicht, Hauptbild, Ausschluss, Text) ersetzt alle
// Seiten des Eintrags – auch manuelle – durch einen neuen Vorschlag aus dem `EntryState`. Die
// Verteilung der Bilder auf die Seiten geht dabei verloren und wird neu berechnet; kein Bild geht
// verloren, weil hier nichts in `excludedMedia` landet. Ein per „Auf diese Seite holen“ wieder
// aufgenommenes Bild bleibt aufgenommen.

import {
  imagePageCapacity,
  isImagePage,
  pageImageSlots,
  rankImagePage,
  settledPageCount,
  settlePages,
  UNUSABLE_SCORE,
  type ImagePageLayout,
  type LayoutOptions,
  type PageAlternative,
} from './autoBook.ts';
import type { Book, EntryState, Frame, Page, Slot } from './book.ts';
import { getFormat } from './formats.ts';
import type { TripDetail } from './trip.ts';

/** Wohin das verdrängte Bild wandert. */
export type FewerTarget =
  | { kind: 'page'; pageId: string }
  /** Neue Bildseite direkt nach der Seite. */
  | { kind: 'new' }
  /** Nur Momente-Seite: das Bild steht weiter auf seiner Eintragsseite. */
  | { kind: 'drop' };

export type FewerImagesOption = {
  /** Bild, das die Seite verlässt. */
  media: string;
  /** Slot-ID des Bildes auf der Seite. */
  slotId: string;
  /** Bilder auf der Seite danach. */
  count: number;
  /** Rangliste für die verbleibenden Bilder (Rahmen je bisheriger Slot-ID). */
  alternatives: PageAlternative[];
  target: FewerTarget;
  /**
   * Seitenzahl des Buches danach. Eine neue Bildseite kann eine Füllseite ersetzen (gleich viele
   * Seiten) oder das Buch auf das nächste Vielfache wachsen lassen (z. B. 40 → 44).
   */
  pages: number;
};

const entryOf = (media: string) => media.slice(0, media.indexOf('/'));

function heroKey(book: Book, page: Page): string | undefined {
  if (!page.entryId) return undefined;
  const h = book.entries[page.entryId]?.heroMedia;
  return h ? (h.includes('/') ? h : `${page.entryId}/${h}`) : undefined;
}

/**
 * Welches Bild weicht, wenn die Seite ein Bild weniger bekommt: `prefer`, sonst das Bild mit dem
 * kleinsten Rahmen (wirkt am wenigsten). Nie das Hauptbild des Eintrags; ohne gesetztes Hauptbild
 * auch nicht das erste Bild auf dem Tagesauftakt (dort steht der Ersatz für das Hauptbild).
 */
/** Das Bild, das die Seite trägt: Hauptbild des Eintrags, sonst das erste Bild des Tagesauftakts. */
function protectedMedia(book: Book, page: Page): string | undefined {
  if (page.layoutId === 'auto-moments') return undefined;
  const slots = pageImageSlots(page);
  const hero = heroKey(book, page);
  if (hero && slots.some(([, m]) => m === hero)) return hero;
  return page.layoutId === 'auto-day' ? slots[0]?.[1] : hero;
}

function pickVictim(book: Book, page: Page, prefer?: string): [string, string] | undefined {
  const slots = pageImageSlots(page);
  const protectedKey = protectedMedia(book, page);
  const candidates = page.layoutId === 'auto-moments' ? slots : slots.filter(([, m]) => m !== protectedKey);
  const preferred = candidates.find(([, m]) => m === prefer);
  if (preferred) return preferred;
  const area = (id: string) => {
    const f = page.frames?.[id];
    return f ? f.w * f.h : Infinity;
  };
  // Kleinster Rahmen; bei Gleichstand das spätere Bild.
  return [...candidates].reverse().sort(([a], [b]) => area(a) - area(b))[0];
}

/** Bildreihenfolge auf einer Seite: wie im Eintrag (chronologisch), Fremdes hinten. */
function entryOrder(trip: TripDetail, entryId: string | undefined, media: string[]): string[] {
  const entry = trip.entries.find((e) => e.id === entryId);
  if (!entry) return media;
  const pos = (m: string) => {
    const i = entry.media.findIndex((x) => `${entry.id}/${x.name}` === m);
    return i < 0 ? Infinity : i;
  };
  return [...media].sort((a, b) => pos(a) - pos(b));
}

function nextSlotId(page: Page): string {
  let n = 1;
  while (page.slots[`img${n}`] || page.frames?.[`img${n}`]) n++;
  return `img${n}`;
}

/**
 * Setzt die Bild-Slots einer Seite: vorhandene Slots behalten Ausschnitt und ID, neue Bilder
 * bekommen freie IDs, Rahmen aus `layout` (Reihenfolge wie `media`).
 */
function withImages(page: Page, media: string[], layout: ImagePageLayout): Page {
  const slots: Record<string, Slot> = {};
  const frames: Record<string, Frame> = {};
  const old = new Map(pageImageSlots(page).map(([id, m]) => [m, id]));
  for (const [id, s] of Object.entries(page.slots)) if (s.type !== 'image') slots[id] = s;
  for (const [id, f] of Object.entries(page.frames ?? {})) if (page.slots[id]?.type !== 'image') frames[id] = f;
  // Neue IDs erst nach allen bisherigen vergeben, damit nichts kollidiert.
  let free: Page = page;
  media.forEach((m, i) => {
    let id = old.get(m);
    if (!id) {
      id = nextSlotId(free);
      free = { ...free, slots: { ...free.slots, [id]: { type: 'empty' } } };
    }
    slots[id] = page.slots[id] ?? { type: 'image', media: m, zoom: 1, offset: { x: 0, y: 0 } };
    frames[id] = layout.frames[i]!;
  });
  return { ...page, slots, frames, manual: true };
}

const usable = (l: ImagePageLayout | undefined): l is ImagePageLayout => !!l && l.score < UNUSABLE_SCORE;

/**
 * Seitenfolge mit geänderten Bildlisten fertigstellen: jede Seite aus `changes` (Seite → Bilder) an
 * ihrem endgültigen Platz neu aufteilen; leere Bildseiten (`auto-photos`) fallen weg. `null`, wenn
 * eine Seite keine brauchbare Aufteilung bekommt.
 */
function finishPages(
  book: Book,
  trip: TripDetail,
  pages: Page[],
  changes: Map<Page, string[]>,
  opts: LayoutOptions,
  fixed?: Map<Page, Record<string, Frame>>,
): Book | null {
  const kept = pages.filter((p) => {
    const media = changes.get(p);
    return !(media && media.length === 0 && p.layoutId === 'auto-photos');
  });
  const out: Page[] = [];
  for (const [i, p] of kept.entries()) {
    const media = changes.get(p);
    if (!media) {
      out.push(p);
      continue;
    }
    const frames = fixed?.get(p);
    if (frames) {
      const ids = pageImageSlots(p).filter(([, m]) => media.includes(m));
      const layout: ImagePageLayout = {
        frames: ids.map(([id]) => frames[id]!),
        score: 0,
        signature: '',
        worstDpi: 0,
      };
      if (layout.frames.some((f) => !f)) return null;
      out.push(
        withImages(
          p,
          ids.map(([, m]) => m),
          layout,
        ),
      );
      continue;
    }
    if (media.length === 0) {
      out.push(withImages(p, [], { frames: [], score: 0, signature: '', worstDpi: 0 }));
      continue;
    }
    const best = rankImagePage(book, trip, p, i, media, opts)[0];
    // Eine neue Seite für ein einzelnes Bild entsteht auch mit schwacher Aufteilung (Bild muss bleiben).
    if (!best || (!usable(best) && !(p.id === '' && media.length === 1))) return null;
    out.push(withImages(p, media, best));
  }
  return { ...book, pages: settlePages(out, book.pages, getFormat(book.formatId)) };
}

/**
 * Option „ein Bild weniger“ für eine frei berechnete Bildseite mit mindestens zwei Bildern:
 * welches Bild weicht (`prefer`, wenn erlaubt), die Alternativen für den Rest und wohin das Bild
 * wandert. `null`, wenn die Seite keine Bildseite ist oder kein Bild weichen kann.
 */
export function fewerImagesOption(
  book: Book,
  trip: TripDetail,
  pageId: string,
  opts: LayoutOptions & { prefer?: string; limit?: number } = {},
): FewerImagesOption | null {
  const index = book.pages.findIndex((p) => p.id === pageId);
  const page = book.pages[index];
  if (!page || !isImagePage(page)) return null;
  const slots = pageImageSlots(page);
  if (slots.length < 2) return null;
  const victim = pickVictim(book, page, opts.prefer);
  if (!victim) return null;
  const rest = slots.filter(([id]) => id !== victim[0]);
  const alternatives = rankImagePage(
    book,
    trip,
    page,
    index,
    rest.map(([, m]) => m),
    { ...opts, limit: opts.limit ?? 4 },
  )
    .filter(usable)
    .map((g, rank) => {
      const frames: Record<string, Frame> = {};
      rest.forEach(([id], i) => (frames[id] = g.frames[i]!));
      return { rank, score: g.score, signature: g.signature, frames, worstDpi: g.worstDpi };
    });
  if (alternatives.length === 0) return null;
  const target = fewerTarget(book, trip, index, victim[1], opts);
  const pages =
    target.kind === 'new'
      ? settledPageCount(
          [...book.pages.slice(0, index + 1), NEW_PAGE, ...book.pages.slice(index + 1)],
          getFormat(book.formatId),
        )
      : book.pages.length;
  return { media: victim[1], slotId: victim[0], count: rest.length, alternatives, target, pages };
}

/** Platzhalter für die neue Bildseite bei der Vorab-Berechnung der Seitenzahl. */
const NEW_PAGE: Page = { id: '', kind: 'entry', layoutId: 'auto-photos', slots: {}, manual: true };

function fewerTarget(book: Book, trip: TripDetail, index: number, media: string, opts: LayoutOptions): FewerTarget {
  const page = book.pages[index]!;
  if (page.layoutId === 'auto-moments' || !page.entryId) return { kind: 'drop' };
  const next = book.pages.findIndex((p, k) => k > index && p.entryId === page.entryId && p.layoutId === 'auto-photos');
  const target = book.pages[next];
  if (target) {
    const media2 = entryOrder(trip, page.entryId, [...pageImageSlots(target).map(([, m]) => m), media]);
    if (
      media2.length <= imagePageCapacity(book, target) &&
      usable(rankImagePage(book, trip, target, next, media2, opts)[0])
    ) {
      return { kind: 'page', pageId: target.id };
    }
  }
  return { kind: 'new' };
}

/**
 * Nimmt ein Bild von einer Bildseite (Option aus `fewerImagesOption`, `alternative` = gewählte
 * Aufteilung des Rests, sonst die beste). Das Bild wandert wie in `option.target` beschrieben.
 * Ein Undo-Schritt im Editor; alle geänderten Seiten werden manuell.
 */
export function removeImageFromPage(
  book: Book,
  trip: TripDetail,
  pageId: string,
  option: Pick<FewerImagesOption, 'media' | 'target'>,
  alternative?: Pick<PageAlternative, 'frames'>,
  opts: LayoutOptions = {},
): Book {
  const index = book.pages.findIndex((p) => p.id === pageId);
  const page = book.pages[index];
  if (!page || !isImagePage(page)) return book;
  const media = pageImageSlots(page).map(([, m]) => m);
  if (!media.includes(option.media) || media.length < 2) return book;
  const pages = [...book.pages];
  const changes = new Map<Page, string[]>([[page, media.filter((m) => m !== option.media)]]);
  const fixed = alternative ? new Map([[page, alternative.frames]]) : undefined;
  const { target } = option;
  if (target.kind === 'page') {
    const t = pages.find((p) => p.id === target.pageId);
    if (!t) return book;
    changes.set(t, entryOrder(trip, t.entryId, [...pageImageSlots(t).map(([, m]) => m), option.media]));
  } else if (target.kind === 'new') {
    const fresh: Page = { id: '', kind: 'entry', layoutId: 'auto-photos', slots: {}, frames: {}, manual: true };
    if (page.entryId) fresh.entryId = page.entryId;
    pages.splice(index + 1, 0, fresh);
    changes.set(fresh, [option.media]);
  }
  return finishPages(book, trip, pages, changes, opts, fixed) ?? book;
}

export type PullCheck = { ok: true; from: string[] } | { ok: false; reason: string };

/**
 * Plant „Auf diese Seite holen“: liefert das neue Buch oder einen Grund (deutsch, für den Editor).
 */
function planPull(book: Book, trip: TripDetail, pageId: string, media: string, opts: LayoutOptions): Book | string {
  const index = book.pages.findIndex((p) => p.id === pageId);
  const page = book.pages[index];
  if (!page || (page.layoutId !== 'auto-photos' && page.layoutId !== 'auto-day') || !page.entryId) {
    return 'Nur auf Bildseiten und Tagesauftakten eines Eintrags.';
  }
  const entryId = page.entryId;
  const entry = trip.entries.find((e) => e.id === entryId);
  const name = media.slice(media.indexOf('/') + 1);
  if (!entry || entryOf(media) !== entryId || !entry.media.some((m) => m.name === name)) {
    return 'Das Bild gehört nicht zu diesem Eintrag.';
  }
  const own = pageImageSlots(page).map(([, m]) => m);
  if (own.includes(media)) return 'Das Bild liegt schon auf dieser Seite.';
  if (own.length + 1 > imagePageCapacity(book, page)) return 'Auf dieser Seite ist kein Platz für ein weiteres Bild.';

  // Ausgeschlossen? Dann wieder aufnehmen (ohne den Eintrag neu zu setzen).
  const state: EntryState | undefined = book.entries[entryId];
  let next = book;
  if (state && (state.excludedMedia.includes(media) || state.excludedMedia.includes(name))) {
    next = {
      ...book,
      entries: {
        ...book.entries,
        [entryId]: { ...state, excludedMedia: state.excludedMedia.filter((m) => m !== media && m !== name) },
      },
    };
  }

  const changes = new Map<Page, string[]>([[page, entryOrder(trip, entryId, [...own, media])]]);
  for (const p of book.pages) {
    if (p === page || p.entryId !== entryId) continue;
    const slots = pageImageSlots(p);
    if (!slots.some(([, m]) => m === media)) continue;
    if (p.layoutId === 'auto-day' && protectedMedia(book, p) === media) {
      return 'Das Bild trägt den Tagesauftakt; dort zuerst ein anderes Hauptbild wählen oder tauschen.';
    }
    if (isImagePage(p))
      changes.set(
        p,
        slots.map(([, m]) => m).filter((m) => m !== media),
      );
    else if (slots.length === 1) changes.set(p, []);
    else return 'Das Bild liegt auf einer Seite mit festem Raster; dort zuerst tauschen.';
  }
  // Leere, nicht frei berechnete Seiten (eingefügte Einzelbildseite) fallen weg.
  const pages = book.pages.filter((p) => !(changes.get(p)?.length === 0 && !isImagePage(p)));
  for (const p of book.pages) if (!pages.includes(p)) changes.delete(p);
  const result = finishPages(next, trip, pages, changes, opts);
  return result ?? 'Mit diesem Bild findet sich für eine der Seiten keine brauchbare Aufteilung.';
}

/** Kann `media` auf die Seite geholt werden? `from`: IDs der Seiten, von denen es kommt. */
export function pullImageCheck(
  book: Book,
  trip: TripDetail,
  pageId: string,
  media: string,
  opts: LayoutOptions = {},
): PullCheck {
  const r = planPull(book, trip, pageId, media, opts);
  if (typeof r === 'string') return { ok: false, reason: r };
  const from = book.pages.filter((p) => p.id !== pageId && pageImageSlots(p).some(([, m]) => m === media) && p.entryId);
  return { ok: true, from: from.map((p) => p.id) };
}

/**
 * „Auf diese Seite holen“: Die Seite bekommt einen Platz mehr und wird mit dem besten Layout neu
 * aufgeteilt; die Seiten desselben Eintrags, auf denen das Bild lag, werden neu aufgeteilt, eine
 * leere Bildseite fällt weg (der Tagesauftakt bleibt, dann ohne Mosaik). Das tragende Bild eines
 * Tagesauftakts (Hauptbild bzw. erstes Bild) wird nicht weggeholt. Ein ausgeschlossenes Bild
 * wird wieder aufgenommen. Kapitel-, Schluss- und Momente-Seiten bleiben unberührt. Unmöglich
 * (siehe `pullImageCheck`): Buch unverändert.
 */
export function pullImageToPage(
  book: Book,
  trip: TripDetail,
  pageId: string,
  media: string,
  opts: LayoutOptions = {},
): Book {
  const r = planPull(book, trip, pageId, media, opts);
  return typeof r === 'string' ? book : r;
}
