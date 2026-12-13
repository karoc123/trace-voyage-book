// Editor Ende-zu-Ende am Handy (390 × 844, Touch) gegen die synthetischen Fixtures:
// Buch anlegen → Seite öffnen → Alternative wählen → Bild tauschen → Undo → Export → PDF laden →
// Druckprüfung → Cover öffnen → Titel ändern → Maße eintragen → Cover exportieren → Cover-PDF laden;
// dasselbe verkürzt für den Bildband.
// Wird übersprungen, wenn Chromium oder die gebaute SPA fehlen (`pnpm exec playwright install chromium`
// bzw. `pnpm build`). Mit TVB_SCREENSHOTS=<Ordner> legt der Test Screenshots der Ansichten ab.

import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateFixture } from '@tvb/fixtures';
import { buildApp } from '../app.ts';
import { launchBrowser } from '../export/exporter.ts';

const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../web/dist');
const shotDir = process.env.TVB_SCREENSHOTS;

async function noHorizontalScroll(page: Page) {
  // Als Ausdruck, weil der Server ohne DOM-Typen kompiliert.
  const [scroll, client] = await page.evaluate<[number, number]>(
    '[document.documentElement.scrollWidth, document.documentElement.clientWidth]',
  );
  expect(scroll, 'horizontales Scrollen').toBeLessThanOrEqual(client);
}

async function shot(page: Page, name: string) {
  await noHorizontalScroll(page);
  if (!shotDir) return;
  await mkdir(shotDir, { recursive: true });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.screenshot({ path: path.join(shotDir, `${name}.png`) });
}

async function mobileContext(browser: Browser) {
  return browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    acceptDownloads: true,
    locale: 'de-DE',
  });
}

describe('Editor am Handy', () => {
  let root: string | undefined;
  let browser: Browser | null = null;
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;
  let base = '';

  beforeAll(async () => {
    if (!existsSync(path.join(webDist, 'index.html'))) return;
    try {
      browser = await launchBrowser();
    } catch {
      browser = null;
      return;
    }
    root = await mkdtemp(path.join(os.tmpdir(), 'tvb-editor-'));
    await generateFixture({ outDir: path.join(root, 'data') });
    app = await buildApp({
      host: '127.0.0.1',
      port: 0,
      dataDir: path.join(root, 'data'),
      booksDir: path.join(root, 'books'),
      cacheDir: path.join(root, 'cache'),
      webDistDir: webDist,
      imageConcurrency: 2,
      mapDownload: false,
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.address();
    base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await browser?.close();
    if (root) await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }, 60_000);

  it('legt ein Buch an, bearbeitet eine Seite, macht rückgängig und lädt das PDF', async (ctx) => {
    if (!browser) return ctx.skip();
    const context = await mobileContext(browser);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      // Start
      await page.goto(`${base}/`);
      await page.getByTestId('start').getByRole('button', { name: 'Buch', exact: true }).first().waitFor();
      await shot(page, '01-start');

      // Buch anlegen
      await page.getByTestId('start').getByRole('button', { name: 'Buch', exact: true }).first().tap();
      await page.getByTestId('new-book').waitFor();
      await shot(page, '02-neues-buch');
      await page.getByTestId('create-book').tap();

      // Übersicht
      await page.getByTestId('overview').waitFor();
      await page.locator('.pagebtn').nth(3).waitFor();
      await page.waitForTimeout(300);
      await shot(page, '03-uebersicht');

      // Seite öffnen
      await page.locator('.pagebtn').nth(3).tap();
      await page.getByTestId('stage').waitFor();
      await page.getByTestId('alternatives').waitFor();
      await shot(page, '04-seite-layout');

      // Alternative wählen – auf der ersten Seite, die welche hat (Blättern über den Pager).
      const alts = page.getByTestId('alternatives').locator('.alt');
      for (let i = 0; i < 20 && (await alts.count()) < 2; i++) {
        await page.getByRole('button', { name: 'Nächste Seite' }).tap();
        await page.waitForTimeout(150);
      }
      expect(await alts.count()).toBeGreaterThan(1);
      await alts.nth(1).tap();
      await expect.poll(() => alts.nth(1).getAttribute('aria-pressed')).toBe('true');
      await expect
        .poll(() => page.getByTestId('save-state').first().getAttribute('data-state'), { timeout: 10_000 })
        .toBe('saved');
      await shot(page, '05-alternative');

      // Bild tauschen: Reiter Bilder, erst Foto, dann Slot
      await page.getByRole('tab', { name: 'Bilder' }).tap();
      await page.getByTestId('photos').waitFor();
      const slot = page.locator('.slothit').first();
      await slot.waitFor();
      const slotMedia = () => slot.getAttribute('data-media');
      const srcBefore = await slotMedia();
      const photos = page.getByTestId('photos').locator('.photo');
      expect(await photos.count()).toBeGreaterThan(1);
      await photos.last().tap();
      await shot(page, '06-bilder-gewaehlt');
      await slot.tap();
      await expect.poll(slotMedia).not.toBe(srcBefore);
      await shot(page, '07-bild-getauscht');

      // Undo
      await page.getByRole('button', { name: 'Rückgängig' }).first().tap();
      await expect.poll(slotMedia).toBe(srcBefore);

      // Ausschnittmodus (Screenshot)
      if (!(await slot.getAttribute('class'))?.includes('target')) await slot.tap();
      await page.getByRole('button', { name: 'Ausschnitt' }).tap();
      await page.getByTestId('crop-dpi').waitFor();
      await shot(page, '08-ausschnitt');
      await page.getByTestId('crop-done').tap();

      // Eintrag- und Seite-Reiter (Screenshots)
      await page.getByRole('tab', { name: 'Eintrag' }).tap();
      await shot(page, '09-seite-eintrag');
      await page.getByRole('tab', { name: 'Seite', exact: true }).tap();
      await shot(page, '10-seite-seite');

      // Export
      await page.goBack();
      await page.getByTestId('overview').waitFor();
      await page.getByRole('button', { name: 'Exportieren' }).tap();

      // Druckprüfung: listet Befunde, Sprung zur Stelle, Bestätigen entsperrt den Export.
      const preflight = page.getByTestId('preflight');
      await preflight.waitFor();
      await expect.poll(() => preflight.textContent(), { timeout: 20_000 }).not.toMatch(/wird (noch )?gemessen/);
      await shot(page, '11a-druckpruefung');
      const items = preflight.getByTestId('preflight-item');
      const codes = await items.evaluateAll((els) => els.map((e) => e.getAttribute('data-code')));
      expect(codes, 'frisches Buch: Cover-Maße fehlen').toContain('cover-estimated');
      expect(codes).not.toContain('page-count');
      const jump = preflight.getByTestId('preflight-jump').first();
      if (await jump.count()) {
        const before = page.url();
        await jump.tap();
        await expect.poll(() => page.url()).not.toBe(before);
        await page.goBack();
        await preflight.waitFor();
      }
      const showAll = preflight.getByRole('button', { name: /^Alle \d+ zeigen$/ });
      if (await showAll.count()) await showAll.tap();
      const confirms = preflight.getByTestId('preflight-confirm');
      for (let i = 0; i < (await confirms.count()); i++) await confirms.nth(i).check();
      await expect.poll(() => page.getByTestId('export-locked').count()).toBe(0);
      await page.getByTestId('export-start').tap();
      await page.getByTestId('export-job').waitFor();
      await shot(page, '11-export-laeuft');
      const link = page.getByTestId('export-download');
      await link.waitFor({ timeout: 120_000 });
      await shot(page, '12-export-fertig');
      const [download] = await Promise.all([page.waitForEvent('download'), link.tap()]);
      const file = await download.path();
      const bytes = await readFile(file);
      expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(download.suggestedFilename()).toMatch(/\.pdf$/);

      // Cover: gesperrt ohne Maße → Titel ändern → Maße eintragen → exportieren
      const bookUrl = page.url().replace(/\/export$/, '');
      await page.getByTestId('cover-locked').waitFor();
      await page.locator('.bottomnav').getByText('Cover').tap();
      await page.getByTestId('cover-view').waitFor();
      await page.getByTestId('cover-estimated').waitFor();
      await page.waitForTimeout(300);
      await shot(page, '14-cover-schaetzung');
      const title = page.getByTestId('cover-title');
      await title.fill('Ostern am Meer');
      await title.press('Enter');
      await page.locator('.tvb-cover-title', { hasText: 'Ostern am Meer' }).waitFor();
      await page.getByTestId('cover-dims-totalWmm').fill('461');
      await page.getByTestId('cover-dims-totalHmm').fill('241');
      await page.getByTestId('cover-dims-spineMm').fill('15,5');
      await page.getByTestId('cover-dims-bleedMm').fill('18');
      await page.getByTestId('cover-dims-apply').tap();
      await expect.poll(() => page.getByTestId('cover-estimated').count()).toBe(0);
      await page.getByTestId('cover-preview').scrollIntoViewIfNeeded();
      await shot(page, '15-cover-masse');
      await page.getByText('Ausschnitt verschieben').tap();
      await page.getByTestId('cover-preview').scrollIntoViewIfNeeded();
      await shot(page, '16-cover-ausschnitt');
      await page.getByText('Ausschnitt fertig').tap();
      await page.locator('.bottomnav').getByText('Export').tap();
      await page.getByTestId('cover-export-start').tap();
      await page.getByTestId('cover-export-job').waitFor();
      const coverLink = page.getByTestId('cover-export-download');
      await coverLink.waitFor({ timeout: 120_000 });
      await coverLink.scrollIntoViewIfNeeded();
      await shot(page, '17-cover-export-fertig');
      const [coverDownload] = await Promise.all([page.waitForEvent('download'), coverLink.tap()]);
      const coverBytes = await readFile(await coverDownload.path());
      expect(coverBytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(coverDownload.suggestedFilename()).toMatch(/cover\.pdf$/);
      if (shotDir) {
        // Bogen in voller Größe (Druckansicht) als PNG
        const bookId = decodeURIComponent(bookUrl.split('/books/')[1] ?? '');
        const sheet = await browser.newPage({ viewport: { width: 1800, height: 1000 } });
        await sheet.goto(`${base}/print/${encodeURIComponent(bookId)}?view=cover`);
        await sheet.waitForFunction('document.documentElement.dataset.printState === "ready"');
        await sheet.locator('.tvb-cover').screenshot({ path: path.join(shotDir, 'cover.png') });
        await sheet.close();
      }

      // Sicherungen
      await page.goto(`${bookUrl}/backups`);
      await page
        .getByRole('button', { name: /Neu generieren/ })
        .first()
        .waitFor();
      await shot(page, '13-sicherungen');

      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }, 240_000);

  it('spielt den Bildband durch: anlegen, Seite, Druckprüfung, Export, Cover', async (ctx) => {
    if (!browser) return ctx.skip();
    const context = await mobileContext(browser);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const bb = (name: string) => shot(page, `bildband-${name}`);
    try {
      await page.goto(`${base}/`);
      await page.getByTestId('start').getByRole('button', { name: 'Buch', exact: true }).first().tap();
      await page.getByTestId('new-book').waitFor();
      await page.getByRole('button', { name: /Bildband/ }).tap();
      await expect.poll(() => page.getByRole('button', { name: /Bildband/ }).getAttribute('aria-pressed')).toBe('true');
      await bb('01-neu');
      await page.getByTestId('create-book').tap();
      await page.getByTestId('overview').waitFor();
      await page.locator('.pagebtn').nth(3).waitFor();
      await page.waitForTimeout(300);
      await bb('02-uebersicht');
      const bookUrl = page.url();

      await page.locator('.pagebtn').nth(3).tap();
      await page.getByTestId('stage').waitFor();
      await bb('03-seite');
      await page.goBack();
      await page.getByTestId('overview').waitFor();

      await page.getByRole('button', { name: 'Exportieren' }).tap();
      const preflight = page.getByTestId('preflight');
      await preflight.waitFor();
      await expect.poll(() => preflight.textContent(), { timeout: 20_000 }).not.toMatch(/wird (noch )?gemessen/);
      await bb('04-druckpruefung');
      const codes = await preflight
        .getByTestId('preflight-item')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-code')));
      expect(codes).not.toContain('page-count');
      const showAll = preflight.getByRole('button', { name: /^Alle \d+ zeigen$/ });
      if (await showAll.count()) await showAll.tap();
      const confirms = preflight.getByTestId('preflight-confirm');
      for (let i = 0; i < (await confirms.count()); i++) await confirms.nth(i).check();
      await expect.poll(() => page.getByTestId('export-locked').count()).toBe(0);
      await page.getByTestId('export-start').tap();
      const link = page.getByTestId('export-download');
      await link.waitFor({ timeout: 180_000 });
      const [download] = await Promise.all([page.waitForEvent('download'), link.tap()]);
      const bytes = await readFile(await download.path());
      expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      await bb('05-export-fertig');

      // Cover mit synthetischen Maßen (2 × 300 + Rücken 12 + 2 × 18 Einschlag)
      await page.goto(`${bookUrl}/cover`);
      await page.getByTestId('cover-view').waitFor();
      await page.getByTestId('cover-estimated').waitFor();
      await page.getByTestId('cover-dims-totalWmm').fill('648');
      await page.getByTestId('cover-dims-totalHmm').fill('330');
      await page.getByTestId('cover-dims-spineMm').fill('12');
      await page.getByTestId('cover-dims-bleedMm').fill('18');
      await page.getByTestId('cover-dims-apply').tap();
      await expect.poll(() => page.getByTestId('cover-estimated').count()).toBe(0);
      await page.getByTestId('cover-preview').scrollIntoViewIfNeeded();
      await bb('06-cover');
      await page.locator('.bottomnav').getByText('Export').tap();
      await page.getByTestId('cover-export-start').tap();
      const coverLink = page.getByTestId('cover-export-download');
      await coverLink.waitFor({ timeout: 120_000 });
      const [coverDownload] = await Promise.all([page.waitForEvent('download'), coverLink.tap()]);
      const coverBytes = await readFile(await coverDownload.path());
      expect(coverBytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      if (shotDir) {
        const bookId = decodeURIComponent(bookUrl.split('/books/')[1] ?? '');
        const sheet = await browser.newPage({ viewport: { width: 2200, height: 1200 } });
        await sheet.goto(`${base}/print/${encodeURIComponent(bookId)}?view=cover`);
        await sheet.waitForFunction('document.documentElement.dataset.printState === "ready"');
        await sheet.locator('.tvb-cover').screenshot({ path: path.join(shotDir, 'bildband-cover.png') });
        await sheet.close();
      }
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }, 360_000);

  it('bleibt bei 160 Seiten bedienbar: Übersicht virtualisiert, Seiten lazy', async (ctx) => {
    if (!browser || !app) return ctx.skip();
    // Buch über die API anlegen und mit Kopien von Bildseiten auf 160 Seiten auffüllen.
    const trips = (await app.inject({ url: '/api/trips' })).json<{ id: string }[]>();
    const created = await app.inject({
      method: 'POST',
      url: '/api/books',
      payload: { tripId: trips[0]!.id, formatId: 'epubli-quadrat-205', title: 'Großes Buch' },
    });
    expect(created.statusCode).toBeLessThan(300);
    const book = created.json<{ id: string; pages: { id: string; kind: string; entryId?: string }[] }>();
    const got = await app.inject({ url: `/api/books/${book.id}` });
    const imagePages = book.pages.filter((p) => p.kind === 'entry');
    expect(imagePages.length).toBeGreaterThan(0);
    const pages = [...book.pages];
    for (let i = 0; pages.length < 160; i++) {
      const src = imagePages[i % imagePages.length]!;
      const at = pages.findIndex((p) => p.id === src.id);
      pages.splice(at + 1, 0, { ...structuredClone(src), id: `kopie${String(i).padStart(4, '0')}` });
    }
    const put = await app.inject({
      method: 'PUT',
      url: `/api/books/${book.id}`,
      headers: { 'if-match': String(got.headers.etag), 'content-type': 'application/json' },
      payload: { ...got.json<object>(), pages },
    });
    expect(put.statusCode).toBeLessThan(300);

    const context = await mobileContext(browser);
    const page = await context.newPage();
    try {
      const t0 = Date.now();
      await page.goto(`${base}/books/${book.id}`);
      await page.getByTestId('overview').waitFor();
      await page.locator('.pagebtn').first().waitFor();
      const openMs = Date.now() - t0;
      const total = await page.locator('.spreadcard').count();
      const rendered = await page.locator('.spreadcard .tvb-page').count();
      expect(total).toBeGreaterThanOrEqual(80);
      expect(rendered).toBeLessThan(30);
      // Ans Ende scrollen: Seiten dort werden nachgeladen.
      await page.getByTestId('overview').evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await page.locator('.spreadcard').last().locator('.tvb-page').first().waitFor();
      await noHorizontalScroll(page);
      // Letzte Seite öffnen und blättern.
      await page.locator('.pagebtn').last().tap();
      await page.getByTestId('stage').waitFor();
      await page.getByRole('button', { name: 'Vorige Seite' }).tap();
      await expect.poll(() => page.getByTestId('page-chip').textContent()).toMatch(/^15\d/);
      console.info(`160 Seiten: Übersicht in ${openMs} ms, ${rendered} von ${total} Doppelseiten gerendert`);
    } finally {
      await context.close();
    }
  }, 120_000);
  it('ändert die Bildzahl einer Seite: ein Bild weniger, Undo/Redo, Bild zurückholen', async (ctx) => {
    if (!browser) return ctx.skip();
    const context = await mobileContext(browser);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(`${base}/`);
      await page.getByTestId('start').getByRole('button', { name: 'Buch', exact: true }).first().tap();
      await page.getByTestId('create-book').tap();
      await page.getByTestId('overview').waitFor();
      await page.locator('.pagebtn').nth(3).tap();
      await page.getByTestId('stage').waitFor();

      // Erste Bildseite mit der Gruppe „Ein Bild weniger“ suchen.
      const fewer = page.getByTestId('fewer-alternatives').locator('.alt');
      for (let i = 0; i < 30 && (await fewer.count()) === 0; i++) {
        await page.getByRole('button', { name: 'Nächste Seite' }).tap();
        await page.waitForTimeout(150);
      }
      expect(await fewer.count()).toBeGreaterThan(0);
      const chip = await page.getByTestId('page-chip').textContent();
      const hint = (await page.getByTestId('fewer-hint').textContent()) ?? '';
      const after = Number(/(\d+) Bilder?\./.exec(hint)?.[1]);
      await shot(page, '20-ein-bild-weniger');
      await fewer.first().tap();
      await expect.poll(() => page.getByTestId('page-chip').textContent()).toBe(chip);

      const slots = page.locator('.slothit');
      const onPage = () => slots.evaluateAll((els) => els.map((e) => e.getAttribute('data-media')));
      await page.getByRole('tab', { name: 'Bilder' }).tap();
      await page.getByTestId('photos').waitFor();
      await expect.poll(() => slots.count()).toBe(after);
      const left = await onPage();
      await page.getByRole('button', { name: 'Rückgängig' }).first().tap();
      await expect.poll(() => slots.count()).toBe(after + 1);
      const moved = (await onPage()).find((m) => !left.includes(m));
      expect(moved).toBeTruthy();
      await page.getByRole('button', { name: 'Wiederholen' }).first().tap();
      await expect.poll(() => slots.count()).toBe(after);

      // Das verschobene Bild liegt jetzt auf einer anderen Seite: zurückholen.
      const photo = page.getByTestId('photos').locator(`.photo[data-media="${moved}"]`);
      await expect.poll(() => photo.locator('.pageref').count()).toBe(1);
      await photo.tap();
      const pull = page.getByTestId('pull-image');
      await expect.poll(() => pull.isEnabled()).toBe(true);
      await shot(page, '21-bild-herholen');
      await pull.tap();
      await expect.poll(() => slots.count()).toBe(after + 1);
      await expect.poll(() => photo.getAttribute('class')).toMatch(/\bhere\b/);
      await expect
        .poll(() => page.getByTestId('save-state').first().getAttribute('data-state'), { timeout: 10_000 })
        .toBe('saved');
      await shot(page, '22-bild-geholt');

      // Von Hand angepasst: Stift am Seiten-Chip.
      await page.getByTestId('page-chip').getByTestId('manual-badge').waitFor();

      // „…“-Menü: Bild dieser Seite wählen, Primäraktion „Ausschnitt“, Nebenaktionen im Menü.
      const here = page.getByTestId('photos').locator('.photo.here').first();
      const hereMedia = await here.getAttribute('data-media');
      await here.locator('.photobtn').tap();
      await expect.poll(() => page.locator('.actions.toolbar .btn.primary').textContent()).toMatch(/Ausschnitt/);
      const more = page.getByTestId('more-menu');
      const menu = page.getByRole('menu');
      await more.tap();
      await menu.waitFor();
      expect(await menu.getByRole('menuitem').allTextContents()).toEqual([
        expect.stringMatching(/Hauptbild/),
        expect.stringMatching(/Entfernen/),
      ]);
      await shot(page, '23-menue');
      await page.keyboard.press('Escape');
      await expect.poll(() => menu.count()).toBe(0);
      await expect
        .poll(() => page.evaluate<string | null>('document.activeElement?.dataset.testid ?? null'))
        .toBe('more-menu');
      // Tastatur: Pfeil öffnet, Klick außerhalb schließt.
      await page.keyboard.press('ArrowDown');
      await menu.waitFor();
      await page.locator('.sheet-ui .hint').first().tap();
      await expect.poll(() => menu.count()).toBe(0);

      // Entfernen setzt den Eintrag neu: Rückfrage, Abbrechen ändert nichts.
      const slotsBefore = await onPage();
      await more.tap();
      await menu.getByRole('menuitem', { name: /Entfernen/ }).tap();
      const confirm = page.getByTestId('relayout-confirm');
      await confirm.waitFor();
      expect(await confirm.textContent()).toMatch(/von dir angepasste Seiten? dieses Eintrags/);
      await shot(page, '24-rueckfrage');
      await confirm.getByRole('button', { name: 'Abbrechen' }).tap();
      await expect.poll(() => confirm.count()).toBe(0);
      expect(await onPage()).toEqual(slotsBefore);
      const herePhoto = page.getByTestId('photos').locator(`.photo[data-media="${hereMedia}"]`);
      expect(await herePhoto.getAttribute('class')).not.toMatch(/\bremoved\b/);
      expect(await page.getByRole('button', { name: 'Wiederholen' }).first().isDisabled()).toBe(true);

      // „S. n“ im Bildstreifen springt zur Seite des Bildes.
      const jumpBtn = page.getByTestId('photos').locator('.pagejump').first();
      const jumpLabel = (await jumpBtn.getAttribute('aria-label')) ?? '';
      const targetNo = /Seite (\d+)/.exec(jumpLabel)?.[1];
      expect(targetNo).toBeTruthy();
      const box = await jumpBtn.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(32);
      expect(box!.height).toBeGreaterThanOrEqual(32);
      await jumpBtn.tap();
      await expect.poll(() => page.getByTestId('page-chip').textContent()).toMatch(new RegExp(`^${targetNo} ·`));
      await expect.poll(() => page.locator('.slothit.target').count()).toBe(1);
      await shot(page, '25-seitensprung');

      // Übersicht: Stift an den angepassten Seiten.
      await page.goBack();
      await page.getByTestId('overview').waitFor();
      await expect.poll(() => page.locator('.pagebtn [data-testid="manual-badge"]').count()).toBeGreaterThan(0);
      await shot(page, '26-uebersicht-angepasst');
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }, 120_000);

  it('schaltet Titel- und Schlussseite in den Buchoptionen aus und wieder ein', async (ctx) => {
    if (!browser || !app) return ctx.skip();
    const context = await mobileContext(browser);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    type Saved = { pages: { kind: string; layoutId: string; slots: Record<string, unknown> }[] };
    const saved = async (id: string) => (await app!.inject({ url: `/api/books/${id}` })).json<Saved>();
    try {
      await page.goto(`${base}/`);
      await page.getByTestId('start').getByRole('button', { name: 'Buch', exact: true }).first().tap();
      await page.getByTestId('create-book').tap();
      await page.getByTestId('overview').waitFor();
      const id = /books\/([^/?#]+)/.exec(page.url())![1]!;
      expect((await saved(id)).pages[0]!.kind).toBe('title');

      await page.getByRole('button', { name: 'Buchoptionen', exact: true }).tap();
      await page.getByTestId('options').waitFor();
      const title = page.getByRole('switch', { name: 'Titelseite', exact: true });
      const closing = page.getByRole('switch', { name: 'Schlussseite', exact: true });
      expect(await title.getAttribute('aria-checked')).toBe('true');
      await title.tap();
      await closing.tap();
      await expect.poll(() => title.getAttribute('aria-checked')).toBe('false');
      await expect.poll(() => closing.getAttribute('aria-checked')).toBe('false');
      await closing.scrollIntoViewIfNeeded();
      await shot(page, '40-optionen-titel-schluss');

      // Gespeichert: kein Titel vorn, leere Schlussseite hinten.
      await expect.poll(async () => (await saved(id)).pages[0]!.kind, { timeout: 10_000 }).not.toBe('title');
      const off = await saved(id);
      expect(off.pages.at(-1)!.kind).toBe('closing');
      expect(off.pages.at(-1)!.layoutId).toBe('auto-closing-plain');
      expect(Object.keys(off.pages.at(-1)!.slots)).toEqual([]);

      await page.goBack();
      await page.getByTestId('overview').waitFor();
      await shot(page, '41-uebersicht-ohne-titel');
      await page.locator('.pagebtn').last().scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await shot(page, '42-uebersicht-abspann-leer');

      // Rückgängig holt die Schlussseite zurück, noch einmal den Titel.
      await page.getByRole('button', { name: 'Rückgängig' }).first().tap();
      await page.getByRole('button', { name: 'Rückgängig' }).first().tap();
      await expect.poll(async () => (await saved(id)).pages[0]!.kind, { timeout: 10_000 }).toBe('title');
      const back = await saved(id);
      expect(back.pages.at(-1)!.layoutId).not.toBe('auto-closing-plain');
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }, 120_000);

  it('löscht einen Entwurf von der Startseite (Rückfrage, Abbrechen, Löschen)', async (ctx) => {
    if (!browser || !app) return ctx.skip();
    const trips = (await app.inject({ url: '/api/trips' })).json<{ id: string }[]>();
    const created = await app.inject({
      method: 'POST',
      url: '/api/books',
      payload: { tripId: trips[0]!.id, formatId: 'epubli-quadrat-205', title: 'Wegwerf-Entwurf' },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json<{ id: string }>().id;

    const context = await mobileContext(browser);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(`${base}/`);
      const row = page.getByTestId('start').locator('li.bookrow', { hasText: 'Wegwerf-Entwurf' });
      await row.waitFor();
      const del = row.getByTestId('book-delete');
      const box = await del.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(32);

      // Abbrechen ändert nichts.
      await del.tap();
      const confirm = page.getByTestId('book-delete-confirm');
      await confirm.waitFor();
      await shot(page, '30-buch-loeschen');
      await confirm.getByRole('button', { name: 'Abbrechen' }).tap();
      await expect.poll(() => confirm.count()).toBe(0);
      expect((await app.inject({ url: `/api/books/${id}` })).statusCode).toBe(200);

      // Löschen entfernt das Buch aus der Liste und vom Server (Papierkorb).
      await del.tap();
      await page.getByTestId('book-delete-ok').tap();
      await expect.poll(() => row.count()).toBe(0);
      expect((await app.inject({ url: `/api/books/${id}` })).statusCode).toBe(404);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }, 120_000);
  it('holt gelöschte Bücher unter „Zuletzt gelöscht“ zurück und löscht endgültig', async (ctx) => {
    if (!browser || !app) return ctx.skip();
    const trips = (await app.inject({ url: '/api/trips' })).json<{ id: string }[]>();
    const create = async (title: string) => {
      const res = await app!.inject({
        method: 'POST',
        url: '/api/books',
        payload: { tripId: trips[0]!.id, formatId: 'epubli-quadrat-205', title },
      });
      expect(res.statusCode).toBe(201);
      return res.json<{ id: string }>().id;
    };
    const keepId = await create('Papierkorb-Probe');
    const goneId = await create('Endgültig-weg');

    const context = await mobileContext(browser);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(`${base}/`);
      const start = page.getByTestId('start');
      const bookRow = (title: string) => start.locator('li.bookrow:not(.trashrow)', { hasText: title });
      const trashRow = (title: string) => start.locator('li.trashrow', { hasText: title });

      // Beide Bücher löschen; der Hinweis nennt „Zuletzt gelöscht“.
      for (const title of ['Papierkorb-Probe', 'Endgültig-weg']) {
        await bookRow(title).getByTestId('book-delete').tap();
        const confirm = page.getByTestId('book-delete-confirm');
        await expect.poll(() => confirm.textContent()).toContain('Zuletzt gelöscht');
        await page.getByTestId('book-delete-ok').tap();
        await expect.poll(() => bookRow(title).count()).toBe(0);
      }

      const toggle = start.getByRole('button', { name: /^Zuletzt gelöscht \(\d+\)$/ });
      await toggle.waitFor();
      expect(await toggle.getAttribute('aria-expanded')).toBe('false');
      expect(await trashRow('Papierkorb-Probe').count()).toBe(0);
      await toggle.tap();
      await trashRow('Papierkorb-Probe').waitFor();
      await trashRow('Endgültig-weg').waitFor();
      await trashRow('Papierkorb-Probe').scrollIntoViewIfNeeded();
      await shot(page, '31-zuletzt-geloescht');

      // Wiederherstellen: zurück in der Bücherliste, auf dem Server lesbar.
      await trashRow('Papierkorb-Probe').getByRole('button', { name: 'Wiederherstellen', exact: true }).tap();
      await expect.poll(() => trashRow('Papierkorb-Probe').count()).toBe(0);
      await bookRow('Papierkorb-Probe').waitFor();
      expect((await app.inject({ url: `/api/books/${keepId}` })).statusCode).toBe(200);

      // Endgültig löschen: Rückfrage, Abbrechen ändert nichts, dann weg.
      const purge = trashRow('Endgültig-weg').getByRole('button', { name: 'Endgültig löschen', exact: true });
      await purge.tap();
      const confirm = page.getByTestId('trash-purge-confirm');
      await confirm.waitFor();
      await shot(page, '32-endgueltig-loeschen');
      await confirm.getByRole('button', { name: 'Abbrechen', exact: true }).tap();
      await expect.poll(() => confirm.count()).toBe(0);
      expect(await trashRow('Endgültig-weg').count()).toBe(1);
      await purge.tap();
      await page.getByTestId('trash-purge-ok').tap();
      await expect.poll(() => trashRow('Endgültig-weg').count()).toBe(0);
      const trash = (await app.inject({ url: '/api/trash' })).json<{ id: string }[]>();
      expect(trash.some((t) => t.id === goneId)).toBe(false);
      expect(trash.some((t) => t.id === keepId)).toBe(false);
      expect((await app.inject({ url: `/api/books/${goneId}` })).statusCode).toBe(404);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }, 120_000);
});
