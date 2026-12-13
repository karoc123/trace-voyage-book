// Buchoptionen (PLAN.md 6, Phase 5): Titel- und Schlussseite, Übersichtskarte, Ortsmarken, Kartenstil und Fotomarken,
// „Reise in Zahlen“, Kapitel, Tageskopf, Reisende mit Profilbild, Seitenzahlen. Jede Änderung
// ist ein Undo-Schritt (`setOptions`). Betrifft sie die Karten, zeichnet der Server sie vorher
// neu (`POST /maps`); nach Rückgängig/Wiederholen holt `useMapSync` das nach.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { BookOptions } from '@tvb/core';
import { api } from '../api.ts';
import { paths } from '../router.tsx';
import { setAvatar, setOptions } from './commands.ts';
import { Icon } from './icons.tsx';
import { mapOptionsKey } from './store.ts';
import { AppBar, BottomNav, SaveBanner, SaveLabel, Toast, UndoRedo } from './Shell.tsx';
import { editorStore, useEditor } from './useEditor.ts';

let syncing: Promise<void> | null = null;

/**
 * Karten für die Optionen zeichnen lassen (falls nötig) und den Kontext übernehmen. `then` läuft
 * im selben Takt wie das Übernehmen – sonst sähe `useMapSync` kurz neue Karten zu alten Optionen.
 */
async function syncMaps(options: BookOptions, then?: () => void): Promise<void> {
  while (syncing) await syncing;
  const s = editorStore.getState();
  const key = mapOptionsKey(options);
  if (!s.bookId || s.mapsFor === key) return then?.();
  const bookId = s.bookId;
  syncing = (async () => {
    try {
      const ctx = await api.refreshMaps(bookId, options);
      if (editorStore.getState().bookId !== bookId) return;
      editorStore.getState().setLayoutContext(ctx, key);
      then?.();
    } finally {
      syncing = null;
    }
  })();
  await syncing;
}

/** Nach Rückgängig/Wiederholen einer Kartenoption die Karten-Dateien nachziehen. */
export function useMapSync() {
  const options = useEditor((s) => s.book?.options);
  const mapsFor = useEditor((s) => s.mapsFor);
  useEffect(() => {
    if (!options || mapsFor === null || mapOptionsKey(options) === mapsFor) return;
    syncMaps(options).catch((err: unknown) =>
      editorStore.getState().showToast(`Karten nicht erneuert: ${err instanceof Error ? err.message : String(err)}`),
    );
  }, [options, mapsFor]);
}

const CHAPTER_LABELS: Record<BookOptions['chapters'], string> = {
  none: 'Keine',
  country: 'Länder',
  week: 'Wochen',
};

export function OptionsView() {
  const book = useEditor((s) => s.book)!;
  const run = useEditor((s) => s.run);
  const showToast = useEditor((s) => s.showToast);
  const [busy, setBusy] = useState<string | null>(null);
  const o = book.options;

  const change = async (patch: Partial<BookOptions>, label: string, what: string) => {
    const next = { ...book.options, ...patch };
    const apply = () => {
      const ctx = editorStore.getState().ctx;
      if (ctx) run(setOptions(ctx, patch, label));
    };
    setBusy(what);
    try {
      await syncMaps(next, apply);
    } catch (err) {
      showToast(`Karten nicht erneuert: ${err instanceof Error ? err.message : String(err)}`);
      apply();
    } finally {
      setBusy(null);
    }
  };

  const toggle = (
    key:
      | 'titlePage'
      | 'closingPage'
      | 'overviewMap'
      | 'entryLocator'
      | 'statsPage'
      | 'travelersPage'
      | 'pageNumbers'
      | 'mapPhotos',
    on: string,
    off: string,
  ) =>
    ({
      on: o[key],
      disabled: busy !== null,
      onChange: (v: boolean) => void change({ [key]: v }, v ? on : off, key),
    }) as const;

  const header = (key: keyof BookOptions['entryHeader'], label: string) => ({
    on: o.entryHeader[key],
    disabled: busy !== null,
    onChange: (v: boolean) =>
      void change({ entryHeader: { ...o.entryHeader, [key]: v } }, `Tageskopf: ${label} ${v ? 'an' : 'aus'}`, key),
  });

  return (
    <>
      <AppBar title="Buchoptionen" subtitle={<SaveLabel />} back={paths.book(book.id)}>
        <UndoRedo />
      </AppBar>
      <div className="scroll" data-testid="options">
        <SaveBanner />
        <div className="sectiontitle">Vorspann</div>
        <div className="card options">
          <Switch
            label="Titelseite"
            hint="Titel, Zeitraum und großes Bild auf Seite 1"
            {...toggle('titlePage', 'Titelseite an', 'Titelseite aus')}
          />
          <Switch
            label="Übersichtskarte"
            hint="Doppelseite mit Route und Etappen"
            {...toggle('overviewMap', 'Übersichtskarte an', 'Übersichtskarte aus')}
          />
          <Switch
            label="Die Reise in Zahlen"
            hint="Kilometer je Tag, Länder, Wetter"
            {...toggle('statsPage', 'Zahlenseite an', 'Zahlenseite aus')}
          />
          <Switch
            label="Reisende"
            hint="Seite mit Namen und Profilbildern"
            {...toggle('travelersPage', 'Reisende-Seite an', 'Reisende-Seite aus')}
          />
          {o.travelersPage && <Travelers busy={busy !== null} />}
        </div>

        <div className="sectiontitle">Abspann</div>
        <div className="card options">
          <Switch
            label="Schlussseite"
            hint={
              o.closingPage
                ? 'Bild, Routenlinie und Reisedaten auf der letzten Seite'
                : 'Die letzte Seite bleibt leer – unten rechts druckt epubli den Barcode'
            }
            {...toggle('closingPage', 'Schlussseite an', 'Schlussseite aus')}
          />
        </div>

        <div className="sectiontitle">Karten</div>
        <div className="card options">
          <div className="optrow">
            <span className="grow">
              Kartenstil
              <small>Relief: Natural-Earth-Schummerung</small>
            </span>
          </div>
          <Segmented
            value={o.mapStyle}
            disabled={busy !== null}
            items={[
              ['relief', 'Relief'],
              ['flat', 'Flach'],
            ]}
            onChange={(v) =>
              void change({ mapStyle: v }, v === 'relief' ? 'Karten mit Relief' : 'Karten flach', 'mapStyle')
            }
          />
          <Switch
            label="Fotos auf der Karte"
            hint="Runde Bildmarken an den Etappen"
            {...toggle('mapPhotos', 'Fotomarken an', 'Fotomarken aus')}
          />
          <Switch
            label="Ortsmarke im Tageskopf"
            hint="Kleine Karte je Eintrag"
            {...toggle('entryLocator', 'Ortsmarken an', 'Ortsmarken aus')}
          />
        </div>

        <div className="sectiontitle">Kapitel</div>
        <div className="card options">
          <Segmented
            value={o.chapters}
            disabled={busy !== null}
            items={(['none', 'country', 'week'] as const).map((k) => [k, CHAPTER_LABELS[k]])}
            onChange={(v) => void change({ chapters: v }, `Kapitel: ${CHAPTER_LABELS[v]}`, 'chapters')}
          />
          <p className="meta">
            Kapitelseite mit großem Bild, Karte und Zahlen vor jedem Land bzw. jeder Woche. Gibt es nur ein Kapitel,
            entfällt sie.
          </p>
        </div>

        <div className="sectiontitle">Tageskopf</div>
        <div className="card options">
          <Switch label="Datum" {...header('date', 'Datum')} />
          <Switch label="Ort" {...header('place', 'Ort')} />
          <Switch label="Wetter" {...header('weather', 'Wetter')} />
        </div>

        <div className="sectiontitle">Seiten</div>
        <div className="card options">
          <Switch label="Seitenzahlen" {...toggle('pageNumbers', 'Seitenzahlen an', 'Seitenzahlen aus')} />
        </div>
        {busy && (
          <p className="meta center" role="status" aria-busy="true">
            Karten werden gezeichnet …
          </p>
        )}
        <div style={{ height: 24 }} />
      </div>
      <div className="dock">
        <Toast />
        <BottomNav bookId={book.id} active="pages" />
      </div>
    </>
  );
}

export function Switch({
  label,
  hint,
  on,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  on: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="optrow">
      <span className="grow">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <button
        className={on ? 'switch' : 'switch off'}
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!on)}
      >
        <i />
      </button>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  items,
  disabled,
  onChange,
}: {
  value: T;
  items: readonly (readonly [T, ReactNode])[];
  disabled?: boolean;
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented wide" role="radiogroup">
      {items.map(([k, label]) => (
        <button
          key={k}
          role="radio"
          aria-checked={value === k}
          className={value === k ? 'on' : undefined}
          disabled={disabled}
          onClick={() => value !== k && onChange(k)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Travelers({ busy }: { busy: boolean }) {
  const book = useEditor((s) => s.book)!;
  const run = useEditor((s) => s.run);
  const showToast = useEditor((s) => s.showToast);
  const [uploading, setUploading] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<string | null>(null);

  const pick = (name: string) => {
    target.current = name;
    input.current?.click();
  };
  const upload = async (file: File | undefined) => {
    const name = target.current;
    if (!file || !name) return;
    setUploading(name);
    try {
      const res = await api.uploadAsset(book.id, name, file);
      run(setAvatar(name, res.file));
    } catch (err) {
      showToast(`Profilbild nicht übernommen: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUploading(null);
      if (input.current) input.current.value = '';
    }
  };

  if (book.travelers.length === 0) return <p className="meta">Die Reise nennt keine Reisenden.</p>;
  return (
    <>
      <ul className="list travelers">
        {book.travelers.map((t) => (
          <li key={t.name}>
            <span className="avatar">
              {t.avatarAsset ? (
                <img src={api.assetUrl(book.id, t.avatarAsset)} alt="" />
              ) : (
                <b>{t.name.slice(0, 1).toUpperCase()}</b>
              )}
            </span>
            <span className="grow">
              {t.name}
              <small>
                {uploading === t.name ? 'lädt hoch …' : t.avatarAsset ? 'Profilbild gesetzt' : 'Initiale statt Bild'}
              </small>
            </span>
            {t.avatarAsset && (
              <button
                className="iconbtn"
                aria-label={`Profilbild von ${t.name} entfernen`}
                disabled={busy || uploading !== null}
                onClick={() => run(setAvatar(t.name, undefined))}
              >
                <Icon name="trash" small />
              </button>
            )}
            <button
              className="btn small ghost"
              disabled={busy || uploading !== null}
              onClick={() => pick(t.name)}
              aria-label={`Profilbild für ${t.name} wählen`}
            >
              <Icon name="image" small /> Bild
            </button>
          </li>
        ))}
      </ul>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        data-testid="avatar-input"
        onChange={(e) => void upload(e.target.files?.[0])}
      />
      <p className="meta">JPEG, PNG oder WebP, mindestens 64 px; wird quadratisch zugeschnitten.</p>
    </>
  );
}
