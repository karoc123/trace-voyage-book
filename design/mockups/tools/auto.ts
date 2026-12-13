// Dichte Mockups aus dem echten Auto-Layout (PLAN.md 5, regelbasierte Vorstufe): Eine erfundene Reise
// mit synthetischen Bildern läuft durch `buildAutoBook` und wird mit den echten Druck-Komponenten
// (`BookPage`) als statisches HTML geschrieben – so zeigen die Mockups genau das, was der Export setzt.
//
//   pnpm mockups:auto      → assets/img/auto/*.jpg, pages/a*.html, auto.json, auto.js
//
// Bilder: Ausschnitte der prozedural erzeugten Szenen im Format von Handyfotos (3:4 hoch, 4:3 quer),
// dazu einzelne 16:9-Bilder. Keine echten Fotos, Texte, Namen oder Orte. Die Übersichtskarte und die
// Ortsmarken erzeugt der Server aus Natural Earth (Netz nötig); hier entfallen sie, die Karte zeigt
// weiter `04-karte`.

import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import {
  buildAutoBook,
  getFormat,
  mediaIndex,
  type Book,
  type MediaItem,
  type TextBlock,
  type TripDetail,
  type TripEntry,
} from '@tvb/core';
import { BOOK_CSS, BookPage, type RenderContext } from '@tvb/render';
import { mockupsDir } from './paths.ts';

const IMG = join(mockupsDir, 'assets/img');
const OUT_IMG = join(IMG, 'auto');

// Quelle → Ausschnitte (x/y relativ, 0 = links/oben, 1 = rechts/unten)
const CROPS: { src: string; kind: 'hoch' | 'quer' | 'breit'; at: number }[] = [
  { src: 'wald-licht', kind: 'hoch', at: 0.2 },
  { src: 'wald-licht', kind: 'hoch', at: 0.9 },
  { src: 'wasserfall', kind: 'hoch', at: 0.3 },
  { src: 'gasse', kind: 'hoch', at: 0.5 },
  { src: 'gipfelkreuz', kind: 'hoch', at: 0.2 },
  { src: 'gipfelkreuz', kind: 'hoch', at: 1 },
  { src: 'leuchtturm', kind: 'hoch', at: 0.35 },
  { src: 'bergmorgen', kind: 'quer', at: 0.2 },
  { src: 'bergmorgen', kind: 'hoch', at: 0.7 },
  { src: 'bucht-camper', kind: 'quer', at: 0.5 },
  { src: 'bucht-camper', kind: 'hoch', at: 0.15 },
  { src: 'altstadt', kind: 'quer', at: 0.6 },
  { src: 'altstadt', kind: 'hoch', at: 0.1 },
  { src: 'kueste-mittag', kind: 'quer', at: 0.3 },
  { src: 'kueste-mittag', kind: 'hoch', at: 0.85 },
  { src: 'passstrasse', kind: 'quer', at: 0.5 },
  { src: 'passstrasse', kind: 'hoch', at: 0.4 },
  { src: 'tal-fluss', kind: 'quer', at: 0.4 },
  { src: 'tal-fluss', kind: 'hoch', at: 0.9 },
  { src: 'bergsee-abend', kind: 'quer', at: 0.7 },
  { src: 'meer-sonnenuntergang', kind: 'hoch', at: 0.55 },
  { src: 'meer-sonnenuntergang', kind: 'breit', at: 0 },
  { src: 'kueste-mittag', kind: 'breit', at: 0 },
];

type Shot = { file: string; width: number; height: number };

async function makeImages(): Promise<Shot[]> {
  await rm(OUT_IMG, { recursive: true, force: true });
  await mkdir(OUT_IMG, { recursive: true });
  const shots: Shot[] = [];
  for (const [i, c] of CROPS.entries()) {
    const src = sharp(join(IMG, `${c.src}.jpg`));
    const meta = await src.metadata();
    const W = meta.width!;
    const H = meta.height!;
    let w = W;
    let h = H;
    if (c.kind === 'hoch') {
      // 3:4 aus Hoch- oder Querformat
      if (W / H > 3 / 4) w = Math.round((H * 3) / 4);
      else h = Math.round((W * 4) / 3);
    } else if (c.kind === 'quer') {
      if (W / H > 4 / 3) w = Math.round((H * 4) / 3);
      else h = Math.round((W * 3) / 4);
    }
    const left = Math.round((W - w) * c.at);
    const top = Math.round((H - h) * c.at);
    const file = `auto/${String(i + 1).padStart(2, '0')}-${c.src}-${c.kind}.jpg`;
    // Auf Handy-Auflösung bringen (1080 × 1440 bzw. 1440 × 1080), damit dpi wie im echten Buch ausfallen.
    const size = c.kind === 'hoch' ? { w: 1080, h: 1440 } : c.kind === 'quer' ? { w: 1440, h: 1080 } : { w, h };
    await src
      .extract({ left, top, width: w, height: h })
      .resize(size.w, size.h)
      .jpeg({ quality: 82, mozjpeg: true })
      .toFile(join(IMG, file));
    shots.push({ file, width: size.w, height: size.h });
  }
  return shots;
}

// Erfundene Texte: neutral, ohne Bezug zu echten Reisen.
const SENTENCES = [
  'Am Morgen liegt noch Nebel über dem Tal, und der Bus fährt erst gegen neun.',
  'Wir packen in Ruhe, trinken Kaffee auf der Bank vor dem Haus und schauen den Wolken zu.',
  'Der Weg steigt gleichmäßig an, zuerst durch Wald, dann über offene Wiesen mit weitem Blick.',
  'Oben weht ein kühler Wind, also bleiben wir nur kurz und machen ein paar Fotos.',
  'Am Nachmittag erreichen wir die Küste, das Wasser ist klar und überraschend warm.',
  'Abends kochen wir Nudeln mit Tomaten und lassen den Tag mit einem Spaziergang ausklingen.',
  'Die Altstadt ist klein, aber voller Treppen, Gassen und Katzen, die uns neugierig ansehen.',
  'Ein Gewitter zieht vorbei, danach riecht alles nach Regen und warmem Stein.',
];

function text(sentences: number, seed: number): TextBlock[] {
  const out: TextBlock[] = [];
  let para: string[] = [];
  for (let i = 0; i < sentences; i++) {
    para.push(SENTENCES[(seed + i * 3) % SENTENCES.length]!);
    if (para.length === 4 || i === sentences - 1) {
      out.push({ type: 'paragraph', inlines: [{ text: para.join(' ') }] });
      para = [];
    }
  }
  return out;
}

// Erfundene Etappen (Länder echt, Orte und Koordinaten nur ungefähr und frei gewählt).
const DAYS: { title: string; country: string; images: number; sentences: number; km: number; t: number }[] = [
  { title: 'Aufbruch in den Süden', country: 'Germany', images: 6, sentences: 5, km: 310, t: 14 },
  { title: 'Über den Felsenpass', country: 'Austria', images: 9, sentences: 8, km: 182, t: 11 },
  { title: 'Am Grünsee', country: 'Austria', images: 12, sentences: 4, km: 46, t: 16 },
  { title: 'Wasserfall und Schlucht', country: 'Slovenia', images: 10, sentences: 7, km: 95, t: 18 },
  { title: 'Ankunft am Meer', country: 'Croatia', images: 5, sentences: 3, km: 160, t: 23 },
  { title: 'Leuchtturm und Bucht', country: 'Croatia', images: 14, sentences: 9, km: 28, t: 24 },
  { title: 'Altstadt im Regen', country: 'Croatia', images: 6, sentences: 6, km: 12, t: 19 },
  { title: 'Lange Heimfahrt', country: 'Germany', images: 9, sentences: 4, km: 640, t: 15 },
];

function syntheticTrip(shots: Shot[]): TripDetail {
  const media = (s: Shot): MediaItem => ({
    name: s.file.replace('auto/', ''),
    description: '',
    width: s.width,
    height: s.height,
    focal: { x: 0.5, y: 0.45 },
  });
  let next = 0;
  const route: [number, number][] = [];
  const entries: TripEntry[] = DAYS.map((d, i) => {
    const date = `2025-06-${String(2 + i).padStart(2, '0')}`;
    const lon = 11.4 + Math.sin(i * 0.9) * 1.6 + i * 0.35;
    const lat = 48.1 - i * 0.55 + (i > 5 ? (i - 5) * 0.9 : 0);
    route.push([lon, lat], [lon + 0.2, lat - 0.15]);
    const items = Array.from({ length: d.images }, () => media(shots[(next++ * 7) % shots.length]!));
    return {
      id: `${date}-tag-${i + 1}`,
      title: `${i + 1}. Tag: ${d.title}`,
      date,
      country: d.country,
      temperatureC: d.t,
      location: { lat, lon },
      textMd: '',
      blocks: text(d.sentences, i),
      media: items,
    };
  });
  const byDay = Object.fromEntries(DAYS.map((d, i) => [`2025-06-${String(2 + i).padStart(2, '0')}`, d.km]));
  return {
    id: 'alpen-adria-runde',
    title: 'Alpen-Adria-Runde',
    descriptionMd: '',
    descriptionBlocks: [],
    travelers: ['Mara Beispiel', 'Jonas Testmann'],
    titleImage: media(shots[CROPS.findIndex((c) => c.src === 'bucht-camper' && c.kind === 'quer')]!),
    startDate: '2025-06-02',
    endDate: '2025-06-09',
    countries: ['Germany', 'Austria', 'Slovenia', 'Croatia'],
    draft: false,
    stats: { distanceKm: DAYS.reduce((s, d) => s + d.km, 0), distanceByDayKm: byDay },
    route: {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route } }],
    },
    entries,
    dataHash: 'mockup',
    warnings: [],
  };
}

const FONT_CSS = [400, 600, 700, 800]
  .map(
    (w) => `@font-face { font-family: 'Figtree'; font-weight: ${w}; font-style: normal;
  src: url('../assets/fonts/figtree-latin-${w}-normal.woff2') format('woff2'); }`,
  )
  .concat(
    `@font-face { font-family: 'Figtree'; font-weight: 400; font-style: italic;
  src: url('../assets/fonts/figtree-latin-400-italic.woff2') format('woff2'); }`,
  )
  .join('\n');

function spreadHtml(book: Book, ctx: RenderContext, pair: (number | null)[], title: string): string {
  const format = getFormat(book.formatId);
  const { trimMm: t, bleedMm: b } = format;
  const cells = pair
    .map((index) => {
      if (index === null) return `<div class="cell empty"></div>`;
      const page = createElement(BookPage, {
        book,
        page: book.pages[index]!,
        pageIndex: index,
        format,
        mode: 'print',
        ctx,
      });
      return `<div class="cell"><div class="shift">${renderToStaticMarkup(page)}</div></div>`;
    })
    .join('');
  const w = t.w * pair.length;
  return `<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <title>${title}</title>
    <!-- Erzeugt von tools/auto.ts (pnpm mockups:auto) – nicht von Hand ändern. -->
    <style>
${FONT_CSS}
html, body { margin: 0; background: #d9d9d9; }
.view { display: flex; width: ${w}mm; height: ${t.h}mm; }
.cell { position: relative; width: ${t.w}mm; height: ${t.h}mm; overflow: hidden; background: #ffffff; }
.cell.empty { background: #d9d9d9; }
.shift { position: absolute; left: -${b}mm; top: -${b}mm; }
${BOOK_CSS}
    </style>
  </head>
  <body>
    <div class="view">${cells}</div>
  </body>
</html>
`;
}

const shots = await makeImages();
const trip = syntheticTrip(shots);
const { book, report } = buildAutoBook({ id: 'mockupbuch', trip, now: new Date('2025-07-01T00:00:00.000Z') });
const media = mediaIndex(trip);
const ctx: RenderContext = {
  trip,
  media,
  imageUrl: (key: string) => `../assets/img/auto/${key.split('/').pop()}`,
  emojiUrl: () => '',
};

// Doppelseiten wie im Buch: Seite 1 allein rechts, dann Paare.
const spreads: (number | null)[][] = [[null, 0]];
for (let i = 1; i < book.pages.length; i += 2) spreads.push([i, i + 1 < book.pages.length ? i + 1 : null]);

for (const f of await readdir(join(mockupsDir, 'pages'))) {
  if (/^a\d\d\.html$/.test(f)) await rm(join(mockupsDir, 'pages', f));
}
const list: { id: string; file: string; pages: string; layouts: string }[] = [];
for (const [s, pair] of spreads.entries()) {
  const id = `a${String(s + 1).padStart(2, '0')}`;
  const pages = pair.filter((i): i is number => i !== null).map((i) => i + 1);
  const label = pages.join('–');
  await writeFile(join(mockupsDir, 'pages', `${id}.html`), spreadHtml(book, ctx, pair, `Auto-Layout · Seite ${label}`));
  const layouts = pair
    .filter((i): i is number => i !== null)
    .map((i) => book.pages[i]!.layoutId.replace('auto-', ''))
    .join(' + ');
  list.push({ id, file: `pages/${id}.html`, pages: label, layouts });
}
await writeFile(join(mockupsDir, 'auto.json'), `${JSON.stringify({ report, spreads: list }, null, 2)}\n`);
// Für index.html (auch per file://, dort geht kein fetch)
await writeFile(
  join(mockupsDir, 'auto.js'),
  `// Erzeugt von tools/auto.ts – nicht von Hand ändern.\nwindow.AUTO_SPREADS = ${JSON.stringify(list, null, 2)};\n`,
);
console.log(
  `${book.pages.length} Seiten, ${report.placedImages}/${report.images} Bilder, ${report.fillerPages} Füllseiten → ${list.length} Doppelseiten`,
);
