// Undo/Redo über immer-Patches (PLAN.md 6). Rein und ohne DOM, damit vitest sie direkt prüft.
//
// Jede Änderung am Buch ist ein „Rezept“ auf einem immer-Draft. Gespeichert werden nur die Patches
// und ihre Umkehrung, nicht ganze Kopien. Aufeinanderfolgende Änderungen mit derselben Gruppe
// (z. B. eine Zoom-Geste auf demselben Bild) werden zu einem Schritt zusammengefasst.

import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import type { Book } from '@tvb/core';

enablePatches();

export type Recipe = (draft: Draft<Book>) => void;

export type Change = {
  label: string;
  /** Gleiche Gruppe direkt hintereinander → ein Undo-Schritt. */
  group?: string;
  patches: Patch[];
  inverse: Patch[];
};

export type History = { past: Change[]; future: Change[] };

export const EMPTY_HISTORY: History = { past: [], future: [] };

/** So viele Schritte bleiben rückgängig machbar. */
export const HISTORY_LIMIT = 200;

export type Step = { book: Book; history: History; change: Change };

/**
 * Wendet ein Rezept an. `null`, wenn es nichts geändert hat (kein leerer Undo-Schritt).
 * Eine neue Änderung verwirft die Redo-Liste.
 */
export function commit(book: Book, history: History, label: string, recipe: Recipe, group?: string): Step | null {
  const [next, patches, inverse] = produceWithPatches(book, recipe);
  if (patches.length === 0) return null;
  const last = history.past.at(-1);
  let change: Change;
  let past: Change[];
  if (group !== undefined && last?.group === group && history.future.length === 0) {
    change = { label, group, patches: [...last.patches, ...patches], inverse: [...inverse, ...last.inverse] };
    past = [...history.past.slice(0, -1), change];
  } else {
    change = group === undefined ? { label, patches, inverse } : { label, group, patches, inverse };
    past = [...history.past, change].slice(-HISTORY_LIMIT);
  }
  return { book: next, history: { past, future: [] }, change };
}

export function undo(book: Book, history: History): Step | null {
  const change = history.past.at(-1);
  if (!change) return null;
  return {
    book: applyPatches(book, change.inverse),
    history: { past: history.past.slice(0, -1), future: [change, ...history.future] },
    change,
  };
}

export function redo(book: Book, history: History): Step | null {
  const change = history.future[0];
  if (!change) return null;
  return {
    book: applyPatches(book, change.patches),
    history: { past: [...history.past, change], future: history.future.slice(1) },
    change,
  };
}

/** Beendet eine Gruppe: die nächste Änderung derselben Gruppe wird ein eigener Schritt. */
export function closeGroup(history: History): History {
  const last = history.past.at(-1);
  if (last?.group === undefined) return history;
  const { group: _group, ...rest } = last;
  return { ...history, past: [...history.past.slice(0, -1), rest] };
}
