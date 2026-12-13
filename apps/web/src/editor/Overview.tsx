// Buchübersicht (Mockup E1): Doppelseiten je Eintrag, „geprüft“ und ein/aus je Eintrag,
// Fortschritt mit Sprung zum nächsten ungeprüften Eintrag, dpi-Warnungen, Daten-Banner.
// Virtualisiert: Doppelseiten haben feste Höhe; Buchseiten werden nur nahe am sichtbaren
// Bereich gerendert (IntersectionObserver), Bilder als kleine Derivate.

import { memo, useEffect, useMemo, useState, type RefObject } from 'react';
import { getFormat, type Book } from '@tvb/core';
import type { RenderContext } from '@tvb/render';
import { navigate, paths } from '../router.tsx';
import { setIncluded, setReviewed, type EditorContext } from './commands.ts';
import { Icon } from './icons.tsx';
import {
  dayLabel,
  dpiIssues,
  formatLabel,
  overviewSections,
  reviewProgress,
  spreadIndexOf,
  spreadsOf,
  type DpiIssue,
  type OverviewSection,
} from './overview.ts';
import { ScaledPage, useScreenContext } from './PageView.tsx';
import { AppBar, BottomNav, SaveBanner, SaveLabel, Toast, UndoRedo } from './Shell.tsx';
import { editorStore, useEditor, useNearViewport, useSize } from './useEditor.ts';

/** Zuletzt bearbeitete Seite – die Übersicht scrollt beim Zurückkommen dorthin. */
let lastPageId: string | null = null;
export const rememberPage = (pageId: string) => {
  lastPageId = pageId;
};

export function Overview() {
  const book = useEditor((s) => s.book)!;
  const trip = useEditor((s) => s.trip)!;
  const media = useEditor((s) => s.media);
  const ctx = useEditor((s) => s.ctx)!;
  const [scrollRef, size] = useSize<HTMLDivElement>();
  const format = getFormat(book.formatId);

  const sections = useMemo(() => overviewSections(book, trip), [book, trip]);
  const issues = useMemo(() => dpiIssues(book, media), [book, media]);
  const [lastJump, setLastJump] = useState<string | null>(null);
  const progress = reviewProgress(book, trip, lastJump);
  const stale = book.generated.dataHash !== trip.dataHash;

  // Seitenbreite: Doppelseite über die volle Breite (abzüglich Rand).
  const cardW = Math.max(0, size.w - 24);
  const pxPerMm = cardW / 2 / format.trimMm.w;
  const renderCtx = useScreenContext(book.id, trip, media, pxPerMm);
  const issuesByPage = useMemo(() => {
    const m = new Map<number, DpiIssue>();
    for (const i of issues) if (!m.has(i.pageIndex) || i.level === 'bad') m.set(i.pageIndex, i);
    return m;
  }, [issues]);

  // Beim Zurückkommen aus dem Seiteneditor zur zuletzt bearbeiteten Doppelseite scrollen.
  useEffect(() => {
    if (!lastPageId || !scrollRef.current || cardW <= 0) return;
    const index = book.pages.findIndex((p) => p.id === lastPageId);
    lastPageId = null;
    if (index < 0) return;
    const el = scrollRef.current.querySelector<HTMLElement>(`[data-spread="${spreadIndexOf(index)}"]`);
    if (el) scrollRef.current.scrollTop = Math.max(0, el.offsetTop - 120);
  }, [book.pages, scrollRef, cardW]);

  const jumpTo = (entryId: string) => {
    setLastJump(entryId);
    const root = scrollRef.current;
    const el = root?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(entryId)}"]`);
    if (root && el) root.scrollTo({ top: el.offsetTop - 4, behavior: 'smooth' });
  };

  const bad = issues.filter((i) => i.level === 'bad');
  const warn = issues.filter((i) => i.level === 'warn');
  const openPage = (index: number) => {
    const page = book.pages[index];
    if (page) navigate(paths.page(book.id, page.id));
  };
  const pct = progress.total ? Math.round((progress.reviewed / progress.total) * 100) : 100;

  return (
    <>
      <AppBar
        title={book.title || trip.title}
        subtitle={
          <>
            {book.pages.length} Seiten · {formatLabel(book)} · <SaveLabel />
          </>
        }
        back={paths.home}
      >
        <UndoRedo />
        <button className="iconbtn" aria-label="Buchoptionen" onClick={() => navigate(paths.options(book.id))}>
          <Icon name="options" />
        </button>
        <button className="iconbtn accent" aria-label="Exportieren" onClick={() => navigate(paths.exportView(book.id))}>
          <Icon name="export" />
        </button>
      </AppBar>
      <div className="scroll" ref={scrollRef} data-testid="overview">
        {(bad.length > 0 || warn.length > 0) && (
          <div className="chips">
            {bad.length > 0 && (
              <button className="chip warn" onClick={() => openPage(bad[0]!.pageIndex)}>
                <Icon name="warn" small />
                <span className="count">{bad.length}</span> {bad.length === 1 ? 'Bild' : 'Bilder'} unter {format.dpiBad}{' '}
                dpi
              </button>
            )}
            {warn.length > 0 && (
              <button className="chip warn" onClick={() => openPage(warn[0]!.pageIndex)}>
                <Icon name="warn" small />
                <span className="count">{warn.length}</span> {warn.length === 1 ? 'Bild' : 'Bilder'} unter{' '}
                {format.dpiWarn} dpi
              </button>
            )}
          </div>
        )}
        <SaveBanner />
        {stale && (
          <div className="banner" data-testid="stale-banner">
            <Icon name="sync" />
            <div className="grow">
              <b>Neue Daten zur Reise</b>
              Die Reise wurde seit dem Erzeugen des Buchs geändert.
            </div>
            <button className="link" onClick={() => navigate(paths.backups(book.id))}>
              Ansehen
            </button>
          </div>
        )}
        <div className="review">
          <div className="row">
            <div className="label">
              {progress.reviewed} von {progress.total} Einträgen geprüft <span>· {pct} %</span>
            </div>
            {progress.nextEntryId && (
              <button className="btn small ghost" onClick={() => jumpTo(progress.nextEntryId!)}>
                Nächster <Icon name="jump" small />
              </button>
            )}
          </div>
          <div className="bar" style={{ ['--p' as string]: `${pct}%` }}>
            <i />
          </div>
        </div>
        {cardW > 0 &&
          sections.map((section) => (
            <Section
              key={section.kind === 'entry' ? section.entry.id : section.kind}
              section={section}
              book={book}
              pxPerMm={pxPerMm}
              ctx={renderCtx}
              scrollRef={scrollRef}
              issues={issuesByPage}
              onOpen={openPage}
              dayText={section.kind === 'entry' ? dayLabel(trip, section.entry) : ''}
              entryCtx={ctx}
            />
          ))}
        <div style={{ height: 24 }} />
      </div>
      <div className="dock">
        <Toast />
        <BottomNav bookId={book.id} active="pages" />
      </div>
    </>
  );
}

type SectionProps = {
  section: OverviewSection;
  book: Book;
  pxPerMm: number;
  ctx: RenderContext;
  scrollRef: RefObject<HTMLDivElement | null>;
  issues: ReadonlyMap<number, DpiIssue>;
  onOpen: (index: number) => void;
  dayText: string;
  entryCtx: EditorContext;
};

function Section({ section, book, pxPerMm, ctx, scrollRef, issues, onOpen, dayText, entryCtx }: SectionProps) {
  const spreads = spreadsOf(book.pages.length);
  let head;
  if (section.kind === 'entry') {
    const { entry } = section;
    const state = book.entries[entry.id]!;
    const run = editorStore.getState().run;
    head = (
      <div className={state.included ? 'entryhead' : 'entryhead excluded'}>
        <div className="grow">
          <div className="day">{dayText}</div>
          <div className="name">{state.titleOverride ?? entry.title}</div>
        </div>
        <button
          className={state.reviewed ? 'check on' : 'check'}
          role="checkbox"
          aria-checked={state.reviewed}
          aria-label={`„${entry.title}“ geprüft`}
          onClick={() => run(setReviewed(entry.id, !state.reviewed))}
        >
          <i>
            {state.reviewed && (
              <svg viewBox="0 0 24 24">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            )}
          </i>
        </button>
        <button
          className={state.included ? 'switch' : 'switch off'}
          role="switch"
          aria-checked={state.included}
          aria-label={`„${entry.title}“ im Buch`}
          onClick={() => run(setIncluded(entryCtx, entry.id, !state.included))}
        >
          <i />
        </button>
      </div>
    );
  } else {
    head = (
      <div className="entryhead">
        <div className="grow">
          <div className="name">{section.kind === 'front' ? 'Vorspann' : 'Abspann'}</div>
        </div>
      </div>
    );
  }
  return (
    <section data-entry={section.kind === 'entry' ? section.entry.id : undefined}>
      {head}
      {section.spreads.length > 0 && (
        <div className="spreads">
          {section.spreads.map((s) => (
            <SpreadCard
              key={s}
              spread={s}
              pair={spreads[s]!}
              book={book}
              pxPerMm={pxPerMm}
              ctx={ctx}
              scrollRef={scrollRef}
              issues={issues}
              onOpen={onOpen}
            />
          ))}
        </div>
      )}
    </section>
  );
}

type SpreadProps = {
  spread: number;
  pair: [number | null, number | null];
  book: Book;
  pxPerMm: number;
  ctx: RenderContext;
  scrollRef: RefObject<HTMLDivElement | null>;
  issues: ReadonlyMap<number, DpiIssue>;
  onOpen: (index: number) => void;
};

const SpreadCard = memo(function SpreadCard({
  spread,
  pair,
  book,
  pxPerMm,
  ctx,
  scrollRef,
  issues,
  onOpen,
}: SpreadProps) {
  const [ref, near] = useNearViewport<HTMLDivElement>(scrollRef);
  const format = getFormat(book.formatId);
  const w = format.trimMm.w * pxPerMm;
  const h = format.trimMm.h * pxPerMm;
  return (
    <div className="spreadcard" ref={ref} data-spread={spread}>
      <div className="thumb" style={{ display: 'flex', width: 2 * w, height: h }}>
        {pair.map((index, k) => {
          if (index === null) return <div key={k} className="nopage" style={{ width: w, height: h }} />;
          const issue = issues.get(index);
          const manual = book.pages[index]?.manual;
          return (
            <button
              key={k}
              className="pagebtn"
              style={{ width: w, height: h }}
              aria-label={`Seite ${index + 1} bearbeiten${manual ? ' (von Hand angepasst)' : ''}`}
              data-page-index={index}
              onClick={() => onOpen(index)}
            >
              {near ? <ScaledPage book={book} index={index} pxPerMm={pxPerMm} ctx={ctx} /> : null}
              {issue && (
                <span className="warnbadge" style={{ left: 6, top: 6 }}>
                  <Icon name="warn" small /> {Math.round(issue.dpi)} dpi
                </span>
              )}
              {manual && <ManualBadge />}
            </button>
          );
        })}
        {pair[0] !== null && pair[1] !== null && <div className="fold" />}
      </div>
      <div className="pnum">
        <span>{pair[0] !== null ? pair[0] + 1 : ''}</span>
        <span>{pair[1] !== null ? pair[1] + 1 : ''}</span>
      </div>
    </div>
  );
});

/** Stift an Seiten, die von Hand angepasst wurden (`manual`): Neusetzen des Eintrags ersetzt sie. */
export function ManualBadge({ inline = false }: { inline?: boolean }) {
  return (
    <span
      className={inline ? 'manualbadge inline' : 'manualbadge'}
      role="img"
      aria-label="Von Hand angepasst"
      title="Von Hand angepasst"
      data-testid="manual-badge"
    >
      <Icon name="pen" small />
    </span>
  );
}
