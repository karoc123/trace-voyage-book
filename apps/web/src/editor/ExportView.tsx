// Export (PLAN.md 6.6): erst speichern, dann Export-Job starten, Fortschritt pollen, PDF laden.
// Die ausführliche Druckprüfung (Preflight) folgt in Phase 7 – hier nur ein Platzhalter.

import { useEffect, useMemo, useState } from 'react';
import { getFormat, pageCountIssues } from '@tvb/core';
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

export function ExportView() {
  const book = useEditor((s) => s.book)!;
  const media = useEditor((s) => s.media);
  const [job, setJob] = useState<ExportJob | null>(() => jobs.get(book.id) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const format = getFormat(book.formatId);
  const countIssues = pageCountIssues(format, book.pages.length, book.paper);
  const issues = useMemo(() => dpiIssues(book, media), [book, media]);
  const bad = issues.filter((i) => i.level === 'bad').length;

  const running = job && (job.state === 'queued' || job.state === 'running');
  const jobId = running ? job.id : null;

  useEffect(() => {
    if (!jobId) return;
    let stop = false;
    const tick = async () => {
      try {
        const next = await api.job(jobId);
        if (stop) return;
        jobs.set(book.id, next);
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
  }, [jobId, book.id]);

  const start = async () => {
    setError(null);
    setStarting(true);
    try {
      const saved = await editorStore.getState().flush();
      if (!saved) {
        setError('Das Buch ist nicht gespeichert (Konflikt oder Fehler). Bitte zuerst klären.');
        return;
      }
      const next = await api.startExport(book.id);
      jobs.set(book.id, next);
      setJob(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  const p = job?.progress;
  const pct = job?.state === 'done' ? 100 : p && p.total > 0 ? Math.round((p.done / p.total) * 90) : 3;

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
              disabled={!!running || starting}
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
        <div className="card muted">
          <h2>Umschlag</h2>
          <p>Das Cover-PDF folgt in Phase 6.</p>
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
