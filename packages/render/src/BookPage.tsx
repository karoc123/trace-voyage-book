// Eine Buchseite in echten Millimetern (PLAN.md 3.2). Dieselbe Komponente zeichnet Editor-Vorschau,
// Kontaktbogen und Druck. Ursprung ist die linke obere Ecke inklusive Beschnitt.
//
// Druckregeln: keine Transparenz (Abdunklungen sind ins Bild-Derivat eingerechnet), Emoji als
// deckende Bilder vom Server, Text mit `hyphens: auto` unter `lang="de"`.

import type { CSSProperties, ReactNode } from 'react';
import {
  entrySpan,
  entryTextBlocks,
  entryTextParts,
  fitImage,
  imageFitFrameMm,
  pageLayout,
  PLAIN_CLOSING_LAYOUT,
  pageSide,
  pageSizeMm,
  slotFrameMm,
  splitEmoji,
  splitTextParts,
  type Book,
  type FormatPreset,
  type Inline,
  type LayoutSlot,
  type MediaItem,
  type Page,
  type RectMm,
  type Side,
  type TextBlock,
  type TripDetail,
  type TripEntry,
} from '@tvb/core';
import { ChapterPage, ClosingAuto, DayHeader, StatsPage, TitleBlock, TravelersPage } from './autoPages.tsx';
import { FlagUrlContext } from './flags.tsx';
import { THEME_TOKENS } from './tokens.ts';
import { mm } from './units.ts';

export type RenderMode = 'print' | 'screen';

export type ImageRequest = {
  /** Abdunklung unten (Titelseite), wird vom Server ins JPEG eingerechnet. */
  overlay?: 'bottom-dark' | 'blur-band';
  /** Dargestellte Breite in mm; der Aufrufer wählt daraus eine Derivat-Stufe (Bildschirm). */
  displayWidthMm: number;
};

export type RenderContext = {
  trip: TripDetail;
  /** Bilder nach Schlüssel `<entryId>/<name>` (siehe `mediaIndex`). */
  media: ReadonlyMap<string, MediaItem & { entryId: string }>;
  imageUrl: (key: string, request: ImageRequest) => string;
  /** URL eines deckenden Emoji-Bildes. */
  emojiUrl: (emoji: string) => string;
  /** URL einer Buch-Datei unter `books/<id>/assets/` (Karte, Ortsmarken). */
  assetUrl?: (file: string) => string;
  /** URL einer deckenden Landesflagge (ISO-Code klein); ohne: vereinfachte eingebaute Flaggen. */
  flagUrl?: (iso: string) => string;
};

export type BookPageProps = {
  book: Book;
  page: Page;
  /** 0-basiert; Index 0 = Seite 1 (rechts). */
  pageIndex: number;
  format: FormatPreset;
  mode: RenderMode;
  ctx: RenderContext;
};

const rectStyle = (r: RectMm): CSSProperties => ({ left: mm(r.x), top: mm(r.y), width: mm(r.w), height: mm(r.h) });

const DATE_FORMAT = new Intl.DateTimeFormat('de-DE', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const SHORT_DATE_FORMAT = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', timeZone: 'UTC' });

function parseDate(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** „Freitag, 13. Juni 2025“ bzw. „13. Juni – Sonntag, 15. Juni 2025“ für mehrtägige Einträge. */
export function formatEntryDate(date: string, endDate?: string): string {
  const start = parseDate(date);
  if (!start) return '';
  const end = endDate ? parseDate(endDate) : null;
  if (!end || end.getTime() === start.getTime()) return DATE_FORMAT.format(start);
  return `${SHORT_DATE_FORMAT.format(start)} – ${DATE_FORMAT.format(end)}`;
}

function TextRuns({ text, ctx }: { text: string; ctx: RenderContext }): ReactNode {
  return splitEmoji(text).map((run, i) =>
    run.type === 'emoji' ? <img key={i} className="tvb-emoji" src={ctx.emojiUrl(run.text)} alt={run.text} /> : run.text,
  );
}

function Inlines({ inlines, ctx }: { inlines: Inline[]; ctx: RenderContext }): ReactNode {
  return inlines.map((inline, i) => {
    let node: ReactNode = <TextRuns text={inline.text} ctx={ctx} />;
    if (inline.em) node = <em>{node}</em>;
    if (inline.strong) node = <strong>{node}</strong>;
    return <span key={i}>{node}</span>;
  });
}

function Blocks({ blocks, ctx }: { blocks: TextBlock[]; ctx: RenderContext }): ReactNode {
  return blocks.map((block, i) => {
    switch (block.type) {
      case 'paragraph':
        return (
          <p key={i}>
            <Inlines inlines={block.inlines} ctx={ctx} />
          </p>
        );
      case 'heading':
        return (
          <h3 key={i}>
            <Inlines inlines={block.inlines} ctx={ctx} />
          </h3>
        );
      case 'list': {
        const items = block.items.map((item, j) => (
          <li key={j}>
            <Inlines inlines={item} ctx={ctx} />
          </li>
        ));
        return block.ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
      }
      default:
        return null;
    }
  });
}

function Placeholder({ frame, label }: { frame: RectMm; label: string }) {
  return (
    <div className="tvb-slot tvb-placeholder" style={rectStyle(frame)}>
      {label}
    </div>
  );
}

type SlotProps = BookPageProps & { slot: LayoutSlot; side: Side; entry: TripEntry | undefined };

function ImageSlot({ book, page, format, mode, ctx, slot, side, overlay }: SlotProps & { overlay?: 'bottom-dark' }) {
  const frame = slotFrameMm(format, slot, side);
  const state = page.slots[slot.id];
  if (state?.type !== 'image') return mode === 'screen' ? <Placeholder frame={frame} label="leer" /> : null;
  const item = ctx.media.get(state.media);
  if (!item) return mode === 'screen' ? <Placeholder frame={frame} label="Bild fehlt" /> : null;

  const fitFrame = imageFitFrameMm(format, slot, side);
  const focal = book.media[state.media]?.focal ?? item.focal;
  const fit = fitImage({ frame: fitFrame, image: item, focal, zoom: state.zoom, offset: state.offset });
  const imgStyle: CSSProperties = {
    left: mm(fitFrame.x - frame.x + fit.x),
    top: mm(fitFrame.y - frame.y + fit.y),
    width: mm(fit.w),
    height: mm(fit.h),
  };
  const request: ImageRequest = { displayWidthMm: fit.w, ...(overlay ? { overlay } : {}) };
  return (
    <div className="tvb-slot" style={rectStyle(frame)} data-slot={slot.id}>
      <img className="tvb-img" src={ctx.imageUrl(state.media, request)} alt="" style={imgStyle} />
    </div>
  );
}

function HeaderSlot(props: SlotProps) {
  const { book, page, format, ctx, slot, side, entry } = props;
  if (!entry) return null;
  const frame = slotFrameMm(format, slot, side);
  if (slot.frame) {
    const state = page.slots[slot.id];
    const locator = state?.type === 'entryHeader' ? state.locator : undefined;
    return (
      <DayHeader
        book={book}
        trip={ctx.trip}
        entry={entry}
        frame={frame}
        locatorUrl={locator && ctx.assetUrl ? ctx.assetUrl(locator) : undefined}
        renderText={(text) => <TextRuns text={text} ctx={ctx} />}
      />
    );
  }
  const show = book.options.entryHeader;
  const title = book.entries[entry.id]?.titleOverride ?? entry.title;
  const meta: ReactNode[] = [];
  const span = entrySpan(ctx.trip, entry);
  if (show.date && span) meta.push(formatEntryDate(span.start, span.end));
  if (show.place && entry.country) meta.push(entry.country);
  if (show.weather && entry.weather) meta.push(<TextRuns text={entry.weather} ctx={ctx} />);
  else if (show.weather && entry.temperatureC !== undefined) meta.push(`${Math.round(entry.temperatureC)} °C`);
  return (
    <div className="tvb-slot tvb-header" style={rectStyle(frame)} data-slot={slot.id}>
      {meta.length > 0 && (
        <div className="tvb-header-meta">
          {meta.map((m, i) => (
            <span key={i}>
              {i > 0 && ' · '}
              {m}
            </span>
          ))}
        </div>
      )}
      <h2 className="tvb-header-title" style={{ color: book.theme.accent }}>
        <TextRuns text={title} ctx={ctx} />
      </h2>
      <div className="tvb-header-rule" style={{ background: book.theme.accent }} />
    </div>
  );
}

function TextSlot({ book, page, format, ctx, slot, side, entry }: SlotProps) {
  const state = page.slots[slot.id];
  if (!entry || state?.type !== 'text') return null;
  const frame = slotFrameMm(format, slot, side);
  const all = entryTextBlocks(book, entry);
  const blocks = (state.budgets ? splitTextParts(all, state.budgets) : entryTextParts(all))[state.part] ?? [];
  const style: CSSProperties = { ...rectStyle(frame) };
  if ((slot.columns ?? 1) > 1) {
    style.columnCount = slot.columns;
    style.columnGap = mm(6);
  }
  return (
    <div className={`tvb-slot tvb-text${slot.frame ? ' tvb-text-auto' : ''}`} style={style} data-slot={slot.id}>
      <Blocks blocks={blocks} ctx={ctx} />
    </div>
  );
}

function MapSlot({ page, format, ctx, slot, side }: SlotProps) {
  const frame = slotFrameMm(format, slot, side);
  const state = page.slots[slot.id];
  if (state?.type !== 'map' || !ctx.assetUrl) return null;
  return (
    <div className="tvb-slot" style={rectStyle(frame)} data-slot={slot.id}>
      <img
        className="tvb-img"
        src={ctx.assetUrl(state.asset)}
        alt=""
        style={{ left: 0, top: 0, width: '100%', height: '100%' }}
      />
    </div>
  );
}

function TitleText({ book, format }: { book: Book; format: FormatPreset }) {
  const { bleedMm: b, safeMm: s } = format;
  const style: CSSProperties = { left: mm(b + s.inner), right: mm(b + s.outer), bottom: mm(b + s.bottom + 4) };
  return (
    <div className="tvb-title-text" style={style}>
      <h1>{book.title}</h1>
      {book.subtitle && <p>{book.subtitle}</p>}
      {book.travelers.length > 0 && <p>{book.travelers.map((tr) => tr.name).join(' · ')}</p>}
    </div>
  );
}

function ClosingPage({ book, format, mode }: { book: Book; format: FormatPreset; mode: RenderMode }) {
  const { bleedMm: b, safeMm: s, trimMm: t, barcodeZoneInteriorMm: zone } = format;
  // Barcode-Zone unten rechts auf der letzten Innenseite bleibt frei (PLAN.md 2.1).
  const zoneRect: RectMm = { x: b + t.w - zone.w, y: b + t.h - zone.h, w: zone.w, h: zone.h };
  const year = book.generated.at.slice(0, 4);
  return (
    <>
      <div className="tvb-closing" style={{ left: mm(b + s.outer), right: mm(b + s.inner), top: mm(b + t.h * 0.42) }}>
        <div>{book.title}</div>
        <div>
          {book.travelers.map((tr) => tr.name).join(' · ')}
          {year ? ` · ${year}` : ''}
        </div>
      </div>
      {mode === 'screen' && <div className="tvb-barcode-zone" style={rectStyle(zoneRect)} title="Barcode-Zone" />}
    </>
  );
}

/** Barcode-Zone unten rechts auf der letzten Innenseite (nur am Bildschirm sichtbar, PLAN.md 2.1). */
function BarcodeZone({ format }: { format: FormatPreset }) {
  const { bleedMm: b, trimMm: t, barcodeZoneInteriorMm: zone } = format;
  const zoneRect: RectMm = { x: b + t.w - zone.w, y: b + t.h - zone.h, w: zone.w, h: zone.h };
  return <div className="tvb-barcode-zone" style={rectStyle(zoneRect)} title="Barcode-Zone" />;
}

function PageNumber({ format, pageIndex, side }: { format: FormatPreset; pageIndex: number; side: Side }) {
  const { bleedMm: b, safeMm: s, trimMm: t } = format;
  const style: CSSProperties = { top: mm(b + t.h - s.bottom / 2 - 1.5) };
  if (side === 'right') style.right = mm(b + s.outer);
  else style.left = mm(b + s.outer);
  return (
    <div className="tvb-pagenum" style={style}>
      {pageIndex + 1}
    </div>
  );
}

export function BookPage(props: BookPageProps) {
  const { book, page, pageIndex, format, mode, ctx } = props;
  const size = pageSizeMm(format);
  const side = pageSide(pageIndex);
  const layout = pageLayout(page);
  const entry = page.entryId ? ctx.trip.entries.find((e) => e.id === page.entryId) : undefined;
  const style: CSSProperties = { width: mm(size.w), height: mm(size.h) };
  if (page.kind === 'title' && page.slots.image?.type !== 'image' && page.layoutId !== 'auto-title') {
    style.background = book.theme.accent;
  }
  const auto = page.layoutId.startsWith('auto-');
  if (page.layoutId === 'auto-stats') style.background = THEME_TOKENS.color.tint!;
  if (page.layoutId === 'auto-chapter') style.background = THEME_TOKENS.color.deep!;

  return (
    <FlagUrlContext.Provider value={ctx.flagUrl}>
      <section className="tvb-page" style={style} data-page={pageIndex + 1} data-side={side} lang="de">
        {!layout && mode === 'screen' && (
          <Placeholder frame={{ x: 0, y: 0, ...size }} label={`Unbekanntes Layout ${page.layoutId}`} />
        )}
        {layout?.slots.map((slot) => {
          const slotProps: SlotProps = { ...props, slot, side, entry };
          switch (slot.kind) {
            case 'image':
              return (
                <ImageSlot
                  key={slot.id}
                  {...slotProps}
                  {...(page.kind === 'title' && !auto ? { overlay: 'bottom-dark' as const } : {})}
                />
              );
            case 'entryHeader':
              return <HeaderSlot key={slot.id} {...slotProps} />;
            case 'text':
              return <TextSlot key={slot.id} {...slotProps} />;
            case 'map':
              return <MapSlot key={slot.id} {...slotProps} />;
            default:
              return null;
          }
        })}
        {page.kind === 'title' && !auto && <TitleText book={book} format={format} />}
        {page.kind === 'closing' && !auto && <ClosingPage book={book} format={format} mode={mode} />}
        {page.layoutId === 'auto-title' && (
          <TitleBlock
            book={book}
            trip={ctx.trip}
            format={format}
            top={page.frames?.image ? page.frames.image.y + page.frames.image.h : format.bleedMm + 40}
          />
        )}
        {page.layoutId === 'auto-stats' && <StatsPage book={book} trip={ctx.trip} format={format} side={side} />}
        {page.layoutId === 'auto-closing' && (
          <ClosingAuto
            book={book}
            trip={ctx.trip}
            format={format}
            side={side}
            mode={mode}
            imageBottom={page.frames?.image && page.slots.image ? page.frames.image.y + page.frames.image.h : undefined}
          />
        )}
        {page.layoutId === PLAIN_CLOSING_LAYOUT && mode === 'screen' && <BarcodeZone format={format} />}
        {page.layoutId === 'auto-chapter' && (
          <ChapterPage
            book={book}
            trip={ctx.trip}
            format={format}
            side={side}
            chapterKey={page.chapter}
            imageBottom={page.frames?.image && page.slots.image ? page.frames.image.y + page.frames.image.h : undefined}
            mapUrl={page.slots.map?.type === 'map' && ctx.assetUrl ? ctx.assetUrl(page.slots.map.asset) : undefined}
          />
        )}
        {page.layoutId === 'auto-travelers' && (
          <TravelersPage
            book={book}
            format={format}
            side={side}
            avatarUrl={(file) => (ctx.assetUrl ? ctx.assetUrl(file) : undefined)}
          />
        )}
        {layout?.pageNumber && book.options.pageNumbers && (
          <PageNumber format={format} pageIndex={pageIndex} side={side} />
        )}
      </section>
    </FlagUrlContext.Provider>
  );
}
