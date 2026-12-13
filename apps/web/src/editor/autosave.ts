// Autosave mit Konfliktschutz (PLAN.md 6, 12): entprellt, nie zwei Speichervorgänge gleichzeitig,
// immer mit If-Match auf der zuletzt bekannten Fassung. Hat jemand anderes (zweites Gerät, Tab)
// inzwischen gespeichert, antwortet der Server 409 → Zustand `conflict`; der Nutzer entscheidet:
// neu laden oder „meine Fassung behalten“ (Speichern ohne If-Match, letzter Stand gewinnt).

import type { Book } from '@tvb/core';
import type { SaveResult } from '../api.ts';

export type SaveState = 'saved' | 'pending' | 'saving' | 'conflict' | 'error';

export type SaveStatus = { state: SaveState; etag: string | null; error?: string };

export type AutosaveDeps = {
  save: (book: Book, ifMatch: string | null) => Promise<SaveResult>;
  onStatus: (status: SaveStatus) => void;
  /** Entprellung nach der letzten Änderung. */
  delayMs?: number;
  /** Erneuter Versuch nach Netzfehlern. */
  retryMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
};

export class Autosaver {
  private latest: Book | null = null;
  private saved: Book | null;
  private inFlight: Promise<void> | null = null;
  private timer: unknown = null;
  private status: SaveStatus;
  private overwrite = false;
  private disposed = false;
  private readonly delayMs: number;
  private readonly retryMs: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(
    private readonly deps: AutosaveDeps,
    book: Book,
    etag: string | null,
  ) {
    this.saved = book;
    this.status = { state: 'saved', etag };
    this.delayMs = deps.delayMs ?? 800;
    this.retryMs = deps.retryMs ?? 5000;
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  get etag(): string | null {
    return this.status.etag;
  }

  get state(): SaveState {
    return this.status.state;
  }

  /** Gibt es Änderungen, die noch nicht auf dem Server sind? */
  get dirty(): boolean {
    return this.latest !== null && this.latest !== this.saved;
  }

  private set(status: Partial<SaveStatus> & { state: SaveState }) {
    const next: SaveStatus = { state: status.state, etag: status.etag !== undefined ? status.etag : this.status.etag };
    if (status.error) next.error = status.error;
    this.status = next;
    this.deps.onStatus(next);
  }

  /** Das Buch hat sich geändert (Undo/Redo eingeschlossen). */
  change(book: Book) {
    if (this.disposed) return;
    if (book === this.saved && !this.inFlight) {
      this.latest = null;
      this.clear();
      if (this.status.state === 'pending') this.set({ state: 'saved' });
      return;
    }
    this.latest = book;
    if (this.status.state === 'conflict') return;
    if (this.status.state !== 'saving') this.set({ state: 'pending' });
    this.schedule(this.delayMs);
  }

  private clear() {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }

  private schedule(ms: number) {
    this.clear();
    this.timer = this.setTimer(() => {
      this.timer = null;
      void this.run();
    }, ms);
  }

  private run(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.inFlight) return this.inFlight;
    const book = this.latest;
    if (!book || book === this.saved) {
      this.latest = null;
      if (this.status.state !== 'conflict') this.set({ state: 'saved' });
      return Promise.resolve();
    }
    if (this.status.state === 'conflict' && !this.overwrite) return Promise.resolve();
    const ifMatch = this.overwrite ? null : this.status.etag;
    this.overwrite = false;
    this.set({ state: 'saving' });
    this.inFlight = this.deps
      .save(book, ifMatch)
      .then((result) => {
        if (this.disposed) return;
        if (result.status === 'conflict') {
          this.set({ state: 'conflict', etag: this.status.etag });
          this.serverEtag = result.etag;
          return;
        }
        this.saved = book;
        if (this.latest === book) this.latest = null;
        this.set({ state: this.latest ? 'pending' : 'saved', etag: result.etag });
      })
      .catch((err: unknown) => {
        if (this.disposed) return;
        this.set({ state: 'error', error: err instanceof Error ? err.message : String(err) });
        this.schedule(this.retryMs);
      })
      .finally(() => {
        this.inFlight = null;
        if (!this.disposed && this.latest && this.status.state === 'pending') this.schedule(0);
      });
    return this.inFlight;
  }

  /** Version, die der Server bei einem Konflikt gemeldet hat. */
  serverEtag: string | null = null;

  /**
   * Sofort speichern und warten (vor Export, beim Verlassen der Seite). `true`, wenn danach alles
   * gespeichert ist.
   */
  async flush(): Promise<boolean> {
    this.clear();
    for (let i = 0; i < 5; i++) {
      if (this.inFlight) await this.inFlight;
      if (!this.dirty || this.status.state === 'conflict') break;
      await this.run();
      if (this.status.state === 'error') break;
    }
    return !this.dirty && this.status.state === 'saved';
  }

  /** Konflikt: die eigene Fassung trotzdem speichern (ohne If-Match, letzter Stand gewinnt). */
  keepMine(): Promise<boolean> {
    this.overwrite = true;
    if (!this.latest) this.latest = this.saved;
    this.saved = null;
    this.set({ state: 'pending' });
    return this.flush();
  }

  /** Nach dem Laden einer Fassung vom Server (Neu laden, Sicherung, Neu generieren). */
  reset(book: Book, etag: string | null) {
    this.clear();
    this.latest = null;
    this.saved = book;
    this.overwrite = false;
    this.serverEtag = null;
    this.set({ state: 'saved', etag });
  }

  dispose() {
    this.disposed = true;
    this.clear();
  }
}
