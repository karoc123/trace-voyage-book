// Persistenz der Buchprojekte unter BOOKS_DIR (PLAN.md 1 und 4):
//
//   books/<bookId>/book.json
//   books/<bookId>/backups/book-<Zeitstempel>.json   (die letzten zehn)
//   books/<bookId>/assets/<Datei>                    (erzeugte Karten, Auto-Layout)
//
// Geschrieben wird immer das ganze Dokument, atomar (temporäre Datei + rename). Gelöschte Bücher
// werden nach `books/.trash/<bookId>-<Zeitstempel>/` verschoben („Zuletzt gelöscht“) und erst
// von dort auf ausdrücklichen Wunsch endgültig entfernt.

import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BookSchemaError,
  createId,
  isValidId,
  migrateBook,
  type BackupInfo,
  type Book,
  type BookSummary,
  type TrashEntry,
} from '@tvb/core';

export const MAX_BACKUPS = 10;
const BACKUP_RE = /^book-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)\.json$/;
/** Ordnername im Papierkorb: `<bookId>-<Zeitstempel wie bei Sicherungen>`. */
/** Sperrschlüssel für Wiederherstellen/Entfernen (keine gültige Buch-ID). */
const TRASH_LOCK = '.trash';
const TRASH_RE = /^([0-9a-z]{6,32})-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)$/;

export class BookNotFoundError extends Error {
  constructor(id: string) {
    super(`Buch ${id} nicht gefunden`);
    this.name = 'BookNotFoundError';
  }
}

/** Das gespeicherte Buch passt nicht mehr zur Fassung, auf der der Client aufgebaut hat. */
export class BookConflictError extends Error {
  constructor(
    id: string,
    readonly currentEtag: string,
  ) {
    super(`Buch ${id} wurde inzwischen anderswo geändert`);
    this.name = 'BookConflictError';
  }
}

/** Versionskennung eines gespeicherten Buchs: Hash des Dateiinhalts (als HTTP-ETag). */
export function etagOf(raw: string): string {
  return `"${createHash('sha1').update(raw).digest('hex').slice(0, 24)}"`;
}

export type VersionedBook = { book: Book; etag: string };

function backupName(date: Date): string {
  return `book-${date.toISOString().replace(/[:.]/g, '-')}.json`;
}

function backupDate(file: string): string | undefined {
  const m = BACKUP_RE.exec(file);
  return m?.[1] ? stampDate(m[1]) : undefined;
}

function stampDate(stamp: string): string {
  const [d, t] = stamp.split('T') as [string, string];
  const [hh, mm, ss, ms] = t.replace('Z', '').split('-');
  return `${d}T${hh}:${mm}:${ss}.${ms}Z`;
}

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

export class BookStore {
  /** Schreibvorgänge je Buch nacheinander (Prüfen und Schreiben bei If-Match ohne Wettlauf). */
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(
    readonly booksDir: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private dir(id: string): string {
    if (!isValidId(id)) throw new BookNotFoundError(id);
    return path.join(this.booksDir, id);
  }

  private bookFile(id: string): string {
    return path.join(this.dir(id), 'book.json');
  }

  /** Erzeugte Dateien des Buchs (Übersichtskarte, Locator-Karten), PLAN.md 7.2. */
  assetsDir(id: string): string {
    return path.join(this.dir(id), 'assets');
  }

  /** Pfad einer Asset-Datei oder `null`, wenn der Name unzulässig ist. */
  assetPath(id: string, file: string): string | null {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(file) || file.includes('..')) return null;
    return path.join(this.assetsDir(id), file);
  }

  private backupsDir(id: string): string {
    return path.join(this.dir(id), 'backups');
  }

  async list(onInvalid?: (id: string, err: unknown) => void): Promise<BookSummary[]> {
    let names: string[];
    try {
      names = await readdir(this.booksDir);
    } catch {
      return [];
    }
    const out: BookSummary[] = [];
    for (const id of names.filter(isValidId)) {
      const file = this.bookFile(id);
      try {
        const [raw, st] = await Promise.all([readFile(file, 'utf8'), stat(file)]);
        const book = migrateBook(JSON.parse(raw));
        out.push({
          id: book.id,
          tripId: book.tripId,
          title: book.title,
          formatId: book.formatId,
          pageCount: book.pages.length,
          updatedAt: st.mtime.toISOString(),
        });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') onInvalid?.(id, err);
      }
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** Liest und migriert ein Buch. `null`, wenn es nicht existiert. */
  async get(id: string): Promise<Book | null> {
    return (await this.read(id))?.book ?? null;
  }

  /** Wie {@link get}, dazu die Versionskennung des Dateiinhalts. */
  async read(id: string): Promise<VersionedBook | null> {
    const raw = await this.readRaw(id);
    return raw === null ? null : { book: migrateBook(JSON.parse(raw)), etag: etagOf(raw) };
  }

  private async readRaw(id: string): Promise<string | null> {
    if (!isValidId(id)) return null;
    try {
      return await readFile(this.bookFile(id), 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  private lock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(id) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const settled = run.catch(() => undefined);
    this.locks.set(id, settled);
    void settled.then(() => {
      if (this.locks.get(id) === settled) this.locks.delete(id);
    });
    return run;
  }

  async exists(id: string): Promise<boolean> {
    return isValidId(id) && exists(this.bookFile(id));
  }

  /** Speichert das ganze Dokument (letzter Stand gewinnt). Validiert vorher. */
  async save(book: Book): Promise<Book> {
    return (await this.saveVersioned(book)).book;
  }

  /**
   * Speichert und liefert die neue Versionskennung. Mit `ifMatch` nur, wenn die Datei noch diese
   * Version hat (sonst {@link BookConflictError}); ohne gilt weiter „letzter Stand gewinnt“.
   */
  async saveVersioned(book: Book, ifMatch?: string): Promise<VersionedBook> {
    const valid = migrateBook(book);
    return this.lock(valid.id, async () => {
      if (ifMatch !== undefined) {
        const raw = await this.readRaw(valid.id);
        if (raw === null) throw new BookNotFoundError(valid.id);
        const current = etagOf(raw);
        if (current !== ifMatch) throw new BookConflictError(valid.id, current);
      }
      const file = this.bookFile(valid.id);
      await mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
      const json = JSON.stringify(valid, null, 2) + '\n';
      try {
        await writeFile(tmp, json);
        await rename(tmp, file);
      } catch (err) {
        await rm(tmp, { force: true });
        throw err;
      }
      return { book: valid, etag: etagOf(json) };
    });
  }

  /** Verschiebt das Buch nach `.trash/` (wiederherstellbar unter „Zuletzt gelöscht“). */
  async remove(id: string): Promise<void> {
    if (!(await this.exists(id))) throw new BookNotFoundError(id);
    await this.lock(id, async () => {
      await mkdir(this.trashDir, { recursive: true });
      let time = this.now().getTime();
      let target = `${id}-${backupName(new Date(time)).slice(5, -5)}`;
      while (await exists(path.join(this.trashDir, target))) target = `${id}-${backupName(new Date(++time)).slice(5, -5)}`;
      await rename(this.dir(id), path.join(this.trashDir, target));
    });
  }

  private get trashDir(): string {
    return path.join(this.booksDir, '.trash');
  }

  /** Ordner eines Papierkorb-Eintrags; nur Namen nach {@link TRASH_RE} (kein Traversal). */
  private trashPath(trashId: string): string {
    if (!TRASH_RE.test(trashId)) throw new BookNotFoundError(trashId);
    return path.join(this.trashDir, trashId);
  }

  /** „Zuletzt gelöscht“, neueste zuerst. Unlesbare Einträge werden übersprungen. */
  async listTrash(onInvalid?: (trashId: string, err: unknown) => void): Promise<TrashEntry[]> {
    let names: string[];
    try {
      names = await readdir(this.trashDir);
    } catch {
      return [];
    }
    const out: TrashEntry[] = [];
    for (const trashId of names) {
      const m = TRASH_RE.exec(trashId);
      if (!m?.[2]) continue;
      try {
        const book = migrateBook(JSON.parse(await readFile(path.join(this.trashDir, trashId, 'book.json'), 'utf8')));
        out.push({
          trashId,
          id: book.id,
          tripId: book.tripId,
          title: book.title,
          pageCount: book.pages.length,
          deletedAt: stampDate(m[2]),
        });
      } catch (err) {
        onInvalid?.(trashId, err);
      }
    }
    return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt) || a.trashId.localeCompare(b.trashId));
  }

  /**
   * Holt ein Buch aus dem Papierkorb zurück. Ist seine ID inzwischen wieder vergeben (etwa durch
   * eine zweite Wiederherstellung desselben Buchs), bekommt es eine neue ID.
   */
  async restoreTrash(trashId: string): Promise<VersionedBook> {
    const src = this.trashPath(trashId);
    return this.lock(TRASH_LOCK, () => this.restoreTrashLocked(trashId, src));
  }

  private async restoreTrashLocked(trashId: string, src: string): Promise<VersionedBook> {
    const original = TRASH_RE.exec(trashId)![1]!;
    let raw: string;
    try {
      raw = await readFile(path.join(src, 'book.json'), 'utf8');
    } catch {
      throw new BookNotFoundError(trashId);
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new BookSchemaError(`book.json im Papierkorb-Eintrag ${trashId} ist kein JSON`);
    }
    const book = migrateBook(json);
    let id = isValidId(book.id) ? book.id : original;
    while (await exists(path.join(this.booksDir, id))) id = createId();
    await rename(src, path.join(this.booksDir, id));
    if (id === book.id) return { book, etag: etagOf(raw) };
    return this.saveVersioned({ ...book, id });
  }

  /** Entfernt einen Papierkorb-Eintrag endgültig. */
  async purgeTrash(trashId: string): Promise<void> {
    const dir = this.trashPath(trashId);
    await this.lock(TRASH_LOCK, async () => {
      if (!(await exists(dir))) throw new BookNotFoundError(trashId);
      await rm(dir, { recursive: true, force: true });
    });
  }

  /** Kopie von `book.json` nach `backups/`, behält die letzten {@link MAX_BACKUPS}. */
  async backup(id: string): Promise<BackupInfo> {
    if (!(await this.exists(id))) throw new BookNotFoundError(id);
    const dir = this.backupsDir(id);
    await mkdir(dir, { recursive: true });
    // Eindeutiger, chronologisch sortierbarer Name: bei Kollision um 1 ms weiterzählen.
    let time = this.now().getTime();
    let name = backupName(new Date(time));
    while (await exists(path.join(dir, name))) name = backupName(new Date(++time));
    await copyFile(this.bookFile(id), path.join(dir, name));
    await this.prune(id);
    const st = await stat(path.join(dir, name));
    return { file: name, createdAt: backupDate(name) ?? '', size: st.size };
  }

  private async prune(id: string): Promise<void> {
    const files = (await readdir(this.backupsDir(id))).filter((f) => BACKUP_RE.test(f)).sort();
    for (const old of files.slice(0, Math.max(0, files.length - MAX_BACKUPS))) {
      await rm(path.join(this.backupsDir(id), old), { force: true });
    }
  }

  /** Sicherungen, neueste zuerst. */
  async listBackups(id: string): Promise<BackupInfo[]> {
    if (!(await this.exists(id))) throw new BookNotFoundError(id);
    let files: string[];
    try {
      files = (await readdir(this.backupsDir(id))).filter((f) => BACKUP_RE.test(f));
    } catch {
      return [];
    }
    const out: BackupInfo[] = [];
    for (const file of files.sort().reverse()) {
      const st = await stat(path.join(this.backupsDir(id), file));
      out.push({ file, createdAt: backupDate(file) ?? '', size: st.size });
    }
    return out;
  }

  /** Stellt eine Sicherung wieder her; der aktuelle Stand wird vorher selbst gesichert. */
  async restore(id: string, file: string): Promise<VersionedBook> {
    if (!BACKUP_RE.test(file)) throw new BookNotFoundError(`${id}/${file}`);
    let raw: string;
    try {
      raw = await readFile(path.join(this.backupsDir(id), file), 'utf8');
    } catch {
      throw new BookNotFoundError(`${id}/${file}`);
    }
    const book = migrateBook(JSON.parse(raw));
    if (book.id !== id) throw new Error('Sicherung gehört zu einem anderen Buch');
    await this.backup(id);
    return this.saveVersioned(book);
  }
}
