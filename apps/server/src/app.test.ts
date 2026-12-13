import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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
