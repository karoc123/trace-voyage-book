// Seiteneditor (Mockups E2/E3): Seite oder Doppelseite, Wischen zum Blättern, Bottom Sheet mit
// den Reitern Layout, Bilder, Eintrag, Seite – und der Ausschnittmodus (Ziehen, Zwei-Finger-Zoom).

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useDrag, useGesture } from '@use-gesture/react';
import {
  fewerImagesOption,
  getFormat,
  isFixedPage,
  pageAlternatives,
  pageCountIssues,
  pageSide,
  pullImageCheck,
  type Book,
  type EntryWeight,
  type MediaItem,
  type PageAlternative,
  type TripDetail,
} from '@tvb/core';
import { navigate, paths } from '../router.tsx';
import {
  addPage,
  chooseAlternative,
  deletePage,
  dropImage,
  excludeMedia,
  includeMedia,
  placeImage,
  pullImage,
  setCaption,
  setCrop,
  setFocal,
  setHero,
  setIncluded,
  setReviewed,
  setTextOverride,
  setTitleOverride,
  setWeight,
  shiftPage,
  WEIGHT_LABELS,
  type EditorContext,
} from './commands.ts';
import {
  cropCenter,
  cropDpi,
  MAX_ZOOM,
  pageSlots,
  panCrop,
  zoomCrop,
  type CropState,
  type SlotGeom,
} from './geometry.ts';
import { Icon } from './icons.tsx';
import { rememberPage } from './Overview.tsx';
import { altNames, dayOnly, pageTitle, sideLabel, spreadIndexOf, spreadsOf } from './overview.ts';
import { ScaledPage, thumbUrl, trimRectPx, useScreenContext } from './PageView.tsx';
import { AppBar, SaveBanner, SaveLabel, Toast, UndoRedo } from './Shell.tsx';
import { editorStore, useEditor, useSize } from './useEditor.ts';

type Tab = 'layout' | 'images' | 'entry' | 'page';
const TABS: [Tab, string][] = [
  ['layout', 'Layout'],
  ['images', 'Bilder'],
  ['entry', 'Eintrag'],
  ['page', 'Seite'],
];

// Ansicht und Reiter bleiben beim Blättern erhalten.
let lastView: 'single' | 'spread' = 'single';
let lastTab: Tab = 'layout';
const remember = (v: typeof lastView, t: Tab) => {
  lastView = v;
  lastTab = t;
};

const run = (...args: Parameters<ReturnType<typeof editorStore.getState>['run']>) =>
  editorStore.getState().run(...args);

export function PageEditor({ pageId }: { pageId: string }) {
  const book = useEditor((s) => s.book)!;
  const trip = useEditor((s) => s.trip)!;
  const media = useEditor((s) => s.media);
  const ctx = useEditor((s) => s.ctx)!;
  const index = book.pages.findIndex((p) => p.id === pageId);
  const page = book.pages[index];

  const [view, setViewState] = useState(lastView);
  const [tab, setTabState] = useState<Tab>(lastTab);
  const [picked, setPicked] = useState<string | null>(null);
  // Auswahl und Ausschnittmodus gelten je Seite.
  const [sel, setSel] = useState<{ page: string; slot: string | null; crop: string | null }>({
    page: pageId,
    slot: null,
    crop: null,
  });
  const selected = sel.page === pageId ? sel.slot : null;
  const crop = sel.page === pageId ? sel.crop : null;
  const setSelected = (slot: string | null) => setSel({ page: pageId, slot, crop: null });
  const setCropSlot = (slot: string | null) => setSel({ page: pageId, slot: selected, crop: slot });
  const setView = (v: typeof view) => {
    remember(v, tab);
    setViewState(v);
  };
  const setTab = (t: Tab) => {
    remember(view, t);
    setTabState(t);
  };

  useEffect(() => rememberPage(pageId), [pageId]);

  // Seite gelöscht (auch per Undo eines Einfügens): zur Übersicht.
  useEffect(() => {
    if (index < 0) navigate(paths.book(book.id), { replace: true });
  }, [index, book.id]);

  const [stageRef, stage] = useSize<HTMLDivElement>();
  const format = getFormat(book.formatId);
  const spreads = spreadsOf(book.pages.length);
  const pair = view === 'spread' ? spreads[spreadIndexOf(index)]! : ([index, null] as const);
  const cols = view === 'spread' ? 2 : 1;
  const pxPerMm = Math.max(0.1, Math.min((stage.w - 24) / (cols * format.trimMm.w), (stage.h - 16) / format.trimMm.h));
  const renderCtx = useScreenContext(book.id, trip, media, pxPerMm);

  const go = (delta: number) => {
    let target = index + delta;
    if (view === 'spread') {
      const s = Math.min(spreads.length - 1, Math.max(0, spreadIndexOf(index) + Math.sign(delta)));
      target = spreads[s]![0] ?? spreads[s]![1] ?? index;
    }
    const next = book.pages[Math.min(book.pages.length - 1, Math.max(0, target))];
    if (next && next.id !== pageId) navigate(paths.page(book.id, next.id), { replace: true });
  };

  const bindSwipe = useDrag(
    ({ swipe: [sx] }) => {
      if (sx !== 0) go(-sx);
    },
    { axis: 'x', filterTaps: true, enabled: !crop, pointer: { touch: true } },
  );

  if (!page) return null;
  const entry = page.entryId ? trip.entries.find((e) => e.id === page.entryId) : undefined;
  const slots = pageSlots(book, index, media);
  const cropGeom = crop ? slots.find((s) => s.slotId === crop) : undefined;

  const onSlot = (g: SlotGeom) => {
    if (picked && isExcludedIn(book, picked)) {
      // Ausgeschlossene Bilder kommen nur über „Auf diese Seite holen“ oder „Wiederherstellen“ zurück.
      setPicked(null);
      setSelected(g.slotId);
      return;
    }
    if (picked) {
      run(placeImage(page.id, g.slotId, picked));
      setPicked(null);
      setSelected(g.slotId);
      return;
    }
    setSelected(selected === g.slotId ? null : g.slotId);
  };

  const showTargets = tab === 'images' && !crop;
  const day = dayOnly(trip, entry);

  return (
    <>
      <AppBar
        title={pageTitle(book, trip, index)}
        subtitle={
          <>
            {day ? `${day} · ` : ''}Seite {index + 1} von {book.pages.length} · <SaveLabel />
          </>
        }
        back={paths.book(book.id)}
      >
        <UndoRedo />
      </AppBar>
      <div className="pagebar">
        <div className="segmented" role="radiogroup" aria-label="Ansicht">
          <button
            className={view === 'single' ? 'on' : undefined}
            aria-checked={view === 'single'}
            role="radio"
            onClick={() => setView('single')}
          >
            <Icon name="single" small /> Seite
          </button>
          <button
            className={view === 'spread' ? 'on' : undefined}
            aria-checked={view === 'spread'}
            role="radio"
            onClick={() => setView('spread')}
          >
            <Icon name="pages" small /> Doppelseite
          </button>
        </div>
        <span className="chip" data-testid="page-chip">
          {index + 1} · {sideLabel(index)}
        </span>
      </div>
      <SaveBanner />
      <div
        className={crop ? 'stage cropping' : 'stage'}
        ref={stageRef}
        {...(crop ? {} : bindSwipe())}
        data-testid="stage"
      >
        {stage.w > 0 && (
          <div className="stagepages">
            {pair.map((i, k) =>
              i === null ? (
                view === 'spread' ? (
                  <div key={k} style={{ width: format.trimMm.w * pxPerMm }} />
                ) : null
              ) : (
                <div key={k} className={i === index && view === 'spread' ? 'stagepage current' : 'stagepage'}>
                  <ScaledPage book={book} index={i} pxPerMm={pxPerMm} ctx={renderCtx} className="thumb">
                    {i === index &&
                      showTargets &&
                      slots
                        .filter((g) => g.kind === 'image')
                        .map((g) => (
                          <button
                            key={g.slotId}
                            className={`slothit${selected === g.slotId ? ' target' : ''}${picked ? ' armed' : ''}`}
                            style={trimRectPx(format, g.frame, pxPerMm)}
                            aria-label={picked ? `Bild hier einsetzen (${g.slotId})` : `Platz ${g.slotId} wählen`}
                            data-slot={g.slotId}
                            data-media={g.media ?? ''}
                            onClick={() => onSlot(g)}
                          >
                            {(selected === g.slotId || picked) && (
                              <span className={g.level && g.level !== 'ok' ? 'tag warn' : 'tag'}>
                                {picked ? (
                                  <>
                                    <Icon name="swap" small /> Hier
                                  </>
                                ) : (
                                  `${Math.round(g.dpi ?? 0)} dpi`
                                )}
                              </span>
                            )}
                          </button>
                        ))}
                    {i === index && crop && cropGeom && (
                      <div className="slothit target croptarget" style={trimRectPx(format, cropGeom.frame, pxPerMm)} />
                    )}
                    {i !== index && view === 'spread' && (
                      <button
                        className="slothit other"
                        style={{ inset: 0 }}
                        aria-label={`Seite ${i + 1} öffnen`}
                        onClick={() => navigate(paths.page(book.id, book.pages[i]!.id), { replace: true })}
                      />
                    )}
                  </ScaledPage>
                </div>
              ),
            )}
          </div>
        )}
        {crop && cropGeom && <CropGestures book={book} pageIndex={index} geom={cropGeom} pxPerMm={pxPerMm} />}
      </div>
      {!crop && (
        <div className="pager">
          <button className="iconbtn" aria-label="Vorige Seite" disabled={index === 0} onClick={() => go(-1)}>
            <Icon name="back" />
          </button>
          <span>
            {index + 1} / {book.pages.length}
          </span>
          <button
            className="iconbtn"
            aria-label="Nächste Seite"
            disabled={index >= book.pages.length - 1}
            onClick={() => go(1)}
          >
            <Icon name="next" />
          </button>
        </div>
      )}
      <div className="dock">
        <Toast over />
        {crop && cropGeom ? (
          <CropPanel book={book} pageId={page.id} geom={cropGeom} onDone={() => setCropSlot(null)} />
        ) : (
          <section className="sheet-ui" aria-label="Bearbeiten">
            <div className="handle" />
            <div className="tabs" role="tablist">
              {TABS.map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={tab === id}
                  className={tab === id ? 'on' : undefined}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="sheet-body">
              {tab === 'layout' && (
                <LayoutTab
                  book={book}
                  trip={trip}
                  ctx={ctx}
                  pageIndex={index}
                  prefer={slots.find((g) => g.slotId === selected)?.media ?? undefined}
                />
              )}
              {tab === 'images' && (
                <ImagesTab
                  book={book}
                  trip={trip}
                  ctx={ctx}
                  pageIndex={index}
                  slots={slots}
                  picked={picked}
                  setPicked={setPicked}
                  selected={selected}
                  setSelected={setSelected}
                  onCrop={(slotId) => setCropSlot(slotId)}
                />
              )}
              {tab === 'entry' && <EntryTab book={book} trip={trip} ctx={ctx} pageIndex={index} />}
              {tab === 'page' && <PageTab book={book} ctx={ctx} pageIndex={index} />}
            </div>
          </section>
        )}
      </div>
    </>
  );
}

// ------------------------------------------------------------------------------------ Layout

type TabProps = { book: Book; trip: TripDetail; ctx: EditorContext; pageIndex: number };

/** Ist das Bild (`<entryId>/<name>`) in seinem Eintrag ausgeschlossen? */
function isExcludedIn(book: Book, key: string): boolean {
  const cut = key.indexOf('/');
  const state = book.entries[key.slice(0, cut)];
  return !!state && (state.excludedMedia.includes(key) || state.excludedMedia.includes(key.slice(cut + 1)));
}

/** Anzeigename eines Bildes: Beschreibung oder „Bild n“ (Position im Eintrag). */
function mediaLabel(trip: TripDetail, media: ReadonlyMap<string, MediaItem>, key: string): string {
  const desc = media.get(key)?.description.trim();
  if (desc) return desc;
  const entry = trip.entries.find((e) => key.startsWith(`${e.id}/`));
  const i = entry ? entry.media.findIndex((m) => `${entry.id}/${m.name}` === key) : -1;
  return `Bild ${i + 1}`;
}

const close = (a: number, b: number) => Math.abs(a - b) < 0.05;

function isCurrent(book: Book, pageIndex: number, alt: PageAlternative) {
  const frames = book.pages[pageIndex]?.frames ?? {};
  return Object.entries(alt.frames).every(([id, f]) => {
    const c = frames[id];
    return !!c && close(c.x, f.x) && close(c.y, f.y) && close(c.w, f.w) && close(c.h, f.h);
  });
}

function LayoutTab({ book, trip, ctx, pageIndex, prefer }: TabProps & { prefer?: string | undefined }) {
  const page = book.pages[pageIndex]!;
  const media = useEditor((s) => s.media);
  const alts = useMemo(
    () => pageAlternatives(book, trip, page.id, { ...ctx.layout, limit: 8 }),
    // Alternativen hängen von dieser Seite und dem Buch-Kontext ab, nicht von anderen Seiten.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, pageIndex, book.media, book.entries, ctx, trip],
  );
  // Ein Bild weniger: hängt auch von der nächsten Bildseite ab (passt das Bild dorthin?).
  const fewer = useMemo(
    () => fewerImagesOption(book, trip, page.id, { ...ctx.layout, ...(prefer ? { prefer } : {}) }),
    [book, trip, page.id, ctx, prefer],
  );
  const format = getFormat(book.formatId);
  if (alts.length === 0) {
    return (
      <p className="hint">
        <b>Feste Seite.</b> Für diese Seite gibt es keine Layout-Alternativen.{' '}
        {page.entryId ? 'Im Reiter „Eintrag“ lässt sich das Gewicht ändern.' : ''}
      </p>
    );
  }
  const others = pageSlots(book, pageIndex, new Map()).filter((g) => g.kind !== 'image');
  const names = altNames(alts);
  const fewerNames = fewer ? altNames(fewer.alternatives) : [];
  const targetPage = fewer?.target.kind === 'page' ? fewer.target.pageId : undefined;
  const targetIndex = targetPage ? book.pages.findIndex((p) => p.id === targetPage) : -1;
  return (
    <>
      <p className="hint">
        {alts.length === 1 ? (
          <>
            <b>Nur dieses Layout</b> passt zu den Bildern der Seite. Mehr Auswahl gibt es mit anderem Gewicht im Reiter
            „Eintrag“.
          </>
        ) : (
          <>
            <b>{alts.length} Alternativen</b> für diese Seite. Tippen wendet an, Rückgängig jederzeit.
          </>
        )}
      </p>
      <div className="carousel" data-testid="alternatives">
        {alts.map((alt, k) => {
          const on = isCurrent(book, pageIndex, alt);
          return (
            <button
              key={alt.signature}
              className={on ? 'alt on' : 'alt'}
              aria-pressed={on}
              onClick={() => run(chooseAlternative(page.id, alt, names[k]))}
            >
              <MiniPage format={format} alt={alt} others={others} />
              {names[k]}
              {on && <span className="now">aktuell</span>}
              {!on && alt.worstDpi < format.dpiWarn && <span className="now warn">{Math.round(alt.worstDpi)} dpi</span>}
            </button>
          );
        })}
      </div>
      {fewer && (
        <>
          <p className="hint fewer" data-testid="fewer-hint">
            <b>Ein Bild weniger · {fewer.count === 1 ? '1 Bild' : `${fewer.count} Bilder`}.</b> „
            {mediaLabel(trip, media, fewer.media)}“{' '}
            {fewer.target.kind === 'page'
              ? `rückt auf Seite ${targetIndex + 1}, die neu aufgeteilt wird.`
              : fewer.target.kind === 'new'
                ? 'kommt auf eine neue Bildseite direkt danach.'
                : 'fällt hier weg und bleibt auf seiner Eintragsseite.'}{' '}
            {prefer && prefer === fewer.media
              ? '(im Reiter „Bilder“ gewählt)'
              : 'Anderes Bild: im Reiter „Bilder“ einen Platz antippen.'}
          </p>
          <div className="carousel" data-testid="fewer-alternatives">
            {fewer.alternatives.map((alt, k) => (
              <button
                key={alt.signature}
                className="alt"
                onClick={() => run(dropImage(ctx, page.id, fewer, alt, fewerNames[k]))}
              >
                <MiniPage format={format} alt={alt} others={others} />
                {fewerNames[k]}
                {alt.worstDpi < format.dpiWarn && <span className="now warn">{Math.round(alt.worstDpi)} dpi</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function MiniPage({
  format,
  alt,
  others,
}: {
  format: ReturnType<typeof getFormat>;
  alt: PageAlternative;
  others: SlotGeom[];
}) {
  const size = 104;
  const k = size / format.trimMm.w;
  const colors = ['', 'p2', 'p3'];
  return (
    <span className="mini" style={{ height: format.trimMm.h * k }}>
      {others.map((g) => (
        <u
          key={g.slotId}
          className={g.kind === 'entryHeader' ? 'h' : undefined}
          style={trimRectPx(format, g.frame, k)}
        />
      ))}
      {Object.entries(alt.frames).map(([id, f], i) => (
        <b key={id} className={colors[i % 3]} style={trimRectPx(format, f, k)} />
      ))}
    </span>
  );
}

// ------------------------------------------------------------------------------------ Bilder

type ImagesProps = TabProps & {
  slots: SlotGeom[];
  picked: string | null;
  setPicked: (m: string | null) => void;
  selected: string | null;
  setSelected: (s: string | null) => void;
  onCrop: (slotId: string) => void;
};

function ImagesTab({
  book,
  trip,
  ctx,
  pageIndex,
  slots,
  picked,
  setPicked,
  selected,
  setSelected,
  onCrop,
}: ImagesProps) {
  const page = book.pages[pageIndex]!;
  const entry = page.entryId ? trip.entries.find((e) => e.id === page.entryId) : undefined;
  const state = entry ? book.entries[entry.id] : undefined;
  const media = useEditor((s) => s.media);

  // Wo liegt welches Bild? (erste Seite)
  const usedOn = useMemo(() => {
    const m = new Map<string, number>();
    book.pages.forEach((p, i) => {
      for (const s of Object.values(p.slots)) if (s.type === 'image' && !m.has(s.media)) m.set(s.media, i);
    });
    return m;
  }, [book.pages]);

  const onPage = new Set(slots.map((g) => g.media).filter((m): m is string => !!m));
  const keys = entry ? entry.media.map((m) => `${entry.id}/${m.name}`) : [...onPage];
  const isExcluded = (key: string) => !!state && isExcludedIn(book, key);
  const label = (key: string, i: number) => media.get(key)?.description.trim() || `Bild ${i + 1}`;

  const selGeom = selected ? slots.find((g) => g.slotId === selected) : undefined;
  const focus = picked ?? selGeom?.media ?? null;
  const focusLabel = focus ? label(focus, keys.indexOf(focus)) : '';
  const focusExcluded = !!focus && isExcluded(focus);

  // „Auf diese Seite holen“ für ein gewähltes Bild, das nicht auf dieser Seite liegt.
  const canPullHere = !!entry && (page.layoutId === 'auto-photos' || page.layoutId === 'auto-day');
  const pullTarget = canPullHere && picked && !onPage.has(picked) ? picked : null;
  const pull = useMemo(
    () => (pullTarget ? pullImageCheck(book, trip, page.id, pullTarget, ctx.layout) : null),
    [book, trip, page.id, pullTarget, ctx],
  );

  const onPhoto = (key: string) => {
    if (selGeom && !picked && !isExcluded(key)) {
      run(placeImage(page.id, selGeom.slotId, key));
      return;
    }
    setPicked(picked === key ? null : key);
  };

  let hint: ReactNode;
  if (picked && focusExcluded) {
    hint = (
      <>
        <b>„{focusLabel}“ ist ausgeschlossen.</b>{' '}
        {canPullHere ? '„Auf diese Seite holen“ nimmt es nur hier wieder auf, ' : ''}„Wiederherstellen“ setzt den ganzen
        Eintrag neu.
      </>
    );
  } else if (picked) {
    hint = (
      <>
        <b>„{focusLabel}“ gewählt.</b> Tippe auf einen Platz in der Seite, um es einzusetzen oder zu tauschen
        {pull?.ok ? ' – oder hole es mit einem Platz mehr auf diese Seite.' : '.'}
      </>
    );
  } else if (selGeom) {
    hint = (
      <>
        <b>Platz gewählt.</b> Tippe ein Bild, um es hierher zu legen – oder ändere den Ausschnitt.
      </>
    );
  } else {
    hint = <>Tippe ein Bild und dann einen Platz in der Seite. Ein Platz allein öffnet Ausschnitt und Entfernen.</>;
  }

  return (
    <>
      <p className="hint">{hint}</p>
      <div className="strip" data-testid="photos">
        {keys.map((key, i) => {
          const where = usedOn.get(key);
          const excluded = isExcluded(key);
          const cls = ['photo', onPage.has(key) && 'here', picked === key && 'picked', excluded && 'removed']
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={key}
              className={cls}
              aria-pressed={picked === key}
              data-media={key}
              onClick={() => onPhoto(key)}
            >
              <span className="pic">
                <img src={thumbUrl(trip.id, key, 160)} alt="" loading="lazy" decoding="async" />
                {excluded ? (
                  <span className="mark restore" title="Wiederherstellen">
                    <svg viewBox="0 0 24 24">
                      <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
                      <path d="M4.5 4v4h4" />
                    </svg>
                  </span>
                ) : onPage.has(key) ? (
                  <span className="mark">
                    <svg viewBox="0 0 24 24">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  </span>
                ) : where !== undefined ? (
                  <span className="mark pageref">S. {where + 1}</span>
                ) : null}
              </span>
              <span className="photolabel">
                {state?.heroMedia === key ? '★ ' : ''}
                {label(key, i)}
              </span>
            </button>
          );
        })}
      </div>
      <div className="actions">
        <button className="btn ghost" disabled={!selGeom?.media} onClick={() => selGeom && onCrop(selGeom.slotId)}>
          <Icon name="crop" small /> Ausschnitt
        </button>
        {entry && (
          <button
            className="btn ghost"
            disabled={!focus || state?.heroMedia === focus}
            onClick={() => focus && run(setHero(ctx, entry.id, focus))}
          >
            <Icon name="star" small /> Hauptbild
          </button>
        )}
        {entry && focusExcluded && (
          <button
            className="btn ghost"
            onClick={() => {
              if (!focus) return;
              run(includeMedia(ctx, entry.id, focus));
              setPicked(null);
            }}
          >
            <Icon name="restore" small /> Wiederherstellen
          </button>
        )}
        {entry && !focusExcluded && (
          <button
            className="btn ghost"
            disabled={!focus}
            onClick={() => {
              if (!focus) return;
              run(excludeMedia(ctx, entry.id, focus));
              setPicked(null);
              setSelected(null);
            }}
          >
            <Icon name="trash" small /> Entfernen
          </button>
        )}
      </div>
      {pullTarget && pull && (
        <div className="actions">
          <button
            className="btn primary"
            data-testid="pull-image"
            disabled={!pull.ok}
            onClick={() => {
              if (!pull.ok) return;
              run(pullImage(ctx, page.id, pullTarget));
              setPicked(null);
            }}
          >
            <Icon name="plus" small /> Auf diese Seite holen
          </button>
        </div>
      )}
      {pull && !pull.ok && <p className="hint pullhint">{pull.reason}</p>}
    </>
  );
}

// ------------------------------------------------------------------------------------ Eintrag

function EntryTab({ book, trip, ctx, pageIndex }: TabProps) {
  const page = book.pages[pageIndex]!;
  const entry = page.entryId ? trip.entries.find((e) => e.id === page.entryId) : undefined;
  const state = entry ? book.entries[entry.id] : undefined;
  if (!entry || !state) return <p className="hint">Diese Seite gehört zu keinem Eintrag.</p>;
  const weights: EntryWeight[] = ['compact', 'normal', 'generous'];
  return (
    <div className="form">
      <div className="row">
        <span className="grow">Im Buch</span>
        <button
          className={state.included ? 'switch' : 'switch off'}
          role="switch"
          aria-checked={state.included}
          aria-label="Eintrag im Buch"
          onClick={() => run(setIncluded(ctx, entry.id, !state.included))}
        >
          <i />
        </button>
        <span className="grow" style={{ textAlign: 'right' }}>
          Geprüft
        </span>
        <button
          className={state.reviewed ? 'check on' : 'check'}
          role="checkbox"
          aria-checked={state.reviewed}
          aria-label="Eintrag geprüft"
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
      </div>
      <div className="field">
        <span>Gewicht</span>
        <div className="segmented wide" role="radiogroup" aria-label="Gewicht">
          {weights.map((w) => (
            <button
              key={w}
              role="radio"
              aria-checked={state.weight === w}
              className={state.weight === w ? 'on' : undefined}
              onClick={() => run(setWeight(ctx, entry.id, w))}
            >
              {WEIGHT_LABELS[w]}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        <span>Titel</span>
        <input
          key={state.titleOverride ?? ''}
          defaultValue={state.titleOverride ?? entry.title}
          enterKeyHint="done"
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={(e) => {
            const v = e.currentTarget.value.trim();
            const next = !v || v === entry.title ? undefined : v;
            if (next !== state.titleOverride) run(setTitleOverride(entry.id, next));
          }}
        />
      </label>
      <TextEditor
        key={state.textOverrideMd ?? '\u0000'}
        ctx={ctx}
        entryId={entry.id}
        original={entry.textMd}
        override={state.textOverrideMd}
      />
    </div>
  );
}

function TextEditor({
  ctx,
  entryId,
  original,
  override,
}: {
  ctx: EditorContext;
  entryId: string;
  original: string;
  override: string | undefined;
}) {
  const [value, setValue] = useState(override ?? original);
  const changed = value !== (override ?? original);
  return (
    <label className="field">
      <span>Text {override !== undefined && <em className="badge">angepasst</em>}</span>
      <textarea rows={6} value={value} onChange={(e) => setValue(e.currentTarget.value)} />
      <div className="actions">
        {override !== undefined && (
          <button
            type="button"
            className="btn ghost small"
            onClick={() => run(setTextOverride(ctx, entryId, undefined))}
          >
            <Icon name="restore" small /> Original
          </button>
        )}
        <button
          type="button"
          className="btn primary small"
          disabled={!changed}
          onClick={() => run(setTextOverride(ctx, entryId, value === original ? undefined : value))}
        >
          Text übernehmen
        </button>
      </div>
    </label>
  );
}

// ------------------------------------------------------------------------------------ Seite

function PageTab({ book, ctx, pageIndex }: Omit<TabProps, 'trip'>) {
  const page = book.pages[pageIndex]!;
  const fixed = isFixedPage(page);
  const format = getFormat(book.formatId);
  const issues = pageCountIssues(format, book.pages.length, book.paper);
  const last = book.pages.length - 1;
  const remove = () => {
    const neighbor = book.pages[pageIndex + 1] ?? book.pages[pageIndex - 1];
    if (!run(deletePage(page.id))) return;
    const next = editorStore.getState().book!;
    const target =
      next.pages.find((p) => p.id === neighbor?.id) ?? next.pages[Math.min(pageIndex, next.pages.length - 1)];
    if (target) navigate(paths.page(book.id, target.id), { replace: true });
  };
  return (
    <>
      <p className="hint">
        <b>
          Seite {pageIndex + 1} ({pageSide(pageIndex) === 'left' ? 'links' : 'rechts'})
        </b>{' '}
        · {book.pages.length} Seiten
        {issues.includes('too-many') ? ' – zu viele für dieses Papier' : ''}. Füllseiten vor dem Schluss gleichen die
        Seitenzahl automatisch aus.
      </p>
      <div className="grid2">
        <button className="btn ghost" onClick={() => run(addPage(ctx, page.id, 'image'))}>
          <Icon name="image" small /> Bildseite danach
        </button>
        <button className="btn ghost" onClick={() => run(addPage(ctx, page.id, 'blank'))}>
          <Icon name="plus" small /> Leerseite danach
        </button>
        <button className="btn ghost" disabled={fixed || pageIndex <= 1} onClick={() => run(shiftPage(page.id, -1))}>
          <Icon name="back" small /> Nach vorn
        </button>
        <button
          className="btn ghost"
          disabled={fixed || pageIndex >= last - 1}
          onClick={() => run(shiftPage(page.id, 1))}
        >
          Nach hinten <Icon name="next" small />
        </button>
        <button className="btn ghost danger" disabled={fixed} onClick={remove}>
          <Icon name="trash" small /> Seite löschen
        </button>
      </div>
      {fixed && <p className="hint">Titel- und Schlussseite bleiben an ihrem Platz.</p>}
    </>
  );
}

// ------------------------------------------------------------------------------------ Ausschnitt

function cropStateOf(book: Book, geom: SlotGeom): CropState | null {
  const item = geom.media ? editorStore.getState().media.get(geom.media) : undefined;
  if (!item || !geom.media) return null;
  return {
    frame: { w: geom.fitFrame.w, h: geom.fitFrame.h },
    image: { width: item.width, height: item.height },
    focal: book.media[geom.media]?.focal ?? item.focal,
    zoom: geom.zoom ?? 1,
    offset: geom.offset ?? { x: 0, y: 0 },
  };
}

/** Gestenfläche über der Bühne: Ziehen verschiebt, zwei Finger (oder Mausrad) zoomen. */
function CropGestures({
  book,
  pageIndex,
  geom,
  pxPerMm,
}: {
  book: Book;
  pageIndex: number;
  geom: SlotGeom;
  pxPerMm: number;
}) {
  const page = book.pages[pageIndex]!;
  const start = useRef<CropState | null>(null);
  const apply = (s: CropState) => run(setCrop(page.id, geom.slotId, s.zoom, s.offset), { toast: false });
  const end = () => {
    const changed = start.current !== null;
    start.current = null;
    const st = editorStore.getState();
    st.endGesture();
    if (changed) st.showToast('Ausschnitt geändert', true);
  };
  const bind = useGesture(
    {
      onDragStart: () => {
        start.current = cropStateOf(editorStore.getState().book!, geom);
      },
      onDrag: ({ movement: [mx, my], pinching, cancel }) => {
        if (pinching) return cancel();
        if (start.current) apply(panCrop(start.current, mx / pxPerMm, my / pxPerMm));
      },
      onDragEnd: end,
      onPinchStart: () => {
        start.current = cropStateOf(editorStore.getState().book!, geom);
      },
      onPinch: ({ offset: [scale] }) => {
        if (start.current) apply(zoomCrop(start.current, scale));
      },
      onPinchEnd: end,
      onWheel: ({ delta: [, dy], event }) => {
        event.preventDefault();
        const s = cropStateOf(editorStore.getState().book!, geom);
        if (s) apply(zoomCrop(s, s.zoom * Math.exp(-dy / 400)));
      },
      onWheelEnd: end,
    },
    {
      drag: { filterTaps: true, pointer: { touch: true } },
      pinch: { scaleBounds: { min: 1, max: MAX_ZOOM }, from: () => [geom.zoom ?? 1, 0] },
      wheel: { eventOptions: { passive: false } },
    },
  );
  return <div className="cropsurface" {...bind()} aria-label="Ausschnitt: ziehen verschiebt, zwei Finger zoomen" />;
}

function CropPanel({ book, pageId, geom, onDone }: { book: Book; pageId: string; geom: SlotGeom; onDone: () => void }) {
  const s = cropStateOf(book, geom);
  const format = getFormat(book.formatId);
  if (!s || !geom.media) return null;
  const dpi = Math.round(cropDpi(s));
  const level = dpi < format.dpiBad ? 'bad' : dpi < format.dpiWarn ? 'warn' : 'ok';
  const caption = book.media[geom.media]?.caption ?? '';
  const mediaKey = geom.media;
  const zoomTo = (z: number) => {
    const next = zoomCrop(s, z);
    run(setCrop(pageId, geom.slotId, next.zoom, next.offset), { toast: false });
  };
  return (
    <section className="sheet-ui" aria-label="Ausschnitt">
      <div className="handle" />
      <div className="sheet-body">
        <p className="hint">
          <b>Ausschnitt.</b> Ziehen verschiebt das Bild, zwei Finger zoomen.
        </p>
        <div className="croprow">
          <span className={`dpi ${level}`} data-testid="crop-dpi">
            {dpi} dpi
          </span>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={s.zoom}
            aria-label="Zoom"
            onChange={(e) => zoomTo(Number(e.currentTarget.value))}
            onPointerUp={() => editorStore.getState().endGesture()}
            onKeyUp={() => editorStore.getState().endGesture()}
          />
          <span className="zoomval">{s.zoom.toFixed(1)}×</span>
        </div>
        <label className="field">
          <span>Bildunterschrift</span>
          <input
            key={caption}
            defaultValue={caption}
            placeholder="optional"
            enterKeyHint="done"
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => {
              if (e.currentTarget.value.trim() !== caption) run(setCaption(mediaKey, e.currentTarget.value));
            }}
          />
        </label>
        <div className="actions">
          <button
            className="btn ghost"
            onClick={() => run(setFocal(mediaKey, cropCenter(s), { pageId, slotId: geom.slotId }))}
          >
            <Icon name="focus" small /> Fokus hier setzen
          </button>
          <button className="btn ghost" onClick={() => run(setCrop(pageId, geom.slotId, 1, { x: 0, y: 0 }))}>
            <Icon name="restore" small /> Zurücksetzen
          </button>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={onDone} data-testid="crop-done">
            Fertig
          </button>
        </div>
      </div>
    </section>
  );
}
