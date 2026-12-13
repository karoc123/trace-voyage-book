// Persistenz der Buchprojekte unter BOOKS_DIR (PLAN.md 1 und 4):
//
//   books/<bookId>/book.json
//   books/<bookId>/backups/book-<Zeitstempel>.json   (die letzten zehn)
//   books/<bookId>/assets/<Datei>                    (erzeugte Karten, Auto-Layout)
//
// Geschrieben wird immer das ganze Dokument, atomar (temporäre Datei + rename). Gelöschte Bücher
// werden nach `books/.trash/` verschoben statt endgültig entfernt.

import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isValidId, migrateBook, type BackupInfo, type Book, type BookSummary } from '@tvb/core';

export const MAX_BACKUPS = 10;
const BACKUP_RE = /^book-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)\.json$/;

export class BookNotFoundError extends Error {
  constructor(id: string) {
    super(`Buch ${id} nicht gefunden`);
    this.name = 'BookNotFoundError';
  }
}

function backupName(date: Date): string {
  return `book-${date.toISOString().replace(/[:.]/g, '-')}.json`;
}

function backupDate(file: string): string | undefined {
  const m = BACKUP_RE.exec(file);
  if (!m?.[1]) return undefined;
  const [d, t] = m[1].split('T') as [string, string];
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
    if (!isValidId(id)) return null;
    let raw: string;
    try {
      raw = await readFile(this.bookFile(id), 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
    return migrateBook(JSON.parse(raw));
  }

  async exists(id: string): Promise<boolean> {
    return isValidId(id) && exists(this.bookFile(id));
  }

  /** Speichert das ganze Dokument (letzter Stand gewinnt). Validiert vorher. */
  async save(book: Book): Promise<Book> {
    const valid = migrateBook(book);
    const file = this.bookFile(valid.id);
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify(valid, null, 2) + '\n');
      await rename(tmp, file);
    } catch (err) {
      await rm(tmp, { force: true });
      throw err;
    }
    return valid;
  }

  /** Verschiebt das Buch nach `.trash/` (wiederherstellbar von Hand). */
  async remove(id: string): Promise<void> {
    if (!(await this.exists(id))) throw new BookNotFoundError(id);
    const trash = path.join(this.booksDir, '.trash');
    await mkdir(trash, { recursive: true });
    await rename(this.dir(id), path.join(trash, `${id}-${backupName(this.now()).slice(5, -5)}`));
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
  async restore(id: string, file: string): Promise<Book> {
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
    return this.save(book);
  }
}
