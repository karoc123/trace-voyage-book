// Buchseiten im Editor: dieselbe `<BookPage>` wie im Druck, per `transform: scale()` verkleinert
// (PLAN.md 3.1). Gezeigt wird das Endformat – der Beschnitt ist abgeschnitten.

import { memo, useMemo, type CSSProperties, type ReactNode } from 'react';
import {
  emojiToHex,
  getFormat,
  type Book,
  type FormatPreset,
  type MediaItem,
  type RectMm,
  type TripDetail,
} from '@tvb/core';
import { BookPage, type RenderContext } from '@tvb/render';
import { api, flagUrl } from '../api.ts';
import { useEditor } from './useEditor.ts';

/** CSS-Pixel je mm bei `transform: none`. */
export const CSS_PX_PER_MM = 96 / 25.4;

const DERIVATIVE_WIDTHS = [160, 320, 640, 1280, 1920] as const;

function snapWidth(px: number): number {
  return DERIVATIVE_WIDTHS.find((w) => w >= px) ?? DERIVATIVE_WIDTHS[DERIVATIVE_WIDTHS.length - 1]!;
}

function mediaPath(tripId: string, key: string): string {
  const [entryId, ...rest] = key.split('/');
  const segments = entryId ? [tripId, entryId, rest.join('/')] : [tripId, rest.join('/')];
  return `/api/media/${segments.map(encodeURIComponent).join('/')}`;
}

export function thumbUrl(tripId: string, key: string, widthPx: number): string {
  return `${mediaPath(tripId, key)}?w=${snapWidth(widthPx)}`;
}

/** Render-Kontext für den Bildschirm: Derivate passend zur dargestellten Größe. */
export function useScreenContext(
  bookId: string,
  trip: TripDetail,
  media: ReadonlyMap<string, MediaItem & { entryId: string }>,
  pxPerMm: number,
): RenderContext {
  // Stufen statt exakter Werte, damit sich die URLs beim Größenwechsel selten ändern.
  const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
  const density = pxPerMm * dpr;
  // Neu gezeichnete Karten behalten ihren Namen – der Zähler umgeht den Bild-Cache.
  const version = useEditor((s) => s.assetVersion);
  return useMemo<RenderContext>(
    () => ({
      trip,
      media,
      imageUrl: (key, req) => {
        const q = new URLSearchParams({ w: String(snapWidth(req.displayWidthMm * density)) });
        if (req.overlay) q.set('overlay', req.overlay);
        return `${mediaPath(trip.id, key)}?${q.toString()}`;
      },
      emojiUrl: (emoji) => `/api/emoji/${emojiToHex(emoji)}.png`,
      assetUrl: (file) => (version ? `${api.assetUrl(bookId, file)}?v=${version}` : api.assetUrl(bookId, file)),
      flagUrl,
    }),
    [bookId, trip, media, density, version],
  );
}

type PageProps = {
  book: Book;
  index: number;
  /** Bildschirm-Pixel je mm. */
  pxPerMm: number;
  ctx: RenderContext;
  children?: ReactNode;
  className?: string;
};

function sameBookLook(a: Book, b: Book) {
  return (
    a.theme === b.theme &&
    a.media === b.media &&
    a.entries === b.entries &&
    a.options === b.options &&
    a.title === b.title &&
    a.subtitle === b.subtitle &&
    a.travelers === b.travelers &&
    a.pages.length === b.pages.length
  );
}

const Inner = memo(
  function Inner({
    book,
    index,
    pxPerMm,
    ctx,
    format,
  }: Omit<PageProps, 'children' | 'className'> & { format: FormatPreset }) {
    const page = book.pages[index];
    if (!page) return null;
    const style: CSSProperties = {
      position: 'absolute',
      left: -format.bleedMm * pxPerMm,
      top: -format.bleedMm * pxPerMm,
      transform: `scale(${pxPerMm / CSS_PX_PER_MM})`,
      transformOrigin: '0 0',
      pointerEvents: 'none',
    };
    return (
      <div style={style}>
        <BookPage book={book} page={page} pageIndex={index} format={format} mode="screen" ctx={ctx} />
      </div>
    );
  },
  (a, b) =>
    a.index === b.index &&
    a.pxPerMm === b.pxPerMm &&
    a.ctx === b.ctx &&
    a.format === b.format &&
    a.book.pages[a.index] === b.book.pages[b.index] &&
    sameBookLook(a.book, b.book),
);

/** Eine Seite im Endformat; `children` liegen darüber (Koordinaten über `trimRectPx`). */
export function ScaledPage({ book, index, pxPerMm, ctx, children, className }: PageProps) {
  const format = getFormat(book.formatId);
  const style: CSSProperties = {
    position: 'relative',
    width: format.trimMm.w * pxPerMm,
    height: format.trimMm.h * pxPerMm,
    overflow: 'hidden',
    background: '#fff',
  };
  return (
    <div className={className} style={style}>
      <Inner book={book} index={index} pxPerMm={pxPerMm} ctx={ctx} format={format} />
      {children}
    </div>
  );
}

/** Rahmen (mm inkl. Beschnitt) → CSS-Position auf der beschnittenen, skalierten Seite. */
export function trimRectPx(format: FormatPreset, r: RectMm, pxPerMm: number): CSSProperties {
  const b = format.bleedMm;
  const x0 = Math.max(r.x, b);
  const y0 = Math.max(r.y, b);
  const x1 = Math.min(r.x + r.w, b + format.trimMm.w);
  const y1 = Math.min(r.y + r.h, b + format.trimMm.h);
  return {
    left: (x0 - b) * pxPerMm,
    top: (y0 - b) * pxPerMm,
    width: Math.max(0, x1 - x0) * pxPerMm,
    height: Math.max(0, y1 - y0) * pxPerMm,
  };
}
