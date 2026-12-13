// Start (PLAN.md 6.1): Bücher und Reisen; „Neues Buch“ führt durch Reise → Format → Optionen und
// öffnet dann den Vorschlag des Auto-Layouts. Gelöschte Bücher liegen unter „Zuletzt gelöscht“
// und lassen sich dort zurückholen oder endgültig entfernen.

import { useEffect, useState, type CSSProperties } from 'react';
import {
  DEFAULT_PAPER,
  FORMAT_IDS,
  getFormat,
  type BookSummary,
  type FormatId,
  type TrashEntry,
  type TripSummary,
} from '@tvb/core';
import { ACCENT_PRESETS, DEFAULT_ACCENT } from '@tvb/render';
import { api, mediaUrl } from '../api.ts';
import { navigate, paths } from '../router.tsx';
import { Icon } from './icons.tsx';
import { AppBar, ConfirmSheet } from './Shell.tsx';

type Load<T> = { state: 'loading' } | { state: 'error'; error: string } | { state: 'ok'; data: T };

function useLoad<T>(fn: () => Promise<T>, key: string): Load<T> {
  const [value, setValue] = useState<{ key: string; v: Load<T> } | null>(null);
  useEffect(() => {
    let stop = false;
    fn()
      .then((data) => !stop && setValue({ key, v: { state: 'ok', data } }))
      .catch((err: unknown) => !stop && setValue({ key, v: { state: 'error', error: String(err) } }));
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return value?.key === key ? value.v : { state: 'loading' };
}

const DATE = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
const dateRange = (a?: string, b?: string) => {
  const f = (s: string) => s.split('-').reverse().join('.');
  if (!a) return '';
  return b && b !== a ? `${f(a)} – ${f(b)}` : f(a);
};

const accentStyle = { '--tvb-accent': DEFAULT_ACCENT } as CSSProperties;

export function StartView() {
  const [generation, setGeneration] = useState(0);
  const books = useLoad(api.books, `books-${generation}`);
  const trips = useLoad(api.trips, 'trips');
  const tripTitle = (id: string) => (trips.state === 'ok' ? trips.data.find((t) => t.id === id)?.title : undefined);
  const bookName = (b: BookSummary) => b.title || tripTitle(b.tripId) || b.id;
  const [doomed, setDoomed] = useState<BookSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const trash = useLoad(api.trash, `trash-${generation}`);
  const [trashOpen, setTrashOpen] = useState(false);
  const [purging, setPurging] = useState<TrashEntry | null>(null);
  const [trashBusy, setTrashBusy] = useState<string | null>(null);
  const [trashError, setTrashError] = useState<string | null>(null);
  const trashName = (t: TrashEntry) => t.title || tripTitle(t.tripId) || t.id;
  const trashAction = async (t: TrashEntry, action: 'restore' | 'purge') => {
    setTrashBusy(t.trashId);
    setTrashError(null);
    try {
      if (action === 'restore') await api.restoreTrash(t.trashId);
      else await api.purgeTrash(t.trashId);
      setPurging(null);
      setGeneration((g) => g + 1);
    } catch (err) {
      const verb = action === 'restore' ? 'wiederhergestellt' : 'gelöscht';
      setTrashError(`„${trashName(t)}“ konnte nicht ${verb} werden: ${String(err)}`);
      setGeneration((g) => g + 1);
    } finally {
      setTrashBusy(null);
    }
  };
  const remove = async (b: BookSummary) => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteBook(b.id);
      setDoomed(null);
      setGeneration((g) => g + 1);
    } catch (err) {
      setDeleteError(`„${bookName(b)}“ konnte nicht gelöscht werden: ${String(err)}`);
    } finally {
      setDeleting(false);
    }
  };
  return (
    <div className="app" style={accentStyle}>
      <AppBar title="TraceVoyage Book" subtitle="Fotobücher aus deinen Reisen" />
      <div className="scroll" data-testid="start">
        <h2 className="sectiontitle">Bücher</h2>
        {books.state === 'loading' && <p className="empty">Lade Bücher …</p>}
        {books.state === 'error' && <p className="empty">Bücher konnten nicht geladen werden.</p>}
        {books.state === 'ok' && books.data.length === 0 && (
          <p className="empty">Noch kein Buch. Wähle unten eine Reise und lege eines an.</p>
        )}
        {books.state === 'ok' && books.data.length > 0 && (
          <ul className="list cards">
            {[...books.data]
              .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
              .map((b: BookSummary) => (
                <li key={b.id} className="bookrow">
                  <a
                    className="rowlink"
                    href={paths.book(b.id)}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(paths.book(b.id));
                    }}
                  >
                    <Icon name="book" />
                    <span className="grow">
                      <b>{bookName(b)}</b>
                      <small>
                        {b.pageCount} Seiten · {getFormat(b.formatId).label} · {DATE.format(new Date(b.updatedAt))}
                      </small>
                    </span>
                    <Icon name="next" small />
                  </a>
                  <button
                    className="iconbtn dim"
                    aria-label={`„${bookName(b)}“ löschen`}
                    title="Löschen"
                    data-testid="book-delete"
                    onClick={() => {
                      setDeleteError(null);
                      setDoomed(b);
                    }}
                  >
                    <Icon name="trash" />
                  </button>
                </li>
              ))}
          </ul>
        )}
        {trash.state === 'ok' && trash.data.length > 0 && (
          <section className="trash" data-testid="trash">
            <button
              className="sectiontitle disclosure"
              aria-expanded={trashOpen}
              aria-controls="trash-list"
              onClick={() => setTrashOpen((o) => !o)}
            >
              <span>Zuletzt gelöscht ({trash.data.length})</span>
              <Icon name="next" small />
            </button>
            {trashOpen && (
              <ul className="list cards" id="trash-list">
                {trash.data.map((t) => (
                  <li key={t.trashId} className="bookrow trashrow">
                    <span className="grow">
                      <b>{trashName(t)}</b>
                      <small>
                        {t.pageCount} Seiten · gelöscht {DATE.format(new Date(t.deletedAt))}
                      </small>
                    </span>
                    <button
                      className="btn small"
                      disabled={trashBusy !== null}
                      onClick={() => void trashAction(t, 'restore')}
                    >
                      <Icon name="restore" small /> Wiederherstellen
                    </button>
                    <button
                      className="iconbtn dim"
                      aria-label="Endgültig löschen"
                      title="Endgültig löschen"
                      disabled={trashBusy !== null}
                      onClick={() => {
                        setTrashError(null);
                        setPurging(t);
                      }}
                    >
                      <Icon name="trash" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {trashError && !purging && (
              <p className="warnline card" role="alert">
                <Icon name="warn" small /> {trashError}
              </p>
            )}
          </section>
        )}
        <h2 className="sectiontitle">Reisen</h2>
        {trips.state === 'loading' && <p className="empty">Lade Reisen …</p>}
        {trips.state === 'error' && <p className="empty">Reisen konnten nicht geladen werden.</p>}
        {trips.state === 'ok' && trips.data.length === 0 && <p className="empty">Keine Reisen im Data-Repo.</p>}
        {trips.state === 'ok' && (
          <ul className="list cards">
            {trips.data.map((t) => (
              <li key={t.id} className="tripcard">
                {t.titleImage ? (
                  <img src={mediaUrl(t.id, null, t.titleImage, 320)} alt="" loading="lazy" decoding="async" />
                ) : (
                  <span className="imgph" />
                )}
                <span className="grow">
                  <b>{t.title}</b>
                  <small>
                    {[dateRange(t.startDate, t.endDate), `${t.entryCount} Einträge`, `${t.imageCount} Bilder`]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                <button className="btn small primary" onClick={() => navigate(paths.newBook(t.id))}>
                  <Icon name="plus" small /> Buch
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {doomed && (
        <ConfirmSheet
          title="Buch löschen?"
          okLabel={deleting ? 'Lösche …' : 'Löschen'}
          danger
          busy={deleting}
          onOk={() => void remove(doomed)}
          onCancel={() => !deleting && setDoomed(null)}
          testId="book-delete"
        >
          <b>„{bookName(doomed)}“</b> mit {doomed.pageCount} Seiten wird gelöscht. Die Reise selbst bleibt erhalten;
          unter „Zuletzt gelöscht“ lässt sich das Buch wiederherstellen.
          {deleteError && (
            <>
              <br />
              <span className="error" role="alert">
                {deleteError}
              </span>
            </>
          )}
        </ConfirmSheet>
      )}
      {purging && (
        <ConfirmSheet
          title="Endgültig löschen?"
          okLabel={trashBusy ? 'Lösche …' : 'Endgültig löschen'}
          danger
          busy={trashBusy !== null}
          onOk={() => void trashAction(purging, 'purge')}
          onCancel={() => trashBusy === null && setPurging(null)}
          testId="trash-purge"
        >
          <b>„{trashName(purging)}“</b> mit {purging.pageCount} Seiten wird samt Sicherungen und Exporten entfernt. Das
          lässt sich nicht rückgängig machen.
          {trashError && (
            <>
              <br />
              <span className="error" role="alert">
                {trashError}
              </span>
            </>
          )}
        </ConfirmSheet>
      )}
    </div>
  );
}

export function NewBookView({ tripId }: { tripId: string | null }) {
  const trips = useLoad(api.trips, 'trips');
  const [trip, setTrip] = useState<string | null>(tripId);
  const [formatId, setFormatId] = useState<FormatId>('epubli-quadrat-205');
  const [paper, setPaper] = useState<string>(DEFAULT_PAPER[formatId]);
  const [title, setTitle] = useState('');
  const [accent, setAccent] = useState<string>(DEFAULT_ACCENT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen: TripSummary | undefined = trips.state === 'ok' ? trips.data.find((t) => t.id === trip) : undefined;
  const format = getFormat(formatId);

  const create = async () => {
    if (!trip) return;
    setBusy(true);
    setError(null);
    try {
      const book = await api.createBook({
        tripId: trip,
        formatId,
        paper,
        accent,
        ...(title.trim() ? { title: title.trim() } : {}),
      });
      navigate(paths.book(book.id), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <div className="app" style={{ '--tvb-accent': accent } as CSSProperties}>
      <AppBar title="Neues Buch" subtitle={chosen?.title ?? 'Reise wählen'} back={paths.home} />
      <div className="scroll" data-testid="new-book">
        <div className="card">
          <h2>1 · Reise</h2>
          {trips.state === 'loading' && <p className="meta">Lade Reisen …</p>}
          {trips.state === 'ok' && (
            <div className="choices">
              {trips.data.map((t) => (
                <button
                  key={t.id}
                  className={trip === t.id ? 'choice on' : 'choice'}
                  aria-pressed={trip === t.id}
                  onClick={() => setTrip(t.id)}
                >
                  <b>{t.title}</b>
                  <small>
                    {dateRange(t.startDate, t.endDate)} · {t.entryCount} Einträge
                  </small>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="card">
          <h2>2 · Format</h2>
          <div className="choices">
            {FORMAT_IDS.map((id) => {
              const f = getFormat(id);
              return (
                <button
                  key={id}
                  className={formatId === id ? 'choice on' : 'choice'}
                  aria-pressed={formatId === id}
                  onClick={() => {
                    setFormatId(id);
                    setPaper(DEFAULT_PAPER[id]);
                  }}
                >
                  <b>{f.label}</b>
                  <small>
                    epubli · {f.minPages}–{f.maxPages} Seiten
                  </small>
                </button>
              );
            })}
          </div>
          <label className="field">
            <span>Papier</span>
            <select value={paper} onChange={(e) => setPaper(e.currentTarget.value)}>
              {format.papers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="card">
          <h2>3 · Optionen</h2>
          <label className="field">
            <span>Titel</span>
            <input
              value={title}
              placeholder={chosen?.title ?? 'Titel der Reise'}
              onChange={(e) => setTitle(e.currentTarget.value)}
            />
          </label>
          <div className="field">
            <span>Akzentfarbe</span>
            <div className="swatches" role="radiogroup" aria-label="Akzentfarbe">
              {ACCENT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  role="radio"
                  aria-checked={accent === p.hex}
                  aria-label={p.label}
                  className={accent === p.hex ? 'swatch on' : 'swatch'}
                  style={{ background: p.hex }}
                  onClick={() => setAccent(p.hex)}
                />
              ))}
            </div>
          </div>
        </div>
        {error && (
          <p className="warnline card" role="alert">
            <Icon name="warn" small /> {error}
          </p>
        )}
        <div className="sticky-actions">
          <button
            className="btn primary wide"
            disabled={!trip || busy}
            onClick={() => void create()}
            data-testid="create-book"
          >
            {busy ? 'Vorschlag wird berechnet …' : 'Vorschlag erstellen und öffnen'}
          </button>
        </div>
      </div>
    </div>
  );
}
