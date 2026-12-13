// Sicherungen wiederherstellen und „Neu generieren“ (mit deutlicher Warnung). Beides ersetzt das
// Buch durch eine Server-Fassung; der Undo-Verlauf beginnt dann neu. Der Server legt vor dem
// Neu-Generieren und vor dem Wiederherstellen selbst eine Sicherung an.

import { useEffect, useState } from 'react';
import type { BackupInfo } from '@tvb/core';
import { api } from '../api.ts';
import { navigate, paths } from '../router.tsx';
import { Icon } from './icons.tsx';
import { AppBar, SaveBanner, Toast } from './Shell.tsx';
import { editorStore, useEditor } from './useEditor.ts';

const DATE = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

export function BackupsView() {
  const book = useEditor((s) => s.book)!;
  const trip = useEditor((s) => s.trip)!;
  const [list, setList] = useState<BackupInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const stale = book.generated.dataHash !== trip.dataHash;

  const load = () =>
    api
      .backups(book.id)
      .then((l) => setList([...l].sort((a, b) => b.createdAt.localeCompare(a.createdAt))))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const regenerate = () =>
    act(async () => {
      // Erst offene Änderungen sichern, damit sie in der Sicherung vor dem Neu-Generieren landen.
      await editorStore.getState().flush();
      const v = await api.regenerate(book.id);
      editorStore.getState().replace(v, 'Buch neu generiert – alte Fassung gesichert');
      navigate(paths.book(book.id));
    });

  const restore = (file: string) =>
    act(async () => {
      await editorStore.getState().flush();
      const v = await api.restore(book.id, file);
      editorStore.getState().replace(v, 'Sicherung wiederhergestellt');
      navigate(paths.book(book.id));
    });

  return (
    <>
      <AppBar title="Sicherungen" subtitle={book.title} back={paths.book(book.id)} />
      <div className="scroll">
        <SaveBanner />
        <div className={stale ? 'card warncard' : 'card'}>
          <h2>Neu generieren</h2>
          {stale && (
            <p>
              <b>Die Reise hat neue Daten</b> (Texte, Bilder oder Route wurden seit dem Erzeugen geändert).
            </p>
          )}
          <p>
            Rechnet das ganze Buch neu aus den Reisedaten. <b>Alle Anpassungen gehen verloren:</b> geprüft-Haken,
            Gewichte, Hauptbilder, ausgeschlossene Bilder, Texte, Ausschnitte, getauschte Bilder und eingefügte Seiten.
            Titel, Format, Farbe und Optionen bleiben. Vorher wird eine Sicherung angelegt.
          </p>
          {!confirm ? (
            <button className="btn ghost" disabled={busy} onClick={() => setConfirm(true)}>
              <Icon name="sync" small /> Neu generieren …
            </button>
          ) : (
            <div className="actions">
              <button className="btn ghost" disabled={busy} onClick={() => setConfirm(false)}>
                Abbrechen
              </button>
              <button className="btn primary danger" disabled={busy} onClick={() => void regenerate()}>
                Ja, alles neu
              </button>
            </div>
          )}
        </div>
        <div className="card">
          <h2>Sicherungen</h2>
          <p className="meta">
            Vor jedem Export, Neu-Generieren und Wiederherstellen legt der Server eine Kopie an (die letzten 10).
          </p>
          {list === null && !error && <p className="meta">Lade …</p>}
          {list?.length === 0 && <p className="meta">Noch keine Sicherungen.</p>}
          <ul className="list">
            {list?.map((b) => (
              <li key={b.file}>
                <span className="grow">
                  {DATE.format(new Date(b.createdAt))}
                  <small>{Math.round(b.size / 1024)} KB</small>
                </span>
                <button className="btn small ghost" disabled={busy} onClick={() => void restore(b.file)}>
                  <Icon name="restore" small /> Wiederherstellen
                </button>
              </li>
            ))}
          </ul>
          {error && (
            <p className="warnline" role="alert">
              <Icon name="warn" small /> {error}
            </p>
          )}
        </div>
      </div>
      <div className="dock">
        <Toast />
      </div>
    </>
  );
}
