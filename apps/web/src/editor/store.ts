// Editor-Zustand (zustand, vanilla): geladenes Buch, Trip, Layout-Kontext, Undo-Verlauf,
// Speicherzustand und Toast. Die React-Seite liest ihn über `useEditor` (siehe `useEditor.ts`).

import { createStore } from 'zustand/vanilla';
import {
  layoutOptionsFromContext,
  manualEntryPages,
  mediaIndex,
  type Book,
  type BookOptions,
  type LayoutContext,
  type MediaItem,
  type TripDetail,
} from '@tvb/core';
import type { SaveResult, VersionedBook } from '../api.ts';
import { Autosaver, type AutosaveDeps, type SaveStatus } from './autosave.ts';
import type { Command, EditorContext } from './commands.ts';
import { closeGroup, commit, EMPTY_HISTORY, redo, undo, type History } from './history.ts';

export type Toast = { id: number; text: string; undo: boolean };

type RunOptions = { toast?: boolean };

/** Befehl, der vor dem Ausführen bestätigt werden muss: er setzt `manual` von Hand angepasste Seiten neu. */
export type PendingCommand = { cmd: Command; opts: RunOptions; manualPages: number };

/** Optionen, nach denen die Karten-Dateien gezeichnet werden (Server: `mapAssets`). */
export const mapOptionsKey = (o: BookOptions) =>
  JSON.stringify([o.overviewMap, o.entryLocator, o.chapters, o.mapStyle, o.mapPhotos]);

export type EditorApi = {
  book: (id: string) => Promise<VersionedBook>;
  trip: (id: string) => Promise<TripDetail>;
  layoutContext: (id: string) => Promise<LayoutContext>;
  saveBook: (book: Book, ifMatch: string | null) => Promise<SaveResult>;
};

export type EditorState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  bookId: string | null;
  book: Book | null;
  trip: TripDetail | null;
  ctx: EditorContext | null;
  media: ReadonlyMap<string, MediaItem & { entryId: string }>;
  history: History;
  save: SaveStatus;
  toast: Toast | null;
  /** Für welche Optionen die Karten zuletzt gezeichnet wurden (`mapOptionsKey`). */
  mapsFor: string | null;
  /** Zähler gegen den Bild-Cache, wenn Karten mit gleichem Namen neu gezeichnet wurden. */
  assetVersion: number;

  open: (bookId: string) => Promise<void>;
  /** Wartet auf Bestätigung (siehe `run`); die Rückfrage zeigt `RelayoutConfirm`. */
  pending: PendingCommand | null;

  /**
   * Führt einen Befehl aus; `false`, wenn er nichts geändert hat. Setzt der Befehl einen Eintrag
   * mit von Hand angepassten Seiten neu, wird er erst nach `confirmPending` ausgeführt (`false`).
   */
  run: (cmd: Command, opts?: RunOptions) => boolean;
  /** Zurückgehaltenen Befehl ausführen. */
  confirmPending: () => boolean;
  /** Zurückgehaltenen Befehl verwerfen. */
  cancelPending: () => void;
  undo: () => void;
  redo: () => void;
  /** Ende einer Geste: die nächste Änderung wird ein eigener Undo-Schritt. */
  endGesture: () => void;
  /** Fassung vom Server übernehmen (Neu laden, Sicherung, Neu generieren); Verlauf beginnt neu. */
  replace: (v: VersionedBook, toast?: string) => void;
  /** Konflikt: Server-Fassung laden, eigene Änderungen verwerfen. */
  reload: () => Promise<void>;
  /** Konflikt: eigene Fassung trotzdem speichern. */
  keepMine: () => Promise<boolean>;
  /** Sofort speichern (vor dem Export). */
  flush: () => Promise<boolean>;
  /** Neuer Layout-Kontext nach dem Neuzeichnen der Karten. */
  setLayoutContext: (ctx: LayoutContext, mapsFor: string) => void;
  showToast: (text: string, undo?: boolean) => void;
  dismissToast: () => void;
  close: () => void;
};

export type EditorStoreDeps = {
  api: EditorApi;
  autosave?: Omit<AutosaveDeps, 'save' | 'onStatus'>;
};

export function createEditorStore(deps: EditorStoreDeps) {
  let saver: Autosaver | null = null;
  let toastId = 0;
  let openSeq = 0;

  const store = createStore<EditorState>()((set, get) => {
    const apply = (book: Book, history: History, toast: Toast | null) => {
      set({ book, history, toast });
      saver?.change(book);
    };

    const runNow = (cmd: Command, opts: RunOptions) => {
      const { book, history } = get();
      if (!book) return false;
      const step = commit(book, history, cmd.label, cmd.recipe, cmd.group);
      if (!step) return false;
      const toast = opts.toast === false ? get().toast : { id: ++toastId, text: cmd.label, undo: true };
      apply(step.book, step.history, toast);
      return true;
    };

    return {
      status: 'idle',
      error: null,
      bookId: null,
      book: null,
      trip: null,
      ctx: null,
      media: new Map(),
      history: EMPTY_HISTORY,
      save: { state: 'saved', etag: null },
      toast: null,
      mapsFor: null,
      assetVersion: 0,

      open: async (bookId) => {
        if (get().bookId === bookId && get().status !== 'error') return;
        const seq = ++openSeq;
        saver?.dispose();
        saver = null;
        set({
          status: 'loading',
          bookId,
          error: null,
          book: null,
          trip: null,
          ctx: null,
          history: EMPTY_HISTORY,
          pending: null,
        });
        try {
          const [{ book, etag }, layoutCtx] = await Promise.all([
            deps.api.book(bookId),
            deps.api.layoutContext(bookId),
          ]);
          const trip = await deps.api.trip(book.tripId);
          if (seq !== openSeq) return;
          saver = new Autosaver(
            {
              ...deps.autosave,
              save: (b, ifMatch) => deps.api.saveBook(b, ifMatch),
              onStatus: (save) => set({ save }),
            },
            book,
            etag,
          );
          set({
            status: 'ready',
            book,
            trip,
            ctx: { trip, layout: layoutOptionsFromContext(layoutCtx) },
            media: mediaIndex(trip),
            history: EMPTY_HISTORY,
            save: { state: 'saved', etag },
            toast: null,
            mapsFor: mapOptionsKey(book.options),
          });
        } catch (err) {
          if (seq !== openSeq) return;
          set({ status: 'error', error: err instanceof Error ? err.message : String(err) });
        }
      },

      pending: null,

      run: (cmd, opts = {}) => {
        const { book } = get();
        if (!book) return false;
        const manualPages = cmd.relayoutEntry ? manualEntryPages(book, cmd.relayoutEntry) : 0;
        if (manualPages > 0) {
          set({ pending: { cmd, opts, manualPages } });
          return false;
        }
        return runNow(cmd, opts);
      },

      confirmPending: () => {
        const p = get().pending;
        set({ pending: null });
        return p ? runNow(p.cmd, p.opts) : false;
      },

      cancelPending: () => set({ pending: null }),

      undo: () => {
        const { book, history } = get();
        const step = book ? undo(book, history) : null;
        if (step)
          apply(step.book, step.history, { id: ++toastId, text: `Rückgängig: ${step.change.label}`, undo: false });
      },

      redo: () => {
        const { book, history } = get();
        const step = book ? redo(book, history) : null;
        if (step)
          apply(step.book, step.history, { id: ++toastId, text: `Wiederholt: ${step.change.label}`, undo: false });
      },

      endGesture: () => set({ history: closeGroup(get().history) }),

      replace: ({ book, etag }, toast) => {
        saver?.reset(book, etag);
        set({
          book,
          history: EMPTY_HISTORY,
          pending: null,
          save: { state: 'saved', etag },
          toast: toast ? { id: ++toastId, text: toast, undo: false } : null,
        });
      },

      reload: async () => {
        const id = get().bookId;
        if (!id) return;
        const v = await deps.api.book(id);
        get().replace(v, 'Fassung vom Server geladen');
      },

      keepMine: async () => (saver ? saver.keepMine() : true),

      flush: async () => (saver ? saver.flush() : true),

      setLayoutContext: (layoutCtx, mapsFor) => {
        const { trip, assetVersion } = get();
        if (!trip) return;
        set({ ctx: { trip, layout: layoutOptionsFromContext(layoutCtx) }, mapsFor, assetVersion: assetVersion + 1 });
      },

      showToast: (text, undoable = false) => set({ toast: { id: ++toastId, text, undo: undoable } }),

      dismissToast: () => set({ toast: null }),

      close: () => {
        saver?.dispose();
        saver = null;
        openSeq++;
        set({ status: 'idle', bookId: null, book: null, trip: null, ctx: null, history: EMPTY_HISTORY, pending: null });
      },
    };
  });

  return Object.assign(store, {
    /** Ungespeicherte Änderungen (für `beforeunload`). */
    isDirty: () => !!saver && (saver.dirty || saver.state === 'saving' || saver.state === 'conflict'),
  });
}

export type EditorStore = ReturnType<typeof createEditorStore>;
