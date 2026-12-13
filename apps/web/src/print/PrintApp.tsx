// Druck-Route `/print/<bookId>?from=&to=` (PLAN.md 3.4), Kontaktbogen `?view=sheet` und Umschlag
// `?view=cover` (Phase 6: ein Bogen in der Größe aus `book.cover.dims`).
//
// Chromium lädt diese Seite beim Export. Sobald Schriften und alle Bilder geladen sind, steht
// `<html data-print-state="ready">` (bei Fehlern `error` und `data-print-error`). Text, der nicht in
// seinen Rahmen passt, wird in `data-print-overflow` gemeldet (Seitennummern). Beim Umschlag steht in
// `data-print-cover` (JSON), was die Barcode-Zone berührt und wie hoch das Titelbild aufgelöst ist.

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  emojiToHex,
  getFormat,
  mediaIndex,
  pageSizeMm,
  resolveCover,
  type Book,
  type CoverPlan,
  type TripDetail,
} from '@tvb/core';
import {
  BOOK_CSS,
  BookPage,
  COVER_CSS,
  CoverSheet,
  mm,
  pageCss,
  type ImageRequest,
  type RenderContext,
} from '@tvb/render';
import '@tvb/render/fonts';
import { apiUrl, flagUrl, getJson } from '../api.ts';

type Params = { bookId: string; from: number; to: number; sheet: boolean; cover: boolean };

function parseParams(): Params | null {
  const m = /^\/print\/([^/]+)\/?$/.exec(window.location.pathname);
  if (!m?.[1]) return null;
  const q = new URLSearchParams(window.location.search);
  const num = (key: string, fallback: number) => {
    const n = Number(q.get(key));
    return q.has(key) && Number.isInteger(n) && n > 0 ? n : fallback;
  };
  return {
    bookId: decodeURIComponent(m[1]),
    from: num('from', 1),
    to: num('to', Number.MAX_SAFE_INTEGER),
    sheet: q.get('view') === 'sheet',
    cover: q.get('view') === 'cover',
  };
}

function setState(state: 'ready' | 'error', detail?: string) {
  const ds = document.documentElement.dataset;
  if (detail) ds.printError = detail;
  ds.printState = state;
}

async function waitForAssets(): Promise<string[]> {
  await document.fonts.ready;
  const failed: string[] = [];
  await Promise.all(
    Array.from(document.images, (img) => img.decode().catch(() => failed.push(img.currentSrc || img.src))),
  );
  return failed;
}

function textOverflow(): number[] {
  const pages = new Set<number>();
  document.querySelectorAll<HTMLElement>('.tvb-text').forEach((el) => {
    if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) {
      pages.add(Number(el.closest<HTMLElement>('.tvb-page')?.dataset.page));
    }
  });
  return [...pages].sort((a, b) => a - b);
}

/** Inhalte des Umschlags, die die Barcode-Zone berühren (Rahmen aus dem DOM, in mm). */
function barcodeHits(): string[] {
  const zone = document.querySelector<HTMLElement>('[data-cover-barcode]')?.getBoundingClientRect();
  if (!zone) return ['Barcode-Zone fehlt'];
  const hits: string[] = [];
  const touches = (r: DOMRect) =>
    r.width > 0 &&
    r.height > 0 &&
    r.left < zone.right &&
    zone.left < r.right &&
    r.top < zone.bottom &&
    zone.top < r.bottom;
  document.querySelectorAll<HTMLElement>('[data-cover-content]').forEach((el) => {
    // Textzeilen einzeln (der Block selbst darf größer sein als sein Text)
    const range = document.createRange();
    range.selectNodeContents(el);
    if (Array.from(range.getClientRects()).some(touches)) hits.push(el.dataset.coverContent ?? '?');
  });
  document.querySelectorAll<HTMLElement>('[data-cover-image]').forEach((el) => {
    if (touches(el.getBoundingClientRect())) hits.push(`Bild ${el.dataset.coverImage}`);
  });
  return [...new Set(hits)];
}

function spineOverflow(): boolean {
  const el = document.querySelector<HTMLElement>('[data-cover-content="spine"]');
  const box = el?.parentElement;
  if (!el || !box) return false;
  // gedreht: Textbreite gegen Rückenhöhe
  return el.scrollWidth > box.clientHeight + 1;
}

function makeContext(bookId: string, trip: TripDetail, sheet: boolean): RenderContext {
  const base = (key: string) => {
    const [entryId, ...rest] = key.split('/');
    const segments = entryId ? [trip.id, entryId, rest.join('/')] : [trip.id, rest.join('/')];
    return `/api/media/${segments.map(encodeURIComponent).join('/')}`;
  };
  return {
    trip,
    media: mediaIndex(trip),
    imageUrl: (key: string, req: ImageRequest) => {
      const q = new URLSearchParams();
      // Druck: JPEG-Originale unverändert durchreichen; Kontaktbogen: kleine Derivate.
      if (sheet) q.set('w', req.displayWidthMm > 120 ? '640' : '320');
      else q.set('print', '1');
      if (req.overlay) q.set('overlay', req.overlay);
      return `${base(key)}?${q.toString()}`;
    },
    emojiUrl: (emoji: string) => `/api/emoji/${emojiToHex(emoji)}.png`,
    assetUrl: (file: string) => `/api/books/${encodeURIComponent(bookId)}/assets/${encodeURIComponent(file)}`,
    flagUrl,
  };
}

/** Kontaktbogen: Doppelseiten (Seite 1 allein rechts) im Raster, Beschnitt abgeschnitten. */
function Sheet({ book, ctx }: { book: Book; ctx: RenderContext }) {
  const format = getFormat(book.formatId);
  const { trimMm: t, bleedMm: b } = format;
  const scale = 0.24;
  const spreads: (number | null)[][] = [[null, 0]];
  for (let i = 1; i < book.pages.length; i += 2) spreads.push([i, i + 1 < book.pages.length ? i + 1 : null]);
  const cell: CSSProperties = {
    width: mm(t.w * scale),
    height: mm(t.h * scale),
    position: 'relative',
    overflow: 'hidden',
  };
  return (
    <div className="sheet">
      <style>{BOOK_CSS}</style>
      <style>{`
        body { margin: 0; background: #d9d9d9; }
        .sheet { display: flex; flex-wrap: wrap; gap: 5mm 6mm; padding: 6mm; font-family: 'Figtree', sans-serif; }
        .sheet-spread { display: flex; flex-direction: column; align-items: center; gap: 1mm; }
        .sheet-pages { display: flex; background: #d9d9d9; }
        .sheet-label { font-size: 8pt; color: #333333; }
        .sheet-empty { background: #d9d9d9; }
      `}</style>
      {spreads.map((pair, s) => (
        <div className="sheet-spread" key={s}>
          <div className="sheet-pages">
            {pair.map((index, k) =>
              index === null ? (
                <div key={k} className="sheet-empty" style={cell} />
              ) : (
                <div key={k} style={cell}>
                  <div
                    style={{
                      position: 'absolute',
                      left: mm(-b * scale),
                      top: mm(-b * scale),
                      transform: `scale(${scale})`,
                      transformOrigin: '0 0',
                    }}
                  >
                    <BookPage
                      book={book}
                      page={book.pages[index]!}
                      pageIndex={index}
                      format={format}
                      mode="print"
                      ctx={ctx}
                    />
                  </div>
                </div>
              ),
            )}
          </div>
          <div className="sheet-label">
            {pair
              .filter((i): i is number => i !== null)
              .map((i) => i + 1)
              .join('–')}
          </div>
        </div>
      ))}
    </div>
  );
}

export function PrintApp() {
  const params = useMemo(() => parseParams(), []);
  const [data, setData] = useState<{ book: Book; trip: TripDetail; mapUrl?: string } | null>(null);

  useEffect(() => {
    if (!params) {
      setState('error', 'Ungültige Druck-URL');
      return;
    }
    let cancelled = false;
    (async () => {
      const book = await getJson<Book>(`/api/books/${encodeURIComponent(params.bookId)}`);
      const trip = await getJson<TripDetail>(apiUrl.trip(book.tripId));
      let mapUrl: string | undefined;
      if (params.cover && book.cover.back.kind === 'map') {
        const url = `/api/books/${encodeURIComponent(book.id)}/assets/cover-karte.svg`;
        const head = await fetch(url, { method: 'HEAD' }).catch(() => null);
        if (head?.ok) mapUrl = url;
      }
      if (!cancelled) setData({ book, trip, ...(mapUrl ? { mapUrl } : {}) });
    })().catch((err: unknown) => setState('error', err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [params]);

  useEffect(() => {
    if (!data) return;
    void waitForAssets().then((failed) => {
      const overflow = textOverflow();
      if (overflow.length > 0) document.documentElement.dataset.printOverflow = overflow.join(',');
      if (params?.cover) {
        const plan = resolveCover(data.book, data.trip);
        document.documentElement.dataset.printCover = JSON.stringify({
          barcodeHits: barcodeHits(),
          frontMedia: plan.front.media,
          dpi: plan.front.dpi,
          dpiLevel: plan.front.dpiLevel,
          estimated: plan.estimated,
          spineOverflow: spineOverflow(),
        });
      }
      if (failed.length > 0) setState('error', `Bilder nicht geladen: ${failed.slice(0, 5).join(', ')}`);
      else setState('ready');
    });
  }, [data, params]);

  if (!params || !data) return null;
  const { book, trip } = data;
  const format = getFormat(book.formatId);
  const ctx = makeContext(book.id, trip, params.sheet);
  if (params.sheet) {
    return <Sheet book={book} ctx={ctx} />;
  }
  if (params.cover) {
    return <CoverPrint book={book} trip={trip} ctx={ctx} mapUrl={data.mapUrl} />;
  }
  const size = pageSizeMm(format);
  const from = Math.max(1, params.from);
  const to = Math.min(book.pages.length, params.to);
  return (
    <div className="tvb-print" style={{ width: mm(size.w) }}>
      <style>{pageCss(format) + BOOK_CSS}</style>
      {book.pages.slice(from - 1, to).map((page, i) => (
        <BookPage
          key={page.id}
          book={book}
          page={page}
          pageIndex={from - 1 + i}
          format={format}
          mode="print"
          ctx={ctx}
        />
      ))}
    </div>
  );
}

/** Umschlag als eine Druckseite in der Größe aus `dims` (ohne Maße: Schätzung, Export ist gesperrt). */
function CoverPrint({
  book,
  trip,
  ctx,
  mapUrl,
}: {
  book: Book;
  trip: TripDetail;
  ctx: RenderContext;
  mapUrl: string | undefined;
}) {
  const plan: CoverPlan = useMemo(() => resolveCover(book, trip), [book, trip]);
  const { totalWmm: w, totalHmm: h } = plan.dims;
  return (
    <div className="tvb-print">
      <style>{`@page { size: ${mm(w)} ${mm(h)}; margin: 0; }
html, body { margin: 0; padding: 0; background: #ffffff; }
${BOOK_CSS}
${COVER_CSS}`}</style>
      <CoverSheet book={book} plan={plan} mode="print" ctx={ctx} mapUrl={mapUrl} />
    </div>
  );
}
