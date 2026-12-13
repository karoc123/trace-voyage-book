import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateFixture, type GenerateResult } from '@tvb/fixtures';
import { blocksToPlainText } from '@tvb/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DataRepoReader, isSafeSegment, type RawTrip } from './reader.ts';

let tmp: string;
let fixture: GenerateResult;
let reader: DataRepoReader;
let trip: RawTrip;

beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'tvb-reader-'));
  fixture = await generateFixture({ outDir: path.join(tmp, 'data') });
  reader = new DataRepoReader(path.join(tmp, 'data'));
  trip = (await reader.readTrip(fixture.tripId))!;
}, 60_000);

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const entry = (slug: string) => {
  const e = trip.entries.find((x) => x.id.endsWith(slug));
  if (!e) throw new Error(`Eintrag ${slug} fehlt`);
  return e;
};

describe('DataRepoReader mit synthetischem Trip', () => {
  it('listet den Trip', async () => {
    expect(await reader.listTripIds()).toEqual([fixture.tripId]);
  });

  it('liest Trip-Metadaten, Route und Titelbild', () => {
    expect(trip.title).toBe('Alpen-Adria-Runde (fiktiv)');
    expect(trip.odometerKm).toBe(1873);
    expect(trip.travelers).toEqual(['Mara Beispiel', 'Jonas Testmann']);
    expect(trip.titleImage).toBe('cover.jpg');
    expect(trip.route?.features.length).toBeGreaterThan(5);
    expect(trip.startDate).toBe('2025-06-02');
    expect(trip.endDate).toBe('2025-06-16');
    expect(trip.countries).toEqual(['Germany', 'Austria', 'Slovenia', 'Croatia']);
    // Führende Titel-H1 der Beschreibung ist entfernt.
    expect(trip.descriptionBlocks[0]?.type).toBe('paragraph');
    expect(trip.dataHash).toMatch(/^[0-9a-f]{16}$/);
    expect(trip.warnings).toEqual([]);
  });

  it('überspringt den Entwurf und sortiert chronologisch', () => {
    expect(trip.entries).toHaveLength(12);
    expect(trip.skippedDrafts).toBe(1);
    expect(trip.entries.some((e) => e.id.includes('entwurf'))).toBe(false);
    const dates = trip.entries.map((e) => e.date);
    expect([...dates].sort()).toEqual(dates);
  });

  it('übernimmt Bilder in der Reihenfolge von media.json und lässt Videos weg', () => {
    const kalnik = entry('grenzdorf-kalnik');
    expect(kalnik.media.map((m) => m.name)).toEqual(['img-01.jpg', 'img-02.jpg', 'img-03.jpg']);
    expect(entry('drei-tage-im-tal-der-muehlen').media).toHaveLength(25);
    expect(entry('ruhetag').media).toEqual([]);
    const total = trip.entries.reduce((n, e) => n + e.media.length, 0);
    expect(total).toBe(fixture.imageCount - 2); // ohne die zwei Bilder des Entwurfs
    expect(entry('aufbruch-in-lindenbach').media[0]?.description).toMatch(/^Bild 01-01/);
  });

  it('liest PNG und WebP', () => {
    const names = entry('insel-bralovac').media.map((m) => m.name);
    expect(names).toContain('img-03.png');
    expect(names).toContain('img-05.webp');
  });

  it('liest Frontmatter-Felder, mehrtägige Einträge und fehlende Koordinaten', () => {
    const first = entry('aufbruch-in-lindenbach');
    expect(first).toMatchObject({
      title: 'Aufbruch in Lindenbach',
      date: '2025-06-02',
      country: 'Germany',
      weather: '⛅ 18 °C',
      temperatureC: 18,
      location: { lat: 47.857, lon: 12.118 },
    });
    expect(first.endDate).toBeUndefined();
    expect(entry('drei-tage-im-tal-der-muehlen').endDate).toBe('2025-06-08');
    expect(entry('warten-auf-die-faehre').location).toBeUndefined();
  });

  it('bereitet den Text auf (Titel-H1 weg, Links als Text, Liste, Überschrift, kein Bild/HTML)', () => {
    const first = entry('aufbruch-in-lindenbach');
    expect(first.blocks[0]?.type).toBe('paragraph');
    const firstText = blocksToPlainText(first.blocks);
    expect(firstText).toContain('auf der Wanderkarte grob geplant');
    expect(firstText).not.toContain('https://');

    const pass = entry('ueber-den-felsenpass');
    expect(pass.blocks.some((b) => b.type === 'heading' && b.level === 2)).toBe(true);
    const list = pass.blocks.find((b) => b.type === 'list');
    expect(list?.type === 'list' && list.items).toHaveLength(3);

    const see = entry('am-gruensee');
    const seeText = blocksToPlainText(see.blocks);
    expect(seeText).not.toContain('HTML im Markdown');
    expect(seeText).not.toContain('Bild im Text');
    expect(see.textMd).toContain('<div'); // Rohtext bleibt unverändert erhalten

    expect(entry('ein-langer-tag-in-vrbje').blocks.length).toBeGreaterThanOrEqual(14);
  });

  it('liefert null für unbekannte oder unsichere Trip-IDs', async () => {
    expect(await reader.readTrip('gibt-es-nicht')).toBeNull();
    expect(await reader.readTrip('../data')).toBeNull();
    expect(await reader.readTrip('.')).toBeNull();
  });

  it('ist deterministisch (gleicher dataHash bei erneutem Lesen)', async () => {
    const again = await reader.readTrip(fixture.tripId);
    expect(again?.dataHash).toBe(trip.dataHash);
  });
});

describe('DataRepoReader mit Sonderfällen', () => {
  let dir: string;
  let special: RawTrip;

  beforeAll(async () => {
    dir = path.join(tmp, 'special');
    const t = path.join(dir, 'trips', 'sonderfall');
    const e = (id: string) => path.join(t, 'entries', id);
    await mkdir(path.join(e('2024-01-01-a'), 'media'), { recursive: true });
    await mkdir(path.join(e('2024-01-02-b'), 'media'), { recursive: true });
    await mkdir(e('2024-01-03-c'), { recursive: true });
    await mkdir(e('2024-01-04-ohne-text'), { recursive: true });
    await writeFile(
      path.join(t, 'description.md'),
      '+++\ntitle = "Sonderfall"\ntravelers = ["A. Test", "B. Test"]\ntitle_image = "fehlt.jpg"\nodometer_km = "1234"\n+++\nText',
    );
    await writeFile(
      path.join(t, 'meta.json'),
      JSON.stringify({ start_date: '2023-12-31', distance_km: 99.5, distance_by_day_km: { '2024-01-01': 10 } }),
    );
    await writeFile(path.join(t, 'title.png'), 'kein echtes Bild');
    await writeFile(path.join(t, 'route.geojson'), '{ kaputt');
    // a: kein media.json → alle Bilder alphabetisch; Video und Textdatei werden übersprungen
    await writeFile(
      path.join(e('2024-01-01-a'), 'text.md'),
      '+++\ndate = "2024-01-01"\n+++\n# Überschrift als Titel\n\nText',
    );
    for (const f of ['b.jpg', 'a.JPG', 'film.MOV', 'notiz.txt'])
      await writeFile(path.join(e('2024-01-01-a'), 'media', f), 'x');
    // b: media.json mit fehlender Datei und nicht gelistetem Bild, kaputte Koordinaten
    await writeFile(
      path.join(e('2024-01-02-b'), 'text.md'),
      '+++\ndate = 2024-01-02\nend_date = 2024-01-02\ntitle = "B"\nlat = 123\nlon = 5\n+++\n',
    );
    await writeFile(
      path.join(e('2024-01-02-b'), 'media.json'),
      JSON.stringify({ media: [{ name: 'weg.jpg' }, { name: 'z.jpg', description: 'Z' }] }),
    );
    for (const f of ['z.jpg', 'extra.webp']) await writeFile(path.join(e('2024-01-02-b'), 'media', f), 'x');
    // c: kaputtes Frontmatter
    await writeFile(path.join(e('2024-01-03-c'), 'text.md'), '+++\ndate = = kaputt\n+++\nNur Text');
    special = (await new DataRepoReader(dir).readTrip('sonderfall'))!;
  });

  it('liest Trip-Werte aus Frontmatter und meta.json', () => {
    expect(special.travelers).toEqual(['A. Test', 'B. Test']);
    expect(special.odometerKm).toBe(1234);
    expect(special.titleImage).toBe('title.png');
    expect(special.route).toBeNull();
    expect(special.startDate).toBe('2023-12-31');
    expect(special.stats).toEqual({ distanceKm: 99.5, distanceByDayKm: { '2024-01-01': 10 } });
  });

  it('nimmt Titel aus der H1, Bilder alphabetisch ohne Video', () => {
    const a = special.entries.find((x) => x.id === '2024-01-01-a')!;
    expect(a.title).toBe('Überschrift als Titel');
    expect(a.blocks).toEqual([{ type: 'paragraph', inlines: [{ text: 'Text' }] }]);
    expect(a.media.map((m) => m.name)).toEqual(['a.JPG', 'b.jpg']);
  });

  it('meldet fehlende/ungelistete Bilder und behält die media.json-Reihenfolge', () => {
    const b = special.entries.find((x) => x.id === '2024-01-02-b')!;
    expect(b.media).toEqual([
      { name: 'z.jpg', description: 'Z' },
      { name: 'extra.webp', description: '' },
    ]);
    expect(b.endDate).toBeUndefined();
    expect(b.location).toBeUndefined();
  });

  it('sammelt Warnungen statt abzubrechen', () => {
    const codes = special.warnings.map((w) => `${w.code}:${w.path}`);
    expect(codes).toEqual(
      expect.arrayContaining([
        'title-image-missing:fehlt.jpg',
        'route-invalid:route.geojson',
        'media-unsupported:entries/2024-01-01-a/media/notiz.txt',
        'media-missing:entries/2024-01-02-b/media/weg.jpg',
        'media-unlisted:entries/2024-01-02-b/media/extra.webp',
        'coords-invalid:entries/2024-01-02-b/text.md',
        'frontmatter-invalid:entries/2024-01-03-c/text.md',
        'entry-date-missing:entries/2024-01-03-c/text.md',
        'entry-text-missing:entries/2024-01-04-ohne-text/text.md',
      ]),
    );
    expect(codes.some((c) => c.includes('film.MOV'))).toBe(false);
    expect(special.entries.map((e) => e.id)).toEqual(['2024-01-03-c', '2024-01-01-a', '2024-01-02-b']);
  });
});

describe('isSafeSegment', () => {
  it('lässt normale Namen inkl. Umlauten zu und blockt Traversal', () => {
    expect(isSafeSegment('2023-05-28-wieder-in-bräkentorp')).toBe(true);
    expect(isSafeSegment('img 01.jpg')).toBe(true);
    for (const bad of ['', '.', '..', '.hidden', 'a/b', 'a\\b', 'a\0b']) expect(isSafeSegment(bad)).toBe(false);
  });
});
