// React-Anbindung des Editor-Stores (eine Instanz für die SPA) und kleine DOM-Hooks.

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useStore } from 'zustand';
import { api } from '../api.ts';
import { createEditorStore, type EditorState } from './store.ts';

export const editorStore = createEditorStore({ api });

export function useEditor<T>(selector: (s: EditorState) => T): T {
  return useStore(editorStore, selector);
}

/** Breite und Höhe eines Elements (ResizeObserver). */
export function useSize<T extends HTMLElement>(): [RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/**
 * Ist das Element in der Nähe des sichtbaren Bereichs? Grundlage der Virtualisierung in der
 * Übersicht: Buchseiten werden erst gerendert, wenn sie bis auf `margin` herankommen, und wieder
 * entfernt, wenn sie weit weg sind (Platzhalter haben die feste Höhe der Doppelseite).
 */
export function useNearViewport<T extends HTMLElement>(root: RefObject<HTMLElement | null>, margin = 900) {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setNear(!!e?.isIntersecting), {
      root: root.current,
      rootMargin: `${margin}px 0px`,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [root, margin]);
  return [ref, near] as const;
}
