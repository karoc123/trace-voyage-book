import { mkdtemp, readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BookSchemaError, createBook, type Book } from '@tvb/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BookConflictError, BookNotFoundError, BookStore, MAX_BACKUPS } from './store.ts';

let tmp: string;
let clock: number;
let store: BookStore;

const book = (id: string, title = 'Testbuch'): Book =>
  createBook({
    id,
    trip: { id: 'trip-a', title, travelers: ['Erika Muster'], entries: [{ id: 'e1' }, { id: 'e2' }], dataHash: 'abc' },
    now: new Date('2026-01-01T00:00:00Z'),
  });

beforeEach(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'tvb-books-'));
  clock = Date.parse('2026-03-01T10:00:00Z');
  store = new BookStore(tmp, () => new Date(clock));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe('BookStore', () => {
  it('speichert, liest und listet Bücher', async () => {
    await store.save(book('abc123def456'));
    await store.save(book('zzz999yyy888', 'Zweites'));
    expect((await store.get('abc123def456'))?.title).toBe('Testbuch');
    const list = await store.list();
    expect(list.map((b) => b.id).sort()).toEqual(['abc123def456', 'zzz999yyy888']);
    expect(list[0]).toMatchObject({ tripId: 'trip-a', pageCount: 0, formatId: 'epubli-quadrat-205' });
  });

  it('liefert null für unbekannte oder ungültige IDs', async () => {
    expect(await store.get('fehlt123')).toBeNull();
    expect(await store.get('../etc')).toBeNull();
    expect(await store.exists('../etc')).toBe(false);
  });

  it('lehnt ungültige Dokumente ab', async () => {
    const bad = { ...book('abc123def456'), formatId: 'a4' } as unknown as Book;
    await expect(store.save(bad)).rejects.toBeInstanceOf(BookSchemaError);
    expect(await store.exists('abc123def456')).toBe(false);
  });

  it('überspringt kaputte Bücher in der Liste und meldet sie', async () => {
    await store.save(book('abc123def456'));
    await mkdir(path.join(tmp, 'kaputt1'));
    await writeFile(path.join(tmp, 'kaputt1', 'book.json'), '{');
    const invalid: string[] = [];
    expect(await store.list((id) => invalid.push(id))).toHaveLength(1);
    expect(invalid).toEqual(['kaputt1']);
  });

  it('behält nur die letzten zehn Sicherungen', async () => {
    await store.save(book('abc123def456'));
    for (let i = 0; i < MAX_BACKUPS + 3; i++) {
      await store.backup('abc123def456');
      clock += 60_000;
    }
    const backups = await store.listBackups('abc123def456');
    expect(backups).toHaveLength(MAX_BACKUPS);
    expect(backups[0]!.createdAt).toBe('2026-03-01T10:12:00.000Z');
    expect(backups.at(-1)!.createdAt).toBe('2026-03-01T10:03:00.000Z');
  });

  it('vergibt bei gleicher Zeit eindeutige Sicherungsnamen', async () => {
    await store.save(book('abc123def456'));
    const a = await store.backup('abc123def456');
    const b = await store.backup('abc123def456');
    expect(a.file).not.toBe(b.file);
  });

  it('stellt eine Sicherung wieder her und sichert vorher den aktuellen Stand', async () => {
    await store.save(book('abc123def456', 'Alt'));
    const { file } = await store.backup('abc123def456');
    clock += 1000;
    await store.save({ ...book('abc123def456'), title: 'Neu' });
    const restored = await store.restore('abc123def456', file);
    expect(restored.book.title).toBe('Alt');
    expect((await store.get('abc123def456'))?.title).toBe('Alt');
    expect(await store.listBackups('abc123def456')).toHaveLength(2);
    await expect(store.restore('abc123def456', '../book.json')).rejects.toBeInstanceOf(BookNotFoundError);
  });

  it('verschiebt gelöschte Bücher in den Papierkorb', async () => {
    await store.save(book('abc123def456'));
    await store.remove('abc123def456');
    expect(await store.get('abc123def456')).toBeNull();
    expect(await readdir(path.join(tmp, '.trash'))).toHaveLength(1);
    await expect(store.remove('abc123def456')).rejects.toBeInstanceOf(BookNotFoundError);
  });

  it('listet den Papierkorb, holt Bücher zurück und löscht endgültig', async () => {
    await store.save(book('abc123def456', 'Erstes'));
    await store.save(book('zzz999yyy888', 'Zweites'));
    await mkdir(path.join(tmp, 'abc123def456', 'assets'), { recursive: true });
    await writeFile(path.join(tmp, 'abc123def456', 'assets', 'karte-links.svg'), '<svg/>');
    await store.remove('abc123def456');
    clock += 60_000;
    await store.remove('zzz999yyy888');

    const trash = await store.listTrash();
    expect(trash.map((t) => [t.id, t.title])).toEqual([
      ['zzz999yyy888', 'Zweites'],
      ['abc123def456', 'Erstes'],
    ]);
    expect(trash[1]).toMatchObject({ tripId: 'trip-a', pageCount: 0, deletedAt: '2026-03-01T10:00:00.000Z' });
    expect(trash[1]!.trashId).toBe('abc123def456-2026-03-01T10-00-00-000Z');

    const restored = await store.restoreTrash(trash[1]!.trashId);
    expect(restored.book.id).toBe('abc123def456');
    expect((await store.get('abc123def456'))?.title).toBe('Erstes');
    expect(await readdir(path.join(tmp, 'abc123def456', 'assets'))).toEqual(['karte-links.svg']);
    expect((await store.listTrash()).map((t) => t.id)).toEqual(['zzz999yyy888']);

    await store.purgeTrash(trash[0]!.trashId);
    expect(await store.listTrash()).toEqual([]);
    expect(await store.get('zzz999yyy888')).toBeNull();
    await expect(store.purgeTrash(trash[0]!.trashId)).rejects.toBeInstanceOf(BookNotFoundError);
    await expect(store.restoreTrash(trash[0]!.trashId)).rejects.toBeInstanceOf(BookNotFoundError);
  });

  it('vergibt beim Zurückholen eine neue ID, wenn die alte wieder belegt ist', async () => {
    await store.save(book('abc123def456', 'Erste Fassung'));
    await store.remove('abc123def456');
    await store.save(book('abc123def456', 'Neu angelegt'));
    // Zweimal im selben Augenblick gelöscht: zwei Einträge, keiner überschrieben.
    await store.remove('abc123def456');
    await store.save(book('abc123def456', 'Aktuell'));

    const trash = await store.listTrash();
    expect(trash.map((t) => t.title).sort()).toEqual(['Erste Fassung', 'Neu angelegt']);
    const restored = await store.restoreTrash(trash.find((t) => t.title === 'Erste Fassung')!.trashId);
    expect(restored.book.id).not.toBe('abc123def456');
    expect(restored.book.id).toMatch(/^[0-9a-z]{6,32}$/);
    expect((await store.get(restored.book.id))?.title).toBe('Erste Fassung');
    expect((await store.get('abc123def456'))?.title).toBe('Aktuell');
    expect((await store.list()).map((b) => b.title).sort()).toEqual(['Aktuell', 'Erste Fassung']);
  });

  it('weist ungültige Papierkorb-IDs ab und überspringt fremde Ordner', async () => {
    await mkdir(path.join(tmp, '.trash', 'kaputt-ordner'), { recursive: true });
    await mkdir(path.join(tmp, '.trash', 'abc123def456-2026-03-01T10-00-00-000Z'), { recursive: true });
    const skipped: string[] = [];
    expect(await store.listTrash((id) => skipped.push(id))).toEqual([]);
    expect(skipped).toEqual(['abc123def456-2026-03-01T10-00-00-000Z']);
    for (const bad of ['..', '../abc123def456', 'kaputt-ordner', 'abc123def456', 'ABC123DEF456-2026-03-01T10-00-00-000Z']) {
      await expect(store.restoreTrash(bad)).rejects.toBeInstanceOf(BookNotFoundError);
      await expect(store.purgeTrash(bad)).rejects.toBeInstanceOf(BookNotFoundError);
    }
    expect(await readdir(path.join(tmp, '.trash'))).toHaveLength(2);
  });

  it('lässt nur einfache Asset-Dateinamen zu', () => {
    expect(store.assetPath('abc123def456', 'karte-links.svg')).toBe(
      path.join(tmp, 'abc123def456', 'assets', 'karte-links.svg'),
    );
    for (const bad of ['../book.json', '.versteckt', 'a/b.svg', 'a..svg', '', 'x'.repeat(200)]) {
      expect(store.assetPath('abc123def456', bad), bad).toBeNull();
    }
  });

  it('speichert mit If-Match nur auf der erwarteten Fassung (Konfliktschutz des Editors)', async () => {
    const first = await store.saveVersioned(book('abc123def456', 'Eins'));
    expect((await store.read('abc123def456'))?.etag).toBe(first.etag);
    const second = await store.saveVersioned({ ...first.book, title: 'Zwei' }, first.etag);
    expect(second.etag).not.toBe(first.etag);
    // Ein zweites Gerät arbeitet noch auf der ersten Fassung
    const stale = store.saveVersioned({ ...first.book, title: 'Drei' }, first.etag);
    await expect(stale).rejects.toBeInstanceOf(BookConflictError);
    await expect(stale).rejects.toMatchObject({ currentEtag: second.etag });
    expect((await store.get('abc123def456'))?.title).toBe('Zwei');
    // Ohne If-Match gilt „letzter Stand gewinnt“
    await store.saveVersioned({ ...first.book, title: 'Vier' });
    expect((await store.get('abc123def456'))?.title).toBe('Vier');
  });

  it('lässt von zwei gleichzeitigen bedingten Speicherungen nur eine durch', async () => {
    const first = await store.saveVersioned(book('abc123def456'));
    const results = await Promise.allSettled([
      store.saveVersioned({ ...first.book, title: 'A' }, first.etag),
      store.saveVersioned({ ...first.book, title: 'B' }, first.etag),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });
});
