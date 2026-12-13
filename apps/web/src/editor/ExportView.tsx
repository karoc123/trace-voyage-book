// Export (PLAN.md 6.6): erst speichern, dann Export-Job starten, Fortschritt pollen, PDF laden.
// Innenteil und Umschlag sind zwei Dateien mit je eigenem Job; der Umschlag braucht die Maße aus dem
// Coverrechner. Davor steht der Preflight (Phase 7): alle Befunde mit Sprung zur Stelle; Fehler
// sperren den Export des betroffenen Teils, „bestätigen“-Befunde bis zur Bestätigung, Warnungen nie.
// Textüberlauf wird vorab gemessen: alle Seiten unsichtbar mit derselben Komponente wie im Druck.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  blocks,
  getFormat,
  preflight,
  resolveCover,
  type Book,
  type PreflightItem,
  type PreflightTarget,
} from '@tvb/core';
import { BookPage, type RenderContext } from '@tvb/render';
import { api, type ExportJob } from '../api.ts';
import { navigate, paths } from '../router.tsx';
import { Icon } from './icons.tsx';
import { useScreenContext } from './PageView.tsx';
import { AppBar, BottomNav, SaveBanner, SaveLabel, Toast } from './Shell.tsx';
import { editorStore, useEditor } from './useEditor.ts';

/** Bestätigte Befunde je Buch (bleiben beim Wechsel der Ansicht erhalten). */
const confirmations = new Map<string, Set<string>>();

/** 1×1-Pixel als Bildquelle für die Messung (Bilder beeinflussen den Textumbruch nicht). */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';

/**
 * Misst überlaufenden Text vorab: rendert alle Seiten unsichtbar im Druckmodus und prüft `.tvb-text`
 * wie die Druckseite (`scrollHeight > clientHeight`). Ergebnis: 1-basierte Seitennummern.
 */
function TextOverflowProbe({
  book,
  ctx,
  onResult,
}: {
  book: Book;
  ctx: RenderContext;
  onResult: (pages: number[]) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const format = getFormat(book.formatId);
  const probeCtx = useMemo<RenderContext>(() => ({ ...ctx, imageUrl: () => BLANK }), [ctx]);
  useEffect(() => {
    let stop = false;
    const t = setTimeout(() => {
      void document.fonts.ready.then(() => {
        if (stop || !ref.current) return;
        const pages = new Set<number>();
        ref.current.querySelectorAll<HTMLElement>('.tvb-text').forEach((el) => {
          if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) {
            const n = Number(el.closest<HTMLElement>('[data-probe-page]')?.dataset.probePage);
            if (Number.isFinite(n)) pages.add(n);
          }
        });
        onResult([...pages].sort((a, b) => a - b));
      });
    }, 250);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [book, onResult]);
  return (
    <div className="probe" ref={ref} aria-hidden="true">
      {book.pages.map((page, i) => (
        <div key={page.id} data-probe-page={i + 1}>
          <BookPage book={book} page={page} pageIndex={i} format={format} mode="print" ctx={probeCtx} />
        </div>
      ))}
    </div>
  );
}

const LEVEL_LABEL: Record<PreflightItem['level'], string> = {
  error: 'Fehler',
  confirm: 'Bestätigen',
  warn: 'Hinweis',
};

function targetPath(book: Book, t: PreflightTarget | undefined): string | null {
  if (!t) return null;
  switch (t.kind) {
    case 'page': {
      const page = book.pages[t.pageIndex];
      return page ? paths.page(book.id, page.id) : null;
    }
    case 'cover':
      return paths.cover(book.id);
    case 'backups':
      return paths.backups(book.id);
    case 'overview':
      return paths.book(book.id);
  }
}

/** Liste aller Befunde; `confirm`-Befunde lassen sich bestätigen. */
function PreflightCard({
  book,
  items,
  measuring,
  confirmed,
  onConfirm,
}: {
  book: Book;
  items: PreflightItem[];
  measuring: boolean;
  confirmed: ReadonlySet<string>;
  onConfirm: (id: string, value: boolean) => void;
}) {
  const [all, setAll] = useState(false);
  const errors = items.filter((i) => i.level === 'error').length;
  const open = items.filter((i) => i.level === 'confirm' && !confirmed.has(i.id)).length;
  const LIMIT = 8;
  const shown = all ? items : items.slice(0, LIMIT);
  return (
    <div className="card preflight" data-testid="preflight">
      <h2>Druckprüfung</h2>
      {items.length === 0 ? (
        <p className="okline" data-testid="preflight-ok">
          <Icon name="check" small /> Keine Befunde{measuring ? ' (Textüberlauf wird noch gemessen …)' : '.'}
        </p>
      ) : (
        <p className="meta" data-testid="preflight-summary">
          {errors > 0 ? `${errors} ${errors === 1 ? 'Fehler sperrt' : 'Fehler sperren'} den Export` : 'Kein Fehler'}
          {open > 0 ? ` · ${open} zu bestätigen` : ''} · {items.length - errors - open} weitere
          {measuring ? ' · Textüberlauf wird gemessen …' : ''}
        </p>
      )}
      {items.length > 0 && (
        <ul className="pflist">
          {shown.map((item) => {
            const to = targetPath(book, item.target);
            return (
              <li key={item.id} className={`pf ${item.level}`} data-testid="preflight-item" data-code={item.code}>
                <span className="pflevel">{LEVEL_LABEL[item.level]}</span>
                <span className="pfmsg">{item.message}</span>
                <span className="pfact">
                  {item.level === 'confirm' && (
                    <label className="pfconfirm">
                      <input
                        type="checkbox"
                        checked={confirmed.has(item.id)}
                        onChange={(e) => onConfirm(item.id, e.currentTarget.checked)}
                        data-testid="preflight-confirm"
                      />{' '}
                      in Ordnung
                    </label>
                  )}
                  {to && (
                    <button className="btn ghost small" onClick={() => navigate(to)} data-testid="preflight-jump">
                      Ansehen
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {items.length > LIMIT && (
        <button className="btn ghost small" onClick={() => setAll(!all)}>
          {all ? 'Weniger zeigen' : `Alle ${items.length} zeigen`}
        </button>
      )}
    </div>
  );
}

const PHASES: Record<string, string> = {
  render: 'Seiten werden gesetzt',
  merge: 'PDF wird zusammengefügt',
  check: 'PDF wird geprüft',
};

/** Laufende/abgeschlossene Jobs je Buch – bleiben beim Wechsel der Ansicht erhalten. */
const jobs = new Map<string, ExportJob>();

/** Export-Job eines Teils (Innenteil oder Umschlag): starten, pollen, Zustand halten. */
function useExportJob(bookId: string, part: 'interior' | 'cover') {
  const key = part === 'cover' ? `${bookId}:cover` : bookId;
  const book = { id: bookId };
  const [job, setJob] = useState<ExportJob | null>(() => jobs.get(key) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const running = job && (job.state === 'queued' || job.state === 'running');
  const jobId = running ? job.id : null;

  useEffect(() => {
    if (!jobId) return;
    let stop = false;
    const tick = async () => {
      try {
        const next = await api.job(jobId);
        if (stop) return;
        jobs.set(key, next);
        setJob(next);
        if (next.state === 'queued' || next.state === 'running') setTimeout(() => void tick(), 700);
      } catch (err) {
        if (!stop) setError(err instanceof Error ? err.message : String(err));
      }
    };
    const t = setTimeout(() => void tick(), 400);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [jobId, key]);

  const start = async () => {
    setError(null);
    setStarting(true);
    try {
      const saved = await editorStore.getState().flush();
      if (!saved) {
        setError('Das Buch ist nicht gespeichert (Konflikt oder Fehler). Bitte zuerst klären.');
        return;
      }
      const next = await api.startExport(book.id, part);
      jobs.set(key, next);
      setJob(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  const p = job?.progress;
  const pct = job?.state === 'done' ? 100 : p && p.total > 0 ? Math.round((p.done / p.total) * 90) : 3;
  return { job, error, starting, running: !!running, start, p, pct };
}

function JobProgress({
  job,
  p,
  pct,
  testid,
}: {
  job: ExportJob;
  p: ExportJob['progress'] | undefined;
  pct: number;
  testid: string;
}) {
  const running = job.state === 'queued' || job.state === 'running';
  return running ? (
    <>
      <div className="joblabel">
        {p ? `${PHASES[p.phase] ?? p.phase} · ${p.done} von ${p.total}` : 'Export wartet …'}
      </div>
      <div className="bar" data-testid={testid}>
        <i style={{ width: `${pct}%` }} />
      </div>
    </>
  ) : null;
}

export function ExportView() {
  const book = useEditor((s) => s.book)!;
  const trip = useEditor((s) => s.trip)!;
  const media = useEditor((s) => s.media);
  const format = getFormat(book.formatId);
  const ctx = useScreenContext(book.id, trip, media, 1);
  const [overflow, setOverflow] = useState<{ book: Book; pages: number[] } | null>(null);
  const onOverflow = useMemo(() => (pages: number[]) => setOverflow({ book, pages }), [book]);
  const measured = overflow?.book === book ? overflow.pages : undefined;
  // Vom Server beim Zeichnen der Übersichtskarte gemeldet (Legende zu lang)
  const legendHidden = useEditor((s) => s.ctx?.layout.assets?.map?.legendHidden ?? 0);
  const items = useMemo(
    () =>
      preflight({
        book,
        trip,
        mapLegendHidden: legendHidden,
        ...(measured ? { textOverflowPages: measured } : {}),
      }),
    [book, trip, measured, legendHidden],
  );
  const [confirmed, setConfirmed] = useState<Set<string>>(() => confirmations.get(book.id) ?? new Set());
  const onConfirm = (id: string, value: boolean) => {
    const next = new Set(confirmed);
    if (value) next.add(id);
    else next.delete(id);
    confirmations.set(book.id, next);
    setConfirmed(next);
  };
  const interiorBlocked = blocks(items, 'interior', confirmed);
  const coverBlocked = blocks(items, 'cover', confirmed);
  const { job, error, starting, running, start, p, pct } = useExportJob(book.id, 'interior');

  return (
    <>
      <AppBar
        title="Export"
        subtitle={
          <>
            {book.title || 'Buch'} · <SaveLabel />
          </>
        }
        back={paths.book(book.id)}
      />
      <div className="scroll">
        <SaveBanner />
        <PreflightCard book={book} items={items} measuring={!measured} confirmed={confirmed} onConfirm={onConfirm} />
        <div className="card">
          <h2>Innenteil</h2>
          <p className="meta">
            {book.pages.length} Seiten · {format.label} ·{' '}
            {format.papers.find((x) => x.id === book.paper)?.label ?? book.paper}
          </p>
          {interiorBlocked && (
            <p className="warnline" data-testid="export-locked">
              <Icon name="warn" small /> Gesperrt, bis die Fehler der Druckprüfung behoben bzw. bestätigt sind.
            </p>
          )}
          <div className="actions">
            <button
              className={job?.state === 'done' ? 'btn ghost' : 'btn primary'}
              onClick={() => void start()}
              disabled={running || starting || interiorBlocked}
              data-testid="export-start"
            >
              <Icon name="export" small /> {job?.state === 'done' ? 'Neu exportieren' : 'PDF erzeugen'}
            </button>
          </div>
          {job && (
            <div className="job" data-testid="export-job" data-state={job.state} aria-live="polite">
              {running && (
                <>
                  <div className="joblabel">
                    {p ? `${PHASES[p.phase] ?? p.phase} · ${p.done} von ${p.total}` : 'Export wartet …'}
                  </div>
                  <div className="bar">
                    <i style={{ width: `${pct}%` }} />
                  </div>
                </>
              )}
              {job.state === 'failed' && (
                <p className="warnline">
                  <Icon name="warn" small /> Export fehlgeschlagen: {job.error}
                </p>
              )}
              {job.state === 'done' && (
                <>
                  <p className="okline">
                    <Icon name="check" small /> PDF fertig.
                  </p>
                  {(job.result?.textOverflowPages?.length ?? 0) > 0 && (
                    <p className="warnline">
                      <Icon name="warn" small /> Text läuft über auf Seite {job.result!.textOverflowPages!.join(', ')}.
                    </p>
                  )}
                  <a className="btn primary wide" href={api.exportUrl(book.id)} download data-testid="export-download">
                    <Icon name="download" small /> PDF herunterladen
                  </a>
                </>
              )}
            </div>
          )}
          {error && (
            <p className="warnline" role="alert">
              <Icon name="warn" small /> {error}
            </p>
          )}
        </div>
        <CoverCard blocked={coverBlocked} />
        <div className="card muted">
          <h2>Sicherungen</h2>
          <button className="btn ghost small" onClick={() => navigate(paths.backups(book.id))}>
            <Icon name="restore" small /> Sicherungen und Neu generieren
          </button>
        </div>
      </div>
      <div className="dock">
        <Toast />
        <BottomNav bookId={book.id} active="export" />
      </div>
      <TextOverflowProbe book={book} ctx={ctx} onResult={onOverflow} />
    </>
  );
}

/** Umschlag als eigene Datei (`cover.pdf`); gesperrt, solange die Maße nur geschätzt sind. */
function CoverCard({ blocked }: { blocked: boolean }) {
  const book = useEditor((s) => s.book)!;
  const trip = useEditor((s) => s.trip)!;
  const plan = useMemo(() => resolveCover(book, trip), [book, trip]);
  const { job, error, starting, running, start, p, pct } = useExportJob(book.id, 'cover');
  const d = plan.dims;
  const n = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 });
  const check = job?.result?.check;
  return (
    <div className="card" data-testid="cover-card">
      <h2>Umschlag</h2>
      <p className="meta">
        {n(d.totalWmm)} × {n(d.totalHmm)} mm · Rücken {n(d.spineMm)} mm{plan.estimated ? ' (Schätzung)' : ''}
      </p>
      {plan.estimated ? (
        <p className="warnline" data-testid="cover-locked">
          <Icon name="warn" small /> Maße aus dem Coverrechner fehlen – der Cover-Export ist gesperrt.
        </p>
      ) : (
        blocked && (
          <p className="warnline" data-testid="cover-blocked">
            <Icon name="warn" small /> Gesperrt, bis die Umschlag-Befunde der Druckprüfung erledigt sind.
          </p>
        )
      )}
      <div className="actions">
        {plan.estimated ? (
          <button className="btn primary" onClick={() => navigate(paths.cover(book.id))}>
            <Icon name="cover" small /> Maße eintragen
          </button>
        ) : (
          <button
            className={job?.state === 'done' ? 'btn ghost' : 'btn primary'}
            onClick={() => void start()}
            disabled={running || starting || blocked}
            data-testid="cover-export-start"
          >
            <Icon name="export" small /> {job?.state === 'done' ? 'Cover neu exportieren' : 'Cover-PDF erzeugen'}
          </button>
        )}
      </div>
      {job && (
        <div className="job" data-testid="cover-export-job" data-state={job.state} aria-live="polite">
          <JobProgress job={job} p={p} pct={pct} testid="cover-export-bar" />
          {job.state === 'failed' && (
            <p className="warnline">
              <Icon name="warn" small /> Cover-Export fehlgeschlagen: {job.error}
            </p>
          )}
          {job.state === 'done' && (
            <>
              {check?.ok ? (
                <p className="okline">
                  <Icon name="check" small /> Cover-PDF fertig und geprüft.
                </p>
              ) : (
                <p className="warnline">
                  <Icon name="warn" small /> Cover-PDF fertig, Prüfung: {check?.issues.join('; ')}
                </p>
              )}
              {/* Titelbild-dpi steht schon in der Druckprüfung – hier nicht noch einmal. */}
              {check?.warnings
                ?.filter((w) => !/Titelbild/.test(w))
                .map((w) => (
                  <p className="warnline" key={w}>
                    <Icon name="warn" small /> {w}
                  </p>
                ))}
              <a
                className="btn primary wide"
                href={api.exportUrl(book.id, 'cover.pdf')}
                download
                data-testid="cover-export-download"
              >
                <Icon name="download" small /> Cover herunterladen
              </a>
            </>
          )}
        </div>
      )}
      {error && (
        <p className="warnline" role="alert">
          <Icon name="warn" small /> {error}
        </p>
      )}
    </div>
  );
}
