// Bildzahl einer Bildseite ändern (weniger / mehr Bilder) mit synthetischen Daten.

import { describe, expect, it } from 'vitest';
import {
  buildAutoBook,
  entryImages,
  isFillerPage,
  manualEntryPages,
  pageImageSlots,
  relayoutEntry,
  settledPageCount,
} from './autoBook.ts';
import { BookSchema, type Book, type Page } from './book.ts';
import { getFormat, pageCountIssues, pageSide, pageSizeMm } from './formats.ts';
import { fewerImagesOption, pullImageCheck, pullImageToPage, removeImageFromPage } from './imageMoves.ts';
import { contentBoxMm } from './layouts.ts';
import { insertPage } from './pageOps.ts';
import type { TripDetail, TripEntry } from './trip.ts';

const quadrat = getFormat('epubli-quadrat-205');
const W = pageSizeMm(quadrat).w;
const PORTRAIT = { width: 1500, height: 2000 };
const LANDSCAPE = { width: 2000, height: 1500 };

function entry(i: number, n: number): TripEntry {
  const d = `2030-08-${String(i * 2 + 1).padStart(2, '0')}`;
  return {
    id: `${d}-e${i}`,
    title: `Etappe ${i + 1}`,
    date: d,
    country: 'Croatia',
    textMd: '',
    blocks: [{ type: 'paragraph', inlines: [{ text: 'Wort '.repeat(50).trim() }] }],
    media: Array.from({ length: n }, (_, k) => ({
      name: `b${k}.jpg`,
      description: '',
      focal: { x: 0.5, y: 0.5 },
      ...((k + i) % 3 === 1 ? LANDSCAPE : PORTRAIT),
    })),
  };
}

const trip: TripDetail = {
  id: 'bildzahlreise',
  title: 'Bildzahlreise',
  descriptionMd: '',
  descriptionBlocks: [],
  travelers: ['Erika Muster'],
  countries: ['Croatia'],
  startDate: '2030-08-01',
  endDate: '2030-08-09',
  draft: false,
  stats: {},
  route: null,
  entries: [0, 1, 2, 3].map((i) => entry(i, 12 + 2 * i)),
  dataHash: 'x',
  warnings: [],
};

const book = buildAutoBook({ id: 'bildzahl1', trip }).book;

function valid(b: Book) {
  expect(BookSchema.parse(b)).toEqual(b);
  expect(pageCountIssues(quadrat, b.pages.length)).toEqual([]);
  expect(new Set(b.pages.map((p) => p.id)).size).toBe(b.pages.length);
  for (const p of b.pages) {
    for (const [id] of pageImageSlots(p)) if (p.frames) expect(p.frames[id]).toBeDefined();
  }
}

/** Bilder auf den Seiten eines Eintrags (mit Wiederholungen). */
function placed(b: Book, entryId: string): string[] {
  return b.pages.filter((p) => p.entryId === entryId).flatMap((p) => pageImageSlots(p).map(([, m]) => m));
}

/** Alle Bilder des Eintrags, die nicht auf Kapitel- oder Schlussseite stehen, genau einmal. */
function expectComplete(b: Book, entryId: string) {
  const e = trip.entries.find((x) => x.id === entryId)!;
  const reserved = new Set(
    b.pages.flatMap((p) => (p.kind === 'chapter' || p.kind === 'closing' ? pageImageSlots(p).map(([, m]) => m) : [])),
  );
  const expected = entryImages(b, e)
    .map((m) => m.key)
    .filter((k) => !reserved.has(k));
  const got = placed(b, entryId);
  expect(new Set(got).size).toBe(got.length);
  expect(got.filter((m) => !reserved.has(m)).sort()).toEqual(expected.sort());
}

const photoPages = (b: Book, n: number) =>
  b.pages.filter((p) => p.layoutId === 'auto-photos' && pageImageSlots(p).length >= n);

/** Bildseite, deren nächste Bildseite desselben Eintrags noch Platz hat. */
function pageWithRoomAfter(b: Book): Page {
  return b.pages.find((p, i) => {
    if (p.layoutId !== 'auto-photos' || pageImageSlots(p).length < 3) return false;
    const opt = fewerImagesOption(b, trip, p.id);
    return opt?.target.kind === 'page' && b.pages[i + 1]?.entryId === p.entryId;
  })!;
}

describe('Ein Bild weniger', { timeout: 30_000 }, () => {
  it('nimmt das kleinste Bild (nie das Hauptbild) und schiebt es auf die nächste Bildseite', () => {
    const page = pageWithRoomAfter(book);
    expect(page).toBeDefined();
    const opt = fewerImagesOption(book, trip, page.id)!;
    const slots = pageImageSlots(page);
    expect(opt.count).toBe(slots.length - 1);
    expect(opt.alternatives.length).toBeGreaterThan(0);
    // Kleinster Rahmen
    const area = (id: string) => page.frames![id]!.w * page.frames![id]!.h;
    expect(area(opt.slotId)).toBe(Math.min(...slots.map(([id]) => area(id))));
    const hero = entryImages(
      book,
      trip.entries.find((e) => e.id === page.entryId)!,
    ).find((m) => m.hero)!;
    expect(opt.media).not.toBe(hero.key);

    const next = removeImageFromPage(book, trip, page.id, opt, opt.alternatives[0]);
    valid(next);
    expect(next.pages.length).toBe(book.pages.length);
    const q = next.pages.find((p) => p.id === page.id)!;
    expect(q.manual).toBe(true);
    expect(pageImageSlots(q).map(([, m]) => m)).not.toContain(opt.media);
    expect(q.frames).toMatchObject(opt.alternatives[0]!.frames);
    const target = next.pages.find((p) => opt.target.kind === 'page' && p.id === opt.target.pageId)!;
    expect(target.manual).toBe(true);
    expect(pageImageSlots(target).map(([, m]) => m)).toContain(opt.media);
    // Nicht ausgeschlossen, kein Bild verloren
    expect(next.entries[page.entryId!]!.excludedMedia).toEqual([]);
    expectComplete(next, page.entryId!);
  });

  it('respektiert ein gewähltes Bild, aber nie das Hauptbild', () => {
    const page = photoPages(book, 3)[0]!;
    const slots = pageImageSlots(page);
    const wanted = slots[1]![1];
    expect(fewerImagesOption(book, trip, page.id, { prefer: wanted })!.media).toBe(wanted);
    const opener = book.pages.find((p) => p.layoutId === 'auto-day' && pageImageSlots(p).length >= 2)!;
    const first = pageImageSlots(opener)[0]![1];
    expect(fewerImagesOption(book, trip, opener.id, { prefer: first })!.media).not.toBe(first);
  });

  it('legt eine neue Bildseite an, wenn die nächste voll ist, und spiegelt die Folgeseiten', () => {
    // Letzte Bildseite eines Eintrags: keine nächste Bildseite → neue Seite direkt danach.
    const index = book.pages.findIndex(
      (p, i) =>
        p.layoutId === 'auto-photos' && pageImageSlots(p).length >= 3 && book.pages[i + 1]?.entryId !== p.entryId,
    );
    const page = book.pages[index]!;
    const opt = fewerImagesOption(book, trip, page.id)!;
    expect(opt.target).toEqual({ kind: 'new' });
    const next = removeImageFromPage(book, trip, page.id, opt);
    valid(next);
    const fresh = next.pages[index + 1]!;
    expect(fresh).toMatchObject({ kind: 'entry', layoutId: 'auto-photos', entryId: page.entryId, manual: true });
    expect(pageImageSlots(fresh)).toEqual([['img1', opt.media]]);
    expectComplete(next, page.entryId!);
    // Einzelbild randabfallend inklusive Bund und Beschnitt
    const f = fresh.frames!.img1!;
    expect(f.w).toBeCloseTo(W, 0);
  });

  it('spiegelt die Folgeseiten, wenn eine neue Bildseite eingefügt wird', () => {
    const index = book.pages.findIndex((p) => p.layoutId === 'auto-photos' && pageImageSlots(p).length >= 3);
    const page = book.pages[index]!;
    const opt = fewerImagesOption(book, trip, page.id)!;
    const next = removeImageFromPage(book, trip, page.id, { media: opt.media, target: { kind: 'new' } });
    valid(next);
    expect(pageImageSlots(next.pages[index + 1]!)).toEqual([['img1', opt.media]]);
    // Folgende frei berechnete Seiten haben die Seite gewechselt und sind gespiegelt.
    const later = book.pages.slice(index + 2).find((p) => p.frames && pageImageSlots(p).length > 1)!;
    const moved = next.pages.find((p) => p.id === later.id)!;
    expect(next.pages.indexOf(moved)).toBe(book.pages.indexOf(later) + 1);
    for (const [id, a] of Object.entries(later.frames!)) {
      expect(moved.frames![id]!.x + moved.frames![id]!.w).toBeCloseTo(W - a.x, 1);
    }
  });

  it('bietet nichts bei festen Seiten oder nur einem Bild', () => {
    expect(fewerImagesOption(book, trip, book.pages[0]!.id)).toBeNull();
  });
});

describe('Auf diese Seite holen', { timeout: 30_000 }, () => {
  it('holt ein Bild von der Nachbarseite und teilt beide Seiten neu auf', () => {
    const target = book.pages.find(
      (p, i) =>
        p.layoutId === 'auto-photos' &&
        pageImageSlots(p).length <= 3 &&
        book.pages[i + 1]?.layoutId === 'auto-photos' &&
        book.pages[i + 1]?.entryId === p.entryId &&
        pageImageSlots(book.pages[i + 1]!).length >= 2,
    )!;
    expect(target).toBeDefined();
    const source = book.pages[book.pages.indexOf(target) + 1]!;
    const media = pageImageSlots(source)[0]![1];
    const check = pullImageCheck(book, trip, target.id, media);
    expect(check).toEqual({ ok: true, from: [source.id] });
    const next = pullImageToPage(book, trip, target.id, media);
    valid(next);
    const t = next.pages.find((p) => p.id === target.id)!;
    const s = next.pages.find((p) => p.id === source.id)!;
    expect(pageImageSlots(t).map(([, m]) => m)).toContain(media);
    expect(pageImageSlots(t)).toHaveLength(pageImageSlots(target).length + 1);
    expect(pageImageSlots(s).map(([, m]) => m)).not.toContain(media);
    expect(t.manual && s.manual).toBe(true);
    // Vorhandene Slots behalten ihre ID und ihren Ausschnitt
    for (const [id, m] of pageImageSlots(target)) expect(t.slots[id]).toMatchObject({ media: m });
    expectComplete(next, target.entryId!);
  });

  it('entfernt eine leere Bildseite und nimmt ausgeschlossene Bilder wieder auf', () => {
    const e = trip.entries[1]!;
    // Ein Bild ausschließen und eine Einzelbildseite erzeugen: erst weniger, dann zurückholen.
    const key = `${e.id}/b3.jpg`;
    const excluded: Book = {
      ...book,
      entries: { ...book.entries, [e.id]: { ...book.entries[e.id]!, excludedMedia: ['b3.jpg'] } },
    };
    const rebuilt = relayoutEntry(excluded, trip, e.id);
    expect(placed(rebuilt, e.id)).not.toContain(key);
    const day = rebuilt.pages.find((p) => p.entryId === e.id && p.layoutId === 'auto-day')!;
    const back = pullImageToPage(rebuilt, trip, day.id, key);
    expect(back).not.toBe(rebuilt);
    expect(back.entries[e.id]!.excludedMedia).toEqual([]);
    const opener = back.pages.find((p) => p.id === day.id)!;
    expect(pageImageSlots(opener).map(([, m]) => m)).toContain(key);
    // Kopf und Text bleiben
    expect(opener.frames!.header).toEqual(day.frames!.header);
    expect(opener.slots.text).toEqual(day.slots.text);
    valid(back);
    expectComplete(back, e.id);

    // Leere Bildseite fällt weg
    const multi = book.pages.findLast((p) => p.entryId === e.id && pageImageSlots(p).length >= 3)!;
    const victim = fewerImagesOption(book, trip, multi.id)!.media;
    const lone = removeImageFromPage(book, trip, multi.id, { media: victim, target: { kind: 'new' } });
    const single = lone.pages[lone.pages.findIndex((p) => p.id === multi.id) + 1]!;
    expect(pageImageSlots(single)).toEqual([['img1', victim]]);
    const pulled = pullImageToPage(lone, trip, multi.id, victim);
    valid(pulled);
    expect(pulled.pages.some((p) => p.id === single.id)).toBe(false);
    expectComplete(pulled, e.id);
  });

  it('lehnt ab, wenn die Seite voll ist oder das Bild fremd ist', () => {
    const page = book.pages.find((p) => p.layoutId === 'auto-photos')!;
    const foreign = trip.entries.find((e) => e.id !== page.entryId)!;
    expect(pullImageCheck(book, trip, page.id, `${foreign.id}/b0.jpg`).ok).toBe(false);
    const own = pageImageSlots(page)[0]![1];
    expect(pullImageCheck(book, trip, page.id, own).ok).toBe(false);
    const full: Book = {
      ...book,
      entries: { ...book.entries, [page.entryId!]: { ...book.entries[page.entryId!]!, weight: 'generous' } },
    };
    const other = placed(book, page.entryId!).find((m) => !pageImageSlots(page).some(([, x]) => x === m))!;
    if (pageImageSlots(page).length >= 3) expect(pullImageCheck(full, trip, page.id, other).ok).toBe(false);
    expect(pullImageToPage(book, trip, book.pages[0]!.id, other)).toBe(book);
    // Das tragende Bild eines Tagesauftakts wird nicht weggeholt.
    const opener = book.pages.find((p) => p.layoutId === 'auto-day' && pageImageSlots(p).length >= 1)!;
    const elsewhere = book.pages.find(
      (p) => p.entryId === opener.entryId && p.layoutId === 'auto-photos' && pageImageSlots(p).length < 3,
    )!;
    expect(elsewhere).toBeDefined();
    const check = pullImageCheck(book, trip, elsewhere.id, pageImageSlots(opener)[0]![1]);
    expect(check.ok).toBe(false);
    expect(!check.ok && check.reason).toMatch(/Tagesauftakt/);
  });
});

describe('Neusetzen nach Bildverschiebungen', { timeout: 30_000 }, () => {
  it('rechnet die Verteilung neu, verliert kein Bild und behält die Wiederaufnahme', () => {
    const page = pageWithRoomAfter(book);
    const id = page.entryId!;
    const moved = removeImageFromPage(book, trip, page.id, fewerImagesOption(book, trip, page.id)!);
    const re = relayoutEntry(moved, trip, id);
    valid(re);
    expect(re.pages.filter((p) => p.entryId === id).every((p) => !p.manual)).toBe(true);
    expectComplete(re, id);
    // Gleiche Seiten wie im frischen Vorschlag
    expect(placed(re, id)).toEqual(placed(relayoutEntry(book, trip, id), id));
  });
});

describe('Seitenzahl vorab', { timeout: 30_000 }, () => {
  /** Letzte Bildseite eines Eintrags mit mindestens drei Bildern: „ein Bild weniger“ braucht eine neue Seite. */
  const lastPhotoPage = (b: Book) =>
    b.pages.find(
      (p, i) => p.layoutId === 'auto-photos' && pageImageSlots(p).length >= 3 && b.pages[i + 1]?.entryId !== p.entryId,
    )!;

  it('entspricht der fertigen Seitenfolge', () => {
    expect(settledPageCount(book.pages, quadrat)).toBe(book.pages.length);
    for (const p of book.pages.filter((x) => x.layoutId === 'auto-photos')) {
      const opt = fewerImagesOption(book, trip, p.id);
      if (!opt) continue;
      expect(opt.pages, `${p.id} → ${opt.target.kind}`).toBe(removeImageFromPage(book, trip, p.id, opt).pages.length);
    }
  });

  it('kündigt den Sprung auf das nächste Vielfache an, wenn keine Füllseite mehr frei ist', () => {
    // Füllseiten mit eingefügten Leerseiten aufbrauchen, bis das Buch genau voll ist.
    let full = book;
    for (let i = 0; i < 8 && full.pages.some(isFillerPage); i++) {
      const before = full.pages.find((p) => p.entryId)!;
      full = insertPage(full, trip, before.id, 'blank');
    }
    expect(full.pages.some(isFillerPage)).toBe(false);
    const page = lastPhotoPage(full);
    const opt = fewerImagesOption(full, trip, page.id)!;
    expect(opt.target).toEqual({ kind: 'new' });
    expect(opt.pages).toBe(full.pages.length + quadrat.pageMultiple);
    const next = removeImageFromPage(full, trip, page.id, opt);
    expect(next.pages.length).toBe(opt.pages);
    valid(next);
  });
});

describe('Manuelle Seiten eines Eintrags', { timeout: 30_000 }, () => {
  it('zählt nur die von Hand angepassten Seiten dieses Eintrags', () => {
    const page = pageWithRoomAfter(book);
    const id = page.entryId!;
    expect(manualEntryPages(book, id)).toBe(0);
    const opt = fewerImagesOption(book, trip, page.id)!;
    const moved = removeImageFromPage(book, trip, page.id, opt);
    // Quelle und Zielseite
    expect(manualEntryPages(moved, id)).toBe(2);
    const other = trip.entries.find((e) => e.id !== id)!.id;
    expect(manualEntryPages(moved, other)).toBe(0);
    // Neusetzen ersetzt sie
    expect(manualEntryPages(relayoutEntry(moved, trip, id), id)).toBe(0);
  });
});

describe('Viele Bildverschiebungen hintereinander', { timeout: 60_000 }, () => {
  /** „Ein Bild weniger“ auf der n-ten passenden Bildseite; jeder zweite Schritt mit neuer Seite. */
  function fewerStep(b: Book, n: number): { book: Book; what: string } | null {
    const pages = photoPages(b, 2).filter((p) => fewerImagesOption(b, trip, p.id));
    const page = pages[(n * 3) % pages.length];
    if (!page) return null;
    const opt = fewerImagesOption(b, trip, page.id)!;
    const target = n % 4 === 0 ? ({ kind: 'new' } as const) : opt.target;
    // Nicht immer die beste Aufteilung: gewählte Rahmen werden übernommen.
    const next = removeImageFromPage(b, trip, page.id, { media: opt.media, target }, opt.alternatives.at(-1));
    return next === b ? null : { book: next, what: `weniger ${page.id} → ${target.kind}` };
  }

  /** „Auf diese Seite holen“: bevorzugt von einer Einzelbildseite (die dann wegfällt). */
  function pullStep(b: Book, n: number): { book: Book; what: string } | null {
    const targets = b.pages.filter((p) => p.entryId && (p.layoutId === 'auto-photos' || p.layoutId === 'auto-day'));
    for (const single of [true, false]) {
      for (let k = 0; k < targets.length; k++) {
        const target = targets[(n * 5 + k) % targets.length]!;
        const sources = b.pages.filter(
          (p) => p !== target && p.entryId === target.entryId && p.layoutId === 'auto-photos',
        );
        for (const source of sources) {
          const slots = pageImageSlots(source);
          if (single !== (slots.length === 1)) continue;
          for (const [, media] of slots) {
            if (!pullImageCheck(b, trip, target.id, media).ok) continue;
            return { book: pullImageToPage(b, trip, target.id, media), what: `holen ${source.id} → ${target.id}` };
          }
        }
      }
    }
    return null;
  }

  it('setzt jede Seite für ihre endgültige Seite, randgenau und ohne verlorene Bilder', () => {
    const sideBefore = new Map(book.pages.map((p, i) => [p.id, pageSide(i)]));
    let b = book;
    const log: string[] = [];
    for (let n = 0; n < 12; n++) {
      const step = n % 2 === 0 ? fewerStep(b, n) : pullStep(b, n);
      if (!step) continue;
      valid(step.book);
      b = step.book;
      log.push(step.what);
    }
    expect(log.filter((l) => l.startsWith('weniger')).length, log.join('\n')).toBeGreaterThanOrEqual(5);
    expect(log.filter((l) => l.startsWith('holen')).length, log.join('\n')).toBeGreaterThanOrEqual(5);
    expect(log.some((l) => l.endsWith('→ new'))).toBe(true);

    // Seiten haben die Seite gewechselt – auch Tagesauftakte mit Text.
    const switched = b.pages.filter((p, i) => sideBefore.has(p.id) && sideBefore.get(p.id) !== pageSide(i));
    expect(switched.some((p) => p.layoutId === 'auto-day')).toBe(true);
    expect(switched.some((p) => p.layoutId === 'auto-photos')).toBe(true);

    const H = pageSizeMm(quadrat).h;
    b.pages.forEach((p, i) => {
      const side = pageSide(i);
      // Text und Kopf stehen im Satzspiegel der aktuellen Seite (Bundsteg innen).
      if (p.layoutId === 'auto-day' || p.layoutId === 'auto-text') {
        const box = contentBoxMm(quadrat, side);
        for (const id of ['header', 'text']) {
          if (p.frames?.[id]) expect(p.frames[id].x, `${p.id} ${id} (${side})`).toBeCloseTo(box.x, 1);
        }
      }
      // Bilder liegen auf dem Bogen und enden entweder am Bogenrand oder mit sichtbarem Abstand
      // davor – nie mit einem Haarstrich (≤ 0,5 mm) zwischen Bild und Beschnittkante.
      for (const [id] of pageImageSlots(p)) {
        const f = p.frames?.[id];
        if (!f) continue;
        for (const gap of [f.x, W - f.x - f.w, f.y, H - f.y - f.h]) {
          expect(gap, `${p.id} ${id}`).toBeGreaterThanOrEqual(-0.01);
          expect(gap > 0.01 && gap <= 0.5, `${p.id} ${id}: Spalt ${gap} mm`).toBe(false);
        }
      }
    });
    for (const e of trip.entries) expectComplete(b, e.id);
  });
});
