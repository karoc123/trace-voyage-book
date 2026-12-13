/// <reference lib="dom" />
// Rendert alle Mockups als PNG (und auf Wunsch als ein PDF) – zum Ansehen am Handy.
//
//   pnpm mockups:render                       → design/mockups/out/*.png
//   pnpm mockups:render -- --out /pfad        → anderer Zielordner
//   pnpm mockups:render -- --guides           → mit Beschnitt, Sicherheitszone und dpi-Plaketten
//   pnpm mockups:render -- --accent petrol    → andere Akzentfarbe
//   pnpm mockups:render -- --pdf              → zusätzlich mockups.pdf (eine Seite je Mockup)
//
// Buchseiten werden so skaliert, dass eine Seite ≈ 1200 px Kantenlänge hat, der Editor mit
// 390×844 @2x. Zusätzlich entsteht uebersicht.png (die Übersicht aus index.html).

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium, type Browser } from 'playwright';
import { mockupsDir } from './paths.ts';
import { MOCKUPS } from './list.ts';

// `pnpm mockups:render -- --guides` reicht das `--` mit durch.
const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: {
    out: { type: 'string', default: join(mockupsDir, 'out') },
    guides: { type: 'boolean', default: false },
    accent: { type: 'string' },
    pdf: { type: 'boolean', default: false },
    only: { type: 'string' },
  },
});

const PAGE_PX = 1200;
const MM_PX = 96 / 25.4;
const BOOK_SCALE = PAGE_PX / (205 * MM_PX);

function url(file: string): string {
  const u = pathToFileURL(join(mockupsDir, file));
  if (values.guides) u.searchParams.set('guides', '1');
  if (values.accent) u.searchParams.set('accent', values.accent);
  return u.href;
}

async function shoot(browser: Browser, file: string, out: string, kind: 'book' | 'editor' | 'index') {
  const ctx = await browser.newContext(
    kind === 'editor'
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }
      : kind === 'index'
        ? { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 }
        : { viewport: { width: 2000, height: 1000 }, deviceScaleFactor: BOOK_SCALE },
  );
  const page = await ctx.newPage();
  await page.goto(url(file), { waitUntil: 'load' });
  // Miniaturen sind iframes (file:// gilt als fremde Herkunft) – deshalb über Playwright auf jeden
  // Frame warten statt über contentDocument.
  await page.evaluate(() => document.fonts.ready);
  if (kind === 'index') {
    // Chromium malt iframes außerhalb des Viewports nicht – deshalb die ganze Seite sichtbar machen.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: 1280, height });
  }
  for (const frame of page.frames()) {
    await frame.waitForLoadState('load');
    await frame.evaluate(() => document.fonts.ready);
  }
  await page.waitForTimeout(kind === 'index' ? 2500 : 250);
  if (kind === 'book') await page.locator('.view').first().screenshot({ path: out });
  else await page.screenshot({ path: out, fullPage: kind === 'index' });
  await ctx.close();
}

const browser = await chromium.launch();
await mkdir(values.out, { recursive: true });
const done: string[] = [];
for (const m of MOCKUPS) {
  if (values.only && !m.id.includes(values.only)) continue;
  const out = join(values.out, `${m.id}.png`);
  await shoot(browser, m.file, out, m.kind === 'editor' ? 'editor' : 'book');
  done.push(out);
  console.log(out);
}
if (!values.only) {
  await shoot(browser, 'index.html', join(values.out, 'uebersicht.png'), 'index');
  console.log(join(values.out, 'uebersicht.png'));
}

if (values.pdf) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const body = done.map((p) => `<section><img src="${pathToFileURL(p).href}"></section>`).join('');
  const sheet = join(values.out, '_pdf.html');
  await writeFile(
    sheet,
    `<!doctype html><meta charset="utf-8"><style>@page{size:A4 landscape;margin:8mm}body{margin:0}section{break-after:page;height:190mm;display:flex;align-items:center;justify-content:center}img{max-width:100%;max-height:100%}</style>${body}`,
  );
  await page.goto(pathToFileURL(sheet).href, { waitUntil: 'load' });
  await page.pdf({ path: join(values.out, 'mockups.pdf'), format: 'A4', landscape: true });
  console.log(join(values.out, 'mockups.pdf'));
  await ctx.close();
  await rm(sheet);
}
await browser.close();
