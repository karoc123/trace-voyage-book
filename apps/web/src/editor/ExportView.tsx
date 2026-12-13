// Export (PLAN.md 6.6): erst speichern, dann Export-Job starten, Fortschritt pollen, PDF laden.
// Innenteil und Umschlag sind zwei Dateien mit je eigenem Job; der Umschlag braucht die Maße aus dem
// Coverrechner. Die ausführliche Druckprüfung (Preflight) folgt in Phase 7 – hier nur ein Platzhalter.

import { useEffect, useMemo, useState } from 'react';
import { getFormat, pageCountIssues, resolveCover } from '@tvb/core';
import { api, type ExportJob } from '../api.ts';
import { navigate, paths } from '../router.tsx';
import { Icon } from './icons.tsx';
import { dpiIssues } from './overview.ts';
import { AppBar, BottomNav, SaveBanner, SaveLabel, Toast } from './Shell.tsx';
import { editorStore, useEditor } from './useEditor.ts';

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
  const media = useEditor((s) => s.media);
  const format = getFormat(book.formatId);
  const countIssues = pageCountIssues(format, book.pages.length, book.paper);
  const issues = useMemo(() => dpiIssues(book, media), [book, media]);
  const bad = issues.filter((i) => i.level === 'bad').length;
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
        <div className="card">
          <h2>Innenteil</h2>
          <p className="meta">
            {book.pages.length} Seiten · {format.label} ·{' '}
            {format.papers.find((x) => x.id === book.paper)?.label ?? book.paper}
          </p>
          {countIssues.length > 0 && (
            <p className="warnline">
              <Icon name="warn" small />{' '}
              {countIssues.includes('too-many')
                ? 'Mehr Seiten, als dieses Papier erlaubt.'
                : `Seitenzahl passt nicht (mind. ${format.minPages}, Vielfaches von ${format.pageMultiple}).`}
            </p>
          )}
          {bad > 0 && (
            <p className="warnline">
              <Icon name="warn" small /> {bad} {bad === 1 ? 'Bild liegt' : 'Bilder liegen'} unter {format.dpiBad} dpi.
            </p>
          )}
          <div className="actions">
            <button
              className={job?.state === 'done' ? 'btn ghost' : 'btn primary'}
              onClick={() => void start()}
              disabled={running || starting}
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
        <div className="card muted">
          <h2>Druckprüfung</h2>
          <p>
            Die ausführliche Prüfung (Seitenzahl, Beschnitt, Sperrzonen, Bildauflösung je Seite) kommt in Phase 7. Bis
            dahin prüft der Export die PDF-Seitenboxen und meldet überlaufenden Text.
          </p>
        </div>
        <CoverCard />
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
    </>
  );
}

/** Umschlag als eigene Datei (`cover.pdf`); gesperrt, solange die Maße nur geschätzt sind. */
function CoverCard() {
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
        plan.front.dpiLevel &&
        plan.front.dpiLevel !== 'ok' && (
          <p className="warnline">
            <Icon name="warn" small /> Titelbild nur {Math.round(plan.front.dpi ?? 0)} dpi.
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
            disabled={running || starting}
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
              {check?.warnings?.map((w) => (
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
