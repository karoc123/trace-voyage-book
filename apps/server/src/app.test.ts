import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  BookSchema,
  layoutOptionsFromContext,
  pageAlternatives,
  relayoutEntry,
  TripDetailSchema,
  TripSummarySchema,
  type Book,
  type LayoutContext,
  type TripDetail,
} from '@tvb/core';
import { generateFixture, type GenerateResult } from '@tvb/fixtures';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import type { Config } from './config.ts';

let tmp: string;
let config: Config;

beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'tvb-server-'));
  await writeFile(path.join(tmp, 'index.html'), '<!doctype html><title>SPA</title>');
  config = {
    host: '127.0.0.1',
    port: 0,
    dataDir: tmp,
    booksDir: tmp,
    cacheDir: tmp,
    webDistDir: tmp,
    imageConcurrency: 2,
    mapDownload: false,
  };
});

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe('server', () => {
  it('meldet Gesundheit', async () => {
    const app = await buildApp(config);
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', dataDir: { readable: true } });
    await app.close();
  });

  it('liefert die SPA unter / und als Fallback für Client-Routen', async () => {
    const app = await buildApp(config);
    for (const url of ['/', '/books/abc']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.body).toContain('<title>SPA</title>');
    }
    await app.close();
  });

  it('antwortet auf unbekannte API-Pfade mit 404 JSON', async () => {
    const app = await buildApp(config);
    const res = await app.inject({ method: 'GET', url: '/api/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'Not Found' });
    await app.close();
  });

  it('meldet ein fehlendes Data-Repo', async () => {
    const app = await buildApp({ ...config, dataDir: path.join(tmp, 'fehlt') });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.json()).toMatchObject({ dataDir: { readable: false } });
    await app.close();
  });
});

describe('API gegen synthetisches Data-Repo', () => {
  let root: string;
  let fixture: GenerateResult;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'tvb-api-'));
    fixture = await generateFixture({ outDir: path.join(root, 'data') });
    await mkdir(path.join(root, 'web'));
    await writeFile(path.join(root, 'web', 'index.html'), '<!doctype html><title>SPA</title>');
    app = await buildApp({
      host: '127.0.0.1',
      port: 0,
      dataDir: path.join(root, 'data'),
      booksDir: path.join(root, 'books'),
      cacheDir: path.join(root, 'cache'),
      webDistDir: path.join(root, 'web'),
      imageConcurrency: 2,
      mapDownload: false,
    });
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const withVideo = () => fixture.entries.find((e) => e.id.endsWith('grenzdorf-kalnik'))!.id;

  it('listet Trips', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/trips' });
    expect(res.statusCode).toBe(200);
    const trips = TripSummarySchema.array().parse(res.json());
    expect(trips).toHaveLength(1);
    expect(trips[0]).toMatchObject({ id: fixture.tripId, entryCount: 12, draft: false, titleImage: 'cover.jpg' });
  });

  it('liefert Trip-Details mit Maßen und Fokuspunkt, ohne Entwürfe und Videos', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/trips/${encodeURIComponent(fixture.tripId)}` });
    expect(res.statusCode).toBe(200);
    const trip = TripDetailSchema.parse(res.json());
    expect(trip.entries).toHaveLength(fixture.entries.filter((e) => !e.draft).length);
    const draft = fixture.entries.find((e) => e.draft)!;
    expect(trip.entries.some((e) => e.id === draft.id)).toBe(false);
    const media = trip.entries.flatMap((e) => e.media);
    expect(media).toHaveLength(fixture.entries.filter((e) => !e.draft).reduce((n, e) => n + e.images, 0));
    expect(media.every((m) => m.width > 0 && m.height > 0 && m.focal.x >= 0 && m.focal.x <= 1)).toBe(true);
    expect(media.some((m) => m.name.endsWith('.mp4'))).toBe(false);
    expect(trip.entries.find((e) => e.id === withVideo())?.media).toHaveLength(3);
    expect(trip.titleImage?.width).toBeGreaterThan(0);
    expect(trip.route?.type).toBe('FeatureCollection');
  });

  it('antwortet 404 für unbekannte Trips', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/trips/gibt-es-nicht' })).statusCode).toBe(404);
  });

  it('liefert Derivate, Originale und 304 bei gleichem ETag', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/trips/${encodeURIComponent(fixture.tripId)}` });
    const trip = TripDetailSchema.parse(res.json());
    const entry = trip.entries.find((e) => e.media.length > 0)!;
    const base = `/api/media/${encodeURIComponent(trip.id)}/${encodeURIComponent(entry.id)}/${encodeURIComponent(entry.media[0]!.name)}`;

    const small = await app.inject({ method: 'GET', url: `${base}?w=300` });
    expect(small.statusCode).toBe(200);
    expect(small.headers['content-type']).toBe('image/jpeg');
    expect((await sharp(small.rawPayload).metadata()).width).toBe(320);

    const again = await app.inject({
      method: 'GET',
      url: `${base}?w=300`,
      headers: { 'if-none-match': String(small.headers.etag) },
    });
    expect(again.statusCode).toBe(304);

    const original = await app.inject({ method: 'GET', url: base });
    expect(original.statusCode).toBe(200);
    expect((await sharp(original.rawPayload).metadata()).width).toBe(entry.media[0]!.width);

    const cover = await app.inject({ method: 'GET', url: `/api/media/${encodeURIComponent(trip.id)}/cover.jpg?w=640` });
    expect(cover.statusCode).toBe(200);
  });

  it('verweigert Videos, ungültige Parameter und Pfad-Ausbrüche', async () => {
    const t = encodeURIComponent(fixture.tripId);
    const e = encodeURIComponent(withVideo());
    expect((await app.inject({ method: 'GET', url: `/api/media/${t}/${e}/clip-2.mp4` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/media/${t}/${e}/x.jpg?w=abc` })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: `/api/media/${t}/..%2F..%2Fdescription.md` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/media/${t}/%2E%2E/description.md` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/media/..%2F..%2Fetc/passwd.jpg` })).statusCode).toBe(404);
  });

  it('legt Bücher an, speichert, sichert, stellt wieder her und löscht', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/books', payload: { tripId: fixture.tripId } });
    expect(created.statusCode).toBe(201);
    const book = BookSchema.parse(created.json());
    expect(Object.keys(book.entries)).toHaveLength(12);

    expect((await app.inject({ method: 'GET', url: '/api/books' })).json()).toHaveLength(1);

    const backup = await app.inject({ method: 'POST', url: `/api/books/${book.id}/backups` });
    expect(backup.statusCode).toBe(201);
    const { file } = backup.json() as { file: string };

    const saved = await app.inject({ method: 'PUT', url: `/api/books/${book.id}`, payload: { ...book, title: 'Neu' } });
    expect(saved.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/api/books/${book.id}` })).json()).toMatchObject({ title: 'Neu' });

    const bad = await app.inject({
      method: 'PUT',
      url: `/api/books/${book.id}`,
      payload: { ...book, schemaVersion: 99 },
    });
    expect(bad.statusCode).toBe(400);
    const wrongId = await app.inject({
      method: 'PUT',
      url: `/api/books/${book.id}`,
      payload: { ...book, id: 'anderes1' },
    });
    expect(wrongId.statusCode).toBe(400);

    const restored = await app.inject({ method: 'POST', url: `/api/books/${book.id}/backups/${file}/restore` });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({ title: book.title });
    expect((await app.inject({ method: 'GET', url: `/api/books/${book.id}/backups` })).json()).toHaveLength(2);

    expect((await app.inject({ method: 'DELETE', url: `/api/books/${book.id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/api/books/${book.id}` })).statusCode).toBe(404);

    // „Zuletzt gelöscht“: auflisten, zurückholen, erneut löschen und endgültig entfernen.
    const trash = (await app.inject({ url: '/api/trash' })).json<{ trashId: string; id: string; title: string }[]>();
    const item = trash.find((t) => t.id === book.id)!;
    expect(item).toMatchObject({ title: book.title });
    const back = await app.inject({ method: 'POST', url: `/api/trash/${item.trashId}/restore` });
    expect(back.statusCode).toBe(200);
    expect(back.headers.etag).toBeTruthy();
    expect(back.json()).toMatchObject({ id: book.id, title: book.title });
    expect((await app.inject({ url: `/api/books/${book.id}` })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: `/api/trash/${item.trashId}/restore` })).statusCode).toBe(404);

    expect((await app.inject({ method: 'DELETE', url: `/api/books/${book.id}` })).statusCode).toBe(204);
    const again = (await app.inject({ url: '/api/trash' })).json<{ trashId: string; id: string }[]>();
    const second = again.find((t) => t.id === book.id)!;
    expect((await app.inject({ method: 'DELETE', url: `/api/trash/${second.trashId}` })).statusCode).toBe(204);
    expect((await app.inject({ url: '/api/trash' })).json<{ id: string }[]>().some((t) => t.id === book.id)).toBe(
      false,
    );
    expect((await app.inject({ method: 'DELETE', url: `/api/trash/${second.trashId}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: '/api/trash/..%2Fbooks' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/trash/%2E%2E/restore' })).statusCode).toBe(404);
  });

  it('erzeugt beim Anlegen einen Vorschlag und bietet die Editor-Schnittstellen an', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/books', payload: { tripId: fixture.tripId } });
    expect(created.statusCode).toBe(201);
    const book = BookSchema.parse(created.json());
    expect(book.pages.length).toBeGreaterThanOrEqual(36);
    expect(book.pages.length % 4).toBe(0);
    expect(book.pages[0]!.kind).toBe('title');
    expect(book.pages.at(-1)!.kind).toBe('closing');
    // Profilbild aus travelers/ → Reisende-Seite; ohne Natural Earth im Cache keine Karte
    expect(book.travelers[0]!.avatarAsset).toMatch(/^reisende-.*\.jpg$/);
    expect(book.pages[1]!.kind).toBe('travelers');
    expect(book.pages.some((p) => p.kind === 'map')).toBe(false);
    const avatar = await app.inject({
      method: 'GET',
      url: `/api/books/${book.id}/assets/${book.travelers[0]!.avatarAsset}`,
    });
    expect(avatar.statusCode).toBe(200);

    // Eintrag ändern und nur seine Seiten neu setzen
    const entryId = Object.keys(book.entries).find((id) => book.pages.some((p) => p.entryId === id))!;
    const relayout = await app.inject({
      method: 'POST',
      url: `/api/books/${book.id}/entries/${encodeURIComponent(entryId)}/layout`,
      payload: { included: false },
    });
    expect(relayout.statusCode).toBe(200);
    const without = BookSchema.parse(relayout.json());
    expect(without.entries[entryId]!.included).toBe(false);
    expect(without.pages.some((p) => p.entryId === entryId)).toBe(false);
    expect(without.pages.length % 4).toBe(0);
    const badPatch = await app.inject({
      method: 'POST',
      url: `/api/books/${book.id}/entries/${encodeURIComponent(entryId)}/layout`,
      payload: { weight: 'riesig' },
    });
    expect(badPatch.statusCode).toBe(400);

    // Alternativen einer Bildseite
    const photo = without.pages.find((p) => p.layoutId === 'auto-photos' && Object.keys(p.slots).length >= 2)!;
    const alts = await app.inject({ method: 'GET', url: `/api/books/${book.id}/pages/${photo.id}/alternatives` });
    expect(alts.statusCode).toBe(200);
    const list = alts.json() as { rank: number }[];
    expect(list.length).toBeGreaterThan(1);
    // Der Browser setzt mit dem Layout-Kontext genauso wie der Server
    const ctxRes = await app.inject({ method: 'GET', url: `/api/books/${book.id}/layout-context` });
    expect(ctxRes.statusCode).toBe(200);
    const layoutCtx = JSON.parse(ctxRes.body) as LayoutContext;
    expect(layoutCtx.fonts?.regular.unitsPerEm).toBeGreaterThan(0);
    const tripDetail = (await app.inject({ method: 'GET', url: `/api/trips/${fixture.tripId}` })).json() as TripDetail;
    const local = pageAlternatives(without, tripDetail, photo.id, layoutOptionsFromContext(layoutCtx));
    expect(JSON.parse(JSON.stringify(local))).toEqual(list);
    const localRelayout = relayoutEntry(
      { ...without, entries: { ...without.entries, [entryId]: { ...without.entries[entryId]!, included: true } } },
      tripDetail,
      entryId,
      layoutOptionsFromContext(layoutCtx),
    );
    expect(localRelayout.pages.some((p) => p.entryId === entryId)).toBe(true);

    const applied = await app.inject({ method: 'POST', url: `/api/books/${book.id}/pages/${photo.id}/alternatives/1` });
    expect(applied.statusCode).toBe(200);
    expect(BookSchema.parse(applied.json()).pages.find((p) => p.id === photo.id)!.manual).toBe(true);

    // Autosave mit Konfliktschutz: If-Match auf der bekannten Fassung, sonst 409
    const current = await app.inject({ method: 'GET', url: `/api/books/${book.id}` });
    const etag = String(current.headers.etag);
    expect(etag).toMatch(/^"[0-9a-f]+"$/);
    const currentBook = current.json() as Book;
    const ok = await app.inject({
      method: 'PUT',
      url: `/api/books/${book.id}`,
      headers: { 'if-match': etag, prefer: 'return=minimal' },
      payload: { ...currentBook, title: 'Gerät A' },
    });
    expect(ok.statusCode).toBe(204);
    expect(ok.headers.etag).not.toBe(etag);
    const stale = await app.inject({
      method: 'PUT',
      url: `/api/books/${book.id}`,
      headers: { 'if-match': etag },
      payload: { ...currentBook, title: 'Gerät B' },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ code: 'conflict', etag: ok.headers.etag });
    expect((await app.inject({ method: 'GET', url: `/api/books/${book.id}` })).json()).toMatchObject({
      title: 'Gerät A',
    });

    // Cover-Export: ohne Maße oder mit Maßen für eine andere Seitenzahl gesperrt (409)
    const coverExport = () =>
      app.inject({ method: 'POST', url: `/api/books/${book.id}/export`, payload: { part: 'cover' } });
    expect((await coverExport()).statusCode).toBe(409);
    const withDims = await app.inject({ method: 'GET', url: `/api/books/${book.id}` });
    const dimsBook = withDims.json() as Book;
    const putDims = await app.inject({
      method: 'PUT',
      url: `/api/books/${book.id}`,
      headers: { 'if-match': String(withDims.headers.etag), prefer: 'return=minimal' },
      payload: {
        ...dimsBook,
        cover: {
          ...dimsBook.cover,
          dims: { totalWmm: 450, totalHmm: 241, spineMm: 8, bleedMm: 18, pages: dimsBook.pages.length + 4 },
        },
      },
    });
    expect(putDims.statusCode).toBe(204);
    const mismatch = await coverExport();
    expect(mismatch.statusCode).toBe(409);
    expect(mismatch.json<{ error: string }>().error).toContain('Coverrechner');

    // Neu generieren: Sicherung, alle Anpassungen weg
    const regen = await app.inject({ method: 'POST', url: `/api/books/${book.id}/regenerate` });
    expect(regen.statusCode).toBe(200);
    const fresh = BookSchema.parse((regen.json() as { book: unknown }).book);
    expect(fresh.entries[entryId]!.included).toBe(true);
    expect(fresh.pages.every((p) => !p.manual)).toBe(true);
    expect((await app.inject({ method: 'GET', url: `/api/books/${book.id}/backups` })).json()).toHaveLength(1);
    expect((await app.inject({ method: 'DELETE', url: `/api/books/${book.id}` })).statusCode).toBe(204);
  }, 60_000);

  it('nimmt Profilbilder an, erzeugt Karten auf Anfrage und liefert Flaggen', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/books', payload: { tripId: fixture.tripId } });
    const book = BookSchema.parse(created.json());
    const png = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#4a7a5c' } })
      .png()
      .toBuffer();
    const up = await app.inject({
      method: 'POST',
      url: `/api/books/${book.id}/assets?traveler=${encodeURIComponent('Erika Muster')}`,
      headers: { 'content-type': 'image/png' },
      payload: png,
    });
    expect(up.statusCode).toBe(201);
    const { file } = up.json() as { file: string };
    expect(file).toMatch(/^reisende-erika-muster-[0-9a-f]{8}\.jpg$/);
    const got = await app.inject({ method: 'GET', url: `/api/books/${book.id}/assets/${file}` });
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('image/jpeg');

    const bad = (headers: Record<string, string>, payload: Buffer | string, query = '?traveler=A') =>
      app.inject({ method: 'POST', url: `/api/books/${book.id}/assets${query}`, headers, payload });
    expect((await bad({ 'content-type': 'image/svg+xml' }, '<svg/>')).statusCode).toBe(415);
    expect((await bad({ 'content-type': 'image/png' }, Buffer.from('kein Bild'))).statusCode).toBe(400);
    expect((await bad({ 'content-type': 'image/png' }, png, '')).statusCode).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/books/fehlt/assets?traveler=A',
          headers: { 'content-type': 'image/png' },
          payload: png,
        })
      ).statusCode,
    ).toBe(404);

    // Karten: ohne Natural Earth im Cache leer, aber gültiger Layout-Kontext
    const maps = await app.inject({
      method: 'POST',
      url: `/api/books/${book.id}/maps`,
      payload: { options: { chapters: 'country', mapStyle: 'flat' } },
    });
    expect(maps.statusCode).toBe(200);
    expect(maps.json()).toHaveProperty('assets');
    const badMaps = await app.inject({
      method: 'POST',
      url: `/api/books/${book.id}/maps`,
      payload: { options: { chapters: 'jahr' } },
    });
    expect(badMaps.statusCode).toBe(400);

    const flag = await app.inject({ method: 'GET', url: '/api/flags/hr' });
    expect(flag.statusCode).toBe(200);
    expect(flag.headers['content-type']).toMatch(/^image\/(svg\+xml|png)/);
    expect((await app.inject({ method: 'GET', url: '/api/flags/qq' })).statusCode).toBe(404);
  }, 60_000);

  it('lehnt Bücher für unbekannte Trips und ungültige Formate ab', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/books', payload: { tripId: 'fehlt' } })).statusCode).toBe(
      404,
    );
    const res = await app.inject({
      method: 'POST',
      url: '/api/books',
      payload: { tripId: fixture.tripId, formatId: 'a4' },
    });
    expect(res.statusCode).toBe(400);
  });
});
