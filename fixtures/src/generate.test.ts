import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { parse } from 'smol-toml';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exists, generateFixture, MARKER_FILE, scaledEntries, type GenerateResult } from './generate.ts';

const ALLOWED = new Set(['810x1440', '1440x810', '1080x1440']);

function splitFrontMatter(md: string): { meta: Record<string, unknown>; body: string } {
  const m = /^\+\+\+\n([\s\S]*?)\n\+\+\+\n([\s\S]*)$/.exec(md);
  if (!m) throw new Error('kein +++-Frontmatter');
  return { meta: parse(m[1] ?? ''), body: m[2] ?? '' };
}

let tmp: string;
let result: GenerateResult;

beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'tvb-fixture-'));
  result = await generateFixture({ outDir: tmp });
}, 60_000);

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe('Fixture-Generator', () => {
  it('erzeugt 12 Einträge plus einen Entwurf mit 0 bis 25 Bildern', () => {
    const regular = result.entries.filter((e) => !e.draft);
    expect(regular).toHaveLength(12);
    expect(result.entries.filter((e) => e.draft)).toHaveLength(1);
    const counts = regular.map((e) => e.images);
    expect(Math.min(...counts)).toBe(0);
    expect(Math.max(...counts)).toBe(25);
  });

  it('schreibt gültiges Trip-Frontmatter, Route und Cover', async () => {
    const { meta, body } = splitFrontMatter(await readFile(path.join(result.tripDir, 'description.md'), 'utf8'));
    expect(meta).toMatchObject({ title: expect.any(String), odometer_km: expect.any(Number) });
    expect(body).toContain('# ');
    const route = JSON.parse(await readFile(path.join(result.tripDir, 'route.geojson'), 'utf8')) as {
      features: { properties: { transport: string } }[];
    };
    expect(route.features.length).toBeGreaterThan(5);
    expect(await exists(path.join(result.tripDir, 'cover.jpg'))).toBe(true);
  });

  it('nutzt mehrere Länder und gültiges Eintrags-Frontmatter', async () => {
    const countries = new Set<unknown>();
    for (const entry of result.entries) {
      const md = await readFile(path.join(result.tripDir, 'entries', entry.id, 'text.md'), 'utf8');
      const { meta } = splitFrontMatter(md);
      expect(meta.date).toBeDefined();
      expect(typeof meta.title).toBe('string');
      expect(meta.draft === true).toBe(entry.draft);
      countries.add(meta.country);
    }
    expect(countries.size).toBeGreaterThanOrEqual(3);
  });

  it('legt Bilder in den realen Auflösungen an, in der Reihenfolge von media.json', async () => {
    let checked = 0;
    for (const entry of result.entries.filter((e) => e.images > 0)) {
      const entryDir = path.join(result.tripDir, 'entries', entry.id);
      const { media } = JSON.parse(await readFile(path.join(entryDir, 'media.json'), 'utf8')) as {
        media: { name: string; description: string }[];
      };
      const files = await readdir(path.join(entryDir, 'media'));
      expect(media.map((m) => m.name).sort()).toEqual([...files].sort());
      for (const { name } of media.filter((m) => !m.name.endsWith('.mp4')).slice(0, 3)) {
        const meta = await sharp(path.join(entryDir, 'media', name)).metadata();
        expect(ALLOWED.has(`${meta.width}x${meta.height}`)).toBe(true);
        expect(meta.hasAlpha).toBe(false);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('enthält ein Video und PNG/WebP-Bilder als Sonderfälle', async () => {
    const all: string[] = [];
    for (const entry of result.entries.filter((e) => e.images > 0)) {
      all.push(...(await readdir(path.join(result.tripDir, 'entries', entry.id, 'media'))));
    }
    expect(all.some((n) => n.endsWith('.mp4'))).toBe(true);
    expect(all.some((n) => n.endsWith('.png'))).toBe(true);
    expect(all.some((n) => n.endsWith('.webp'))).toBe(true);
  });

  it('ist deterministisch', async () => {
    const again = await mkdtemp(path.join(os.tmpdir(), 'tvb-fixture-'));
    try {
      const second = await generateFixture({ outDir: again });
      const read = (dir: string, entryId: string) => readFile(path.join(dir, 'entries', entryId, 'text.md'), 'utf8');
      for (const entry of result.entries) {
        expect(await read(second.tripDir, entry.id)).toBe(await read(result.tripDir, entry.id));
      }
      expect(await readFile(path.join(second.tripDir, 'route.geojson'), 'utf8')).toBe(
        await readFile(path.join(result.tripDir, 'route.geojson'), 'utf8'),
      );
    } finally {
      await rm(again, { recursive: true, force: true });
    }
  }, 60_000);

  it('überschreibt keine fremden Verzeichnisse', async () => {
    const foreign = await mkdtemp(path.join(os.tmpdir(), 'tvb-foreign-'));
    try {
      await writeFile(path.join(foreign, 'wichtig.txt'), 'nicht anfassen');
      await expect(generateFixture({ outDir: foreign })).rejects.toThrow(MARKER_FILE);
      expect(await readFile(path.join(foreign, 'wichtig.txt'), 'utf8')).toBe('nicht anfassen');
    } finally {
      await rm(foreign, { recursive: true, force: true });
    }
  });
});

describe('Lasttest-Einträge', () => {
  it('leitet 60 Einträge mit je 10 Bildern fortlaufend datiert und eindeutig ab', () => {
    const entries = scaledEntries(60, 10);
    expect(entries).toHaveLength(60);
    expect(entries.reduce((n, e) => n + e.images, 0)).toBe(600);
    expect(new Set(entries.map((e) => `${e.date}-${e.slug}`)).size).toBe(60);
    expect(entries.every((e) => !e.draft && e.endDate === undefined)).toBe(true);
    const dates = entries.map((e) => e.date);
    expect([...dates].sort()).toEqual(dates);
    expect(new Set(dates).size).toBe(60);
  });
});
