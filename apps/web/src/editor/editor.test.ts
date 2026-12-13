import { fewerImagesOption, pageAlternatives, pageImageSlots, type Book } from '@tvb/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveResult } from '../api.ts';
import { Autosaver } from './autosave.ts';
import {
  addPage,
  chooseAlternative,
  deletePage,
  dropImage,
  excludeMedia,
  placeImage,
  pullImage,
  setAvatar,
  setCrop,
  setFocal,
  setOptions,
  setReviewed,
  setWeight,
  shiftPage,
  type Command,
  type EditorContext,
} from './commands.ts';
import { cropCenter, panCrop, zoomCrop, type CropState } from './geometry.ts';
import { commit, EMPTY_HISTORY, redo, undo, type History } from './history.ts';
import { createEditorStore } from './store.ts';
import { testBook, testTrip } from './testTrip.ts';

const ctx: EditorContext = { trip: testTrip, layout: {} };
const plain = (b: Book) => JSON.parse(JSON.stringify(b)) as Book;

function run(book: Book, history: History, cmd: Command) {
  const step = commit(book, history, cmd.label, cmd.recipe, cmd.group);
  if (!step) throw new Error('keine Änderung');
  return step;
}

function imageSlots(book: Book) {
  return book.pages.flatMap((p) =>
    Object.entries(p.slots).flatMap(([id, s]) => (s.type === 'image' ? [{ page: p, id, media: s.media }] : [])),
  );
}

describe('Undo/Redo über Patches', () => {
  it('macht Änderungen rückgängig und wiederholt sie', () => {
    const book = testBook();
    const entryId = testTrip.entries[0]!.id;
    const a = run(book, EMPTY_HISTORY, setReviewed(entryId, true));
    expect(a.book.entries[entryId]!.reviewed).toBe(true);
    expect(a.history.past).toHaveLength(1);
    const back = undo(a.book, a.history)!;
    expect(back.book.entries[entryId]!.reviewed).toBe(false);
    expect(plain(back.book)).toEqual(plain(book));
    const again = redo(back.book, back.history)!;
    expect(again.book.entries[entryId]!.reviewed).toBe(true);
    expect(undo(book, EMPTY_HISTORY)).toBeNull();
    expect(redo(book, EMPTY_HISTORY)).toBeNull();
  });

  it('legt keine leeren Schritte an und verwirft Redo nach neuer Änderung', () => {
    const book = testBook();
    const entryId = testTrip.entries[0]!.id;
    expect(commit(book, EMPTY_HISTORY, 'nichts', setReviewed(entryId, false).recipe)).toBeNull();
    const a = run(book, EMPTY_HISTORY, setReviewed(entryId, true));
    const b = undo(a.book, a.history)!;
    expect(b.history.future).toHaveLength(1);
    const c = run(b.book, b.history, setReviewed(testTrip.entries[1]!.id, true));
    expect(c.history.future).toHaveLength(0);
  });

  it('fasst eine Ausschnitt-Geste zu einem Schritt zusammen', () => {
    const book = testBook();
    const { page, id } = imageSlots(book)[0]!;
    let step = run(book, EMPTY_HISTORY, setCrop(page.id, id, 1.2, { x: 0, y: 0 }));
    for (const z of [1.4, 1.6, 1.8]) step = run(step.book, step.history, setCrop(page.id, id, z, { x: 0.05, y: 0 }));
    expect(step.history.past).toHaveLength(1);
    const slot = step.book.pages.find((p) => p.id === page.id)!.slots[id]!;
    expect(slot).toMatchObject({ zoom: 1.8, offset: { x: 0.05, y: 0 } });
    expect(plain(undo(step.book, step.history)!.book)).toEqual(plain(book));
  });
});

describe('Editor-Befehle', () => {
  it('setzt einen Eintrag nach Gewichtsänderung neu, Undo stellt alles wieder her', () => {
    const book = testBook();
    const entryId = testTrip.entries[2]!.id;
    const step = run(book, EMPTY_HISTORY, setWeight(ctx, entryId, 'generous'));
    expect(step.book.entries[entryId]!.weight).toBe('generous');
    expect(step.book.pages.length % 4).toBe(0);
    expect(step.book.pages.filter((p) => p.entryId === entryId).length).toBeGreaterThanOrEqual(
      book.pages.filter((p) => p.entryId === entryId).length,
    );
    expect(plain(undo(step.book, step.history)!.book)).toEqual(plain(book));
  });

  it('entfernt ein Bild aus dem Eintrag', () => {
    const book = testBook();
    const { page, media } = imageSlots(book).find((s) => s.page.entryId)!;
    const step = run(book, EMPTY_HISTORY, excludeMedia(ctx, page.entryId!, media));
    expect(step.book.entries[page.entryId!]!.excludedMedia).toContain(media);
    expect(imageSlots(step.book).some((s) => s.page.entryId === page.entryId && s.media === media)).toBe(false);
  });

  it('tauscht zwei Bilder, auch über Seiten hinweg', () => {
    const book = testBook();
    const slots = imageSlots(book);
    const a = slots[0]!;
    const b = slots.find((s) => s.page.id !== a.page.id && s.media !== a.media)!;
    const step = run(book, EMPTY_HISTORY, placeImage(a.page.id, a.id, b.media));
    const after = imageSlots(step.book);
    expect(after.find((s) => s.page.id === a.page.id && s.id === a.id)!.media).toBe(b.media);
    expect(after.find((s) => s.page.id === b.page.id && s.id === b.id)!.media).toBe(a.media);
    expect(step.book.pages.find((p) => p.id === a.page.id)!.manual).toBe(true);
    // Gleiches Bild auf denselben Platz: keine Änderung
    expect(commit(book, EMPTY_HISTORY, 'x', placeImage(a.page.id, a.id, a.media).recipe)).toBeNull();
  });

  it('übernimmt eine Alternative, die im Browser berechnet wurde', () => {
    const book = testBook();
    const page = book.pages.find((p) => p.layoutId === 'auto-photos' && Object.keys(p.slots).length >= 2)!;
    const alts = pageAlternatives(book, testTrip, page.id, ctx.layout);
    expect(alts.length).toBeGreaterThan(1);
    const step = run(book, EMPTY_HISTORY, chooseAlternative(page.id, alts[1]!));
    const next = step.book.pages.find((p) => p.id === page.id)!;
    expect(next.manual).toBe(true);
    expect(next.frames).toMatchObject(alts[1]!.frames);
    expect(step.history.past[0]!.patches.every((p) => p.path[0] === 'pages' && p.path[1] !== undefined)).toBe(true);
  });

  it('ein Bild weniger und zurückholen sind je ein Undo-Schritt', () => {
    const book = testBook();
    const page = book.pages.find((p) => p.layoutId === 'auto-photos' && pageImageSlots(p).length >= 3)!;
    const opt = fewerImagesOption(book, testTrip, page.id, ctx.layout)!;
    const a = run(book, EMPTY_HISTORY, dropImage(ctx, page.id, opt, opt.alternatives[0]!));
    expect(a.history.past).toHaveLength(1);
    const less = a.book.pages.find((p) => p.id === page.id)!;
    expect(pageImageSlots(less)).toHaveLength(pageImageSlots(page).length - 1);
    expect(imageSlots(a.book).some((s) => s.media === opt.media)).toBe(true);
    const b = run(a.book, a.history, pullImage(ctx, page.id, opt.media));
    expect(b.history.past).toHaveLength(2);
    expect(pageImageSlots(b.book.pages.find((p) => p.id === page.id)!).map(([, m]) => m)).toContain(opt.media);
    const back = undo(b.book, b.history)!;
    expect(plain(back.book)).toEqual(plain(a.book));
    expect(plain(undo(back.book, back.history)!.book)).toEqual(plain(book));
  });

  it('setzt den Fokus eines Bildes und nullt die Verschiebung des Platzes', () => {
    const book = testBook();
    const { page, id, media } = imageSlots(book)[0]!;
    let step = run(book, EMPTY_HISTORY, setCrop(page.id, id, 2, { x: 0.1, y: -0.1 }));
    step = run(step.book, step.history, setFocal(media, { x: 0.6, y: 0.4 }, { pageId: page.id, slotId: id }));
    expect(step.book.media[media]!.focal).toEqual({ x: 0.6, y: 0.4 });
    expect(step.book.pages.find((p) => p.id === page.id)!.slots[id]).toMatchObject({ zoom: 2, offset: { x: 0, y: 0 } });
  });

  it('fügt Seiten ein, löscht und verschiebt sie mit gültiger Seitenzahl', () => {
    const book = testBook();
    const ref = book.pages.find((p) => p.kind === 'entry')!;
    let step = run(book, EMPTY_HISTORY, addPage(ctx, ref.id, 'image'));
    expect(step.book.pages.length % 4).toBe(0);
    const inserted = step.book.pages[step.book.pages.findIndex((p) => p.id === ref.id) + 1]!;
    expect(inserted.manual).toBe(true);
    step = run(step.book, step.history, shiftPage(inserted.id, 1));
    step = run(step.book, step.history, deletePage(inserted.id));
    expect(step.book.pages.some((p) => p.id === inserted.id)).toBe(false);
    expect(step.book.pages.length % 4).toBe(0);
    let back = step;
    for (let i = 0; i < 3; i++) back = undo(back.book, back.history)!;
    expect(plain(back.book)).toEqual(plain(book));
  });
  it('schaltet Buchoptionen um, behält Eintragsseiten und macht es rückgängig', () => {
    const book = testBook();
    const entryPages = (b: Book) => b.pages.filter((p) => p.kind === 'entry').map((p) => [p.layoutId, p.entryId]);
    const on = !book.options.statsPage;
    let step = run(book, EMPTY_HISTORY, setOptions(ctx, { statsPage: on }, 'Zahlen'));
    expect(step.book.options.statsPage).toBe(on);
    expect(step.book.pages.some((p) => p.kind === 'stats')).toBe(on);
    expect(entryPages(step.book)).toEqual(entryPages(book));
    expect(step.book.pages.length % 4).toBe(0);
    const pages = step.book.pages;
    step = run(step.book, step.history, setOptions(ctx, { pageNumbers: !book.options.pageNumbers }, 'Nummern'));
    expect(step.book.pages).toBe(pages);
    step = run(step.book, step.history, setAvatar('Erika Muster', 'reisende-erika-muster-0000.jpg'));
    expect(step.book.travelers[0]!.avatarAsset).toBe('reisende-erika-muster-0000.jpg');
    let back = step;
    for (let i = 0; i < 3; i++) back = undo(back.book, back.history)!;
    expect(plain(back.book)).toEqual(plain(book));
  });
  it('schaltet Titel- und Schlussseite um, Rückgängig stellt beide samt Bild wieder her', () => {
    const book = testBook();
    const title = book.pages[0]!;
    const closing = book.pages.at(-1)!;
    expect(title.kind).toBe('title');
    let step = run(book, EMPTY_HISTORY, setOptions(ctx, { titlePage: false }, 'Titelseite aus'));
    expect(step.book.pages.some((p) => p.kind === 'title')).toBe(false);
    expect(step.book.parked?.title).toEqual(title);
    step = run(step.book, step.history, setOptions(ctx, { closingPage: false }, 'Schlussseite aus'));
    expect(step.book.pages.at(-1)).toMatchObject({ kind: 'closing', layoutId: 'auto-closing-plain', slots: {} });
    expect(step.book.pages.length % 4).toBe(0);
    // wieder einschalten: dieselbe Titelseite (Redo-fähig über Patches)
    step = run(step.book, step.history, setOptions(ctx, { titlePage: true }, 'Titelseite an'));
    expect(plain(step.book).pages[0]).toEqual(plain(book).pages[0]);
    expect(step.book.parked?.title).toBeUndefined();
    let back = step;
    for (let i = 0; i < 3; i++) back = undo(back.book, back.history)!;
    expect(plain(back.book)).toEqual(plain(book));
    expect(back.book.pages.at(-1)).toEqual(closing);
    const again = redo(back.book, back.history)!;
    expect(again.book.parked?.title).toEqual(title);
  });
});

describe('Ausschnitt-Geometrie', () => {
  const base: CropState = {
    frame: { w: 100, h: 100 },
    image: { width: 3000, height: 2000 },
    focal: { x: 0.5, y: 0.5 },
    zoom: 1,
    offset: { x: 0, y: 0 },
  };

  it('verschiebt nur so weit, dass keine Ränder sichtbar werden', () => {
    // Querformat in quadratischem Rahmen: 150 × 100 mm, waagerecht 50 mm Spielraum
    const right = panCrop(base, 1000, 0);
    expect(cropCenter(right).x).toBeCloseTo(1 / 3, 5);
    expect(right.offset.y).toBe(0);
    const left = panCrop(base, -10, 0);
    expect(cropCenter(left).x).toBeCloseTo(0.5 + 10 / 150, 5);
  });

  it('hält beim Zoomen die Bildmitte und begrenzt den Zoom', () => {
    const moved = panCrop(base, -20, 0);
    const zoomed = zoomCrop(moved, 2);
    expect(zoomed.zoom).toBe(2);
    expect(cropCenter(zoomed).x).toBeCloseTo(cropCenter(moved).x, 5);
    expect(zoomCrop(base, 20).zoom).toBe(4);
    expect(zoomCrop(base, 0.2).zoom).toBe(1);
  });
});

describe('Autosave', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const b = (title: string): Book => ({ ...testBook(), title });

  it('entprellt, speichert nie doppelt gleichzeitig und schickt immer If-Match', async () => {
    const calls: { title: string; ifMatch: string | null }[] = [];
    let release: (() => void) | undefined;
    let n = 0;
    const saver = new Autosaver(
      {
        save: (book, ifMatch) => {
          calls.push({ title: book.title, ifMatch });
          return new Promise<SaveResult>((resolve) => {
            release = () => resolve({ status: 'saved', etag: `"v${++n}"` });
          });
        },
        onStatus: () => undefined,
        delayMs: 500,
      },
      testBook(),
      '"v0"',
    );
    saver.change(b('A'));
    saver.change(b('B'));
    expect(saver.state).toBe('pending');
    await vi.advanceTimersByTimeAsync(499);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual([{ title: 'B', ifMatch: '"v0"' }]);
    // Änderung während des Speicherns: wartet auf das Ende, dann mit neuer Version
    saver.change(b('C'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(1);
    release!();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual([
      { title: 'B', ifMatch: '"v0"' },
      { title: 'C', ifMatch: '"v1"' },
    ]);
    release!();
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.state).toBe('saved');
    expect(saver.etag).toBe('"v2"');
    expect(saver.dirty).toBe(false);
  });

  it('meldet Konflikte und speichert auf Wunsch ohne If-Match', async () => {
    const calls: (string | null)[] = [];
    const saver = new Autosaver(
      {
        save: (_book, ifMatch) => {
          calls.push(ifMatch);
          return Promise.resolve<SaveResult>(
            ifMatch ? { status: 'conflict', etag: '"fremd"' } : { status: 'saved', etag: '"neu"' },
          );
        },
        onStatus: () => undefined,
        delayMs: 10,
      },
      testBook(),
      '"alt"',
    );
    saver.change(b('Meins'));
    await vi.advanceTimersByTimeAsync(10);
    expect(saver.state).toBe('conflict');
    expect(saver.serverEtag).toBe('"fremd"');
    // Im Konflikt wird nicht weiter automatisch gespeichert
    saver.change(b('Meins 2'));
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(['"alt"']);
    expect(await saver.keepMine()).toBe(true);
    expect(calls).toEqual(['"alt"', null]);
    expect(saver.etag).toBe('"neu"');
  });

  it('versucht es nach Netzfehlern erneut', async () => {
    let fail = true;
    const save = vi.fn(() =>
      fail ? Promise.reject(new Error('offline')) : Promise.resolve<SaveResult>({ status: 'saved', etag: '"ok"' }),
    );
    const saver = new Autosaver({ save, onStatus: () => undefined, delayMs: 10, retryMs: 1000 }, testBook(), '"a"');
    saver.change(b('X'));
    await vi.advanceTimersByTimeAsync(10);
    expect(saver.state).toBe('error');
    fail = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(saver.state).toBe('saved');
    expect(save).toHaveBeenCalledTimes(2);
  });
});

describe('Editor-Store', () => {
  it('lädt, ändert, macht rückgängig und speichert automatisch', async () => {
    const saves: Book[] = [];
    const store = createEditorStore({
      api: {
        book: () => Promise.resolve({ book: testBook(), etag: '"e1"' }),
        trip: () => Promise.resolve(testTrip),
        layoutContext: () => Promise.resolve({ assets: {}, fonts: null }),
        saveBook: (book) => {
          saves.push(book);
          return Promise.resolve({ status: 'saved', etag: `"e${saves.length + 1}"` });
        },
      },
      autosave: { delayMs: 0 },
    });
    await store.getState().open('testbuch01');
    const s = store.getState();
    expect(s.status).toBe('ready');
    expect(s.media.size).toBeGreaterThan(0);
    const entryId = testTrip.entries[0]!.id;
    expect(s.run(setReviewed(entryId, true))).toBe(true);
    expect(store.getState().toast).toMatchObject({ text: 'Als geprüft markiert', undo: true });
    expect(store.isDirty()).toBe(true);
    expect(await store.getState().flush()).toBe(true);
    expect(saves.at(-1)!.entries[entryId]!.reviewed).toBe(true);
    store.getState().undo();
    expect(store.getState().book!.entries[entryId]!.reviewed).toBe(false);
    expect(await store.getState().flush()).toBe(true);
    expect(saves.at(-1)!.entries[entryId]!.reviewed).toBe(false);
    expect(store.getState().save).toMatchObject({ state: 'saved', etag: '"e3"' });
    store.getState().close();
  });

  it('fragt nach, bevor von Hand angepasste Seiten neu gesetzt werden', async () => {
    const store = createEditorStore({
      api: {
        book: () => Promise.resolve({ book: testBook(), etag: '"e1"' }),
        trip: () => Promise.resolve(testTrip),
        layoutContext: () => Promise.resolve({ assets: {}, fonts: null }),
        saveBook: () => Promise.resolve({ status: 'saved', etag: '"e2"' }),
      },
      autosave: { delayMs: 60_000 },
    });
    await store.getState().open('testbuch01');
    const { book } = store.getState();
    const target = imageSlots(book!).find((s) => s.page.entryId)!;
    const entryId = target.page.entryId!;
    const other = imageSlots(book!).find((s) => s.page.entryId === entryId && s.media !== target.media)!;
    const weight = book!.entries[entryId]!.weight === 'generous' ? 'compact' : 'generous';

    // Ohne manuelle Seiten: keine Rückfrage
    expect(store.getState().run(setReviewed(entryId, true))).toBe(true);
    const plainCtx: EditorContext = { trip: testTrip, layout: {} };
    // Bild tauschen macht Seiten manuell
    expect(store.getState().run(placeImage(target.page.id, target.id, other.media))).toBe(true);
    const manualBook = store.getState().book!;
    const manual = manualBook.pages.filter((p) => p.entryId === entryId && p.manual).length;
    expect(manual).toBeGreaterThan(0);

    // Gewicht ändern: zurückgehalten, Buch unverändert
    expect(store.getState().run(setWeight(plainCtx, entryId, weight))).toBe(false);
    expect(store.getState().pending).toMatchObject({ manualPages: manual });
    expect(store.getState().book).toBe(manualBook);
    store.getState().cancelPending();
    expect(store.getState().pending).toBeNull();
    expect(store.getState().book).toBe(manualBook);

    // Bestätigt: neu gesetzt, ein Undo-Schritt
    store.getState().run(setWeight(plainCtx, entryId, weight));
    expect(store.getState().confirmPending()).toBe(true);
    expect(store.getState().pending).toBeNull();
    const after = store.getState().book!;
    expect(after.entries[entryId]!.weight).toBe(weight);
    expect(after.pages.some((p) => p.entryId === entryId && p.manual)).toBe(false);
    store.getState().undo();
    expect(store.getState().book!.entries[entryId]!.weight).not.toBe(weight);
    store.getState().close();
  });
});
