// Rahmen des Buch-Editors: lädt das Buch, zeigt Konflikt- und Fehlerbanner, Toast mit Undo,
// sichert beim Verlassen (beforeunload / visibilitychange) und verteilt auf die Ansichten.

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { DEFAULT_ACCENT } from '@tvb/render';
import { navigate, paths, type Route } from '../router.tsx';
import { BackupsView } from './BackupsView.tsx';
import { CoverView } from './CoverView.tsx';
import { ExportView } from './ExportView.tsx';
import { Icon } from './icons.tsx';
import { OptionsView, useMapSync } from './OptionsView.tsx';
import { Overview } from './Overview.tsx';
import { PageEditor } from './PageEditor.tsx';
import { editorStore, useEditor } from './useEditor.ts';

type BookRoute = Extract<Route, { bookId: string }>;

export function EditorShell({ route }: { route: BookRoute }) {
  const status = useEditor((s) => s.status);
  const error = useEditor((s) => s.error);
  const accent = useEditor((s) => s.book?.theme.accent ?? DEFAULT_ACCENT);
  const open = useEditor((s) => s.open);

  useEffect(() => {
    void open(route.bookId);
  }, [open, route.bookId]);
  useMapSync();

  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!editorStore.isDirty()) return;
      void editorStore.getState().flush();
      e.preventDefault();
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') void editorStore.getState().flush();
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);

  const style = { '--tvb-accent': accent } as CSSProperties;
  let body: ReactNode;
  if (status === 'error') {
    body = (
      <>
        <AppBar title="Buch nicht geladen" back={paths.home} />
        <p className="empty">{error}</p>
      </>
    );
  } else if (status !== 'ready') {
    body = (
      <>
        <AppBar title="Lade Buch …" back={paths.home} />
        <p className="empty" aria-busy="true">
          Buch, Reise und Schriftmaße werden geladen …
        </p>
      </>
    );
  } else {
    switch (route.name) {
      case 'page':
        body = <PageEditor pageId={route.pageId} />;
        break;
      case 'export':
        body = <ExportView />;
        break;
      case 'backups':
        body = <BackupsView />;
        break;
      case 'options':
        body = <OptionsView />;
        break;
      case 'cover':
        body = <CoverView />;
        break;
      default:
        body = <Overview />;
    }
  }
  return (
    <div className="app" style={style} data-testid="editor">
      {body}
      <RelayoutConfirm />
    </div>
  );
}

export function AppBar({
  title,
  subtitle,
  back,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  back?: string;
  children?: ReactNode;
}) {
  return (
    <header className="appbar">
      {back && (
        <button className="iconbtn" aria-label="Zurück" onClick={() => navigate(back)}>
          <Icon name="back" />
        </button>
      )}
      <div className="titles">
        <h1 className="t1">{title}</h1>
        {subtitle && <div className="t2">{subtitle}</div>}
      </div>
      {children}
    </header>
  );
}

export function UndoRedo() {
  const canUndo = useEditor((s) => s.history.past.length > 0);
  const canRedo = useEditor((s) => s.history.future.length > 0);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  return (
    <>
      <button
        className={canUndo ? 'iconbtn' : 'iconbtn dim'}
        aria-label="Rückgängig"
        disabled={!canUndo}
        onClick={undo}
      >
        <Icon name="undo" />
      </button>
      <button
        className={canRedo ? 'iconbtn' : 'iconbtn dim'}
        aria-label="Wiederholen"
        disabled={!canRedo}
        onClick={redo}
      >
        <Icon name="redo" />
      </button>
    </>
  );
}

const SAVE_LABELS = {
  saved: 'gespeichert',
  pending: 'ungespeichert',
  saving: 'speichert …',
  conflict: 'Konflikt',
  error: 'nicht gespeichert',
} as const;

export function SaveLabel() {
  const state = useEditor((s) => s.save.state);
  return (
    <span
      className={`savestate ${state}`}
      data-testid="save-state"
      data-state={state}
      role="status"
      aria-label={SAVE_LABELS[state]}
      title={SAVE_LABELS[state]}
    >
      {state === 'saved' ? <Icon name="check" small /> : SAVE_LABELS[state]}
    </span>
  );
}

/** Konflikt (jemand anderes hat gespeichert) oder Speicherfehler. */
export function SaveBanner() {
  const save = useEditor((s) => s.save);
  const reload = useEditor((s) => s.reload);
  const keepMine = useEditor((s) => s.keepMine);
  const [busy, setBusy] = useState(false);
  if (save.state === 'conflict') {
    const act = (fn: () => Promise<unknown>) => () => {
      setBusy(true);
      void fn().finally(() => setBusy(false));
    };
    return (
      <div className="banner warn" role="alert">
        <Icon name="warn" />
        <div className="grow">
          <b>Buch wurde anderswo geändert</b>
          Deine Änderungen sind noch nicht gespeichert.
          <div className="banner-actions">
            <button className="btn small ghost" disabled={busy} onClick={act(reload)}>
              Neu laden
            </button>
            <button className="btn small primary" disabled={busy} onClick={act(keepMine)}>
              Meine behalten
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (save.state === 'error') {
    return (
      <div className="banner warn" role="status">
        <Icon name="warn" />
        <div className="grow">
          <b>Speichern fehlgeschlagen</b>
          {save.error ?? 'Server nicht erreichbar'} – neuer Versuch in Kürze.
        </div>
      </div>
    );
  }
  return null;
}

/** Toast mit „Rückgängig“; liegt über dem Element, in dem er steht (Bottom Sheet, Navigation). */
// Wann ein Toast zuerst zu sehen war – die Anzeigedauer läuft über Ansichtswechsel weiter.
const toastShownAt = new Map<number, number>();

/**
 * Hinweis mit „Rückgängig“. `over`: liegt über dem Bedienfeld statt darüber, damit er im
 * Seiteneditor nicht den unteren Seitenrand verdeckt (Phase 7).
 */
export function Toast({ over = false }: { over?: boolean } = {}) {
  const toast = useEditor((s) => s.toast);
  const dismiss = useEditor((s) => s.dismissToast);
  const undo = useEditor((s) => s.undo);
  useEffect(() => {
    if (!toast) return;
    const now = Date.now();
    const start = toastShownAt.get(toast.id) ?? now;
    toastShownAt.set(toast.id, start);
    const t = setTimeout(dismiss, Math.max(0, (toast.undo ? 5000 : 2500) - (now - start)));
    return () => clearTimeout(t);
  }, [toast, dismiss]);
  if (!toast) return null;
  return (
    <div className={over ? 'toast over' : 'toast'} role="status" data-testid="toast">
      <span className="grow">{toast.text}</span>
      {toast.undo && (
        <button className="undo" onClick={undo}>
          Rückgängig
        </button>
      )}
    </div>
  );
}

export function BottomNav({ bookId, active }: { bookId: string; active: 'pages' | 'cover' | 'export' }) {
  const item = (key: typeof active, to: string, icon: 'pages' | 'cover' | 'export', label: string) => (
    <a
      href={to}
      className={active === key ? 'on' : undefined}
      aria-current={active === key ? 'page' : undefined}
      onClick={(e) => {
        e.preventDefault();
        navigate(to);
      }}
    >
      <Icon name={icon} />
      {label}
    </a>
  );
  return (
    <nav className="bottomnav">
      {item('pages', paths.book(bookId), 'pages', 'Seiten')}
      {item('cover', paths.cover(bookId), 'cover', 'Cover')}
      {item('export', paths.exportView(bookId), 'export', 'Export')}
    </nav>
  );
}

/**
 * Rückfrage, bevor ein Befehl von Hand angepasste Seiten eines Eintrags neu setzt (Gewicht,
 * Hauptbild, Bild entfernen, Text …). Der Store hält den Befehl zurück (`pending`).
 */
export function RelayoutConfirm() {
  const pending = useEditor((s) => s.pending);
  const confirm = useEditor((s) => s.confirmPending);
  const cancel = useEditor((s) => s.cancelPending);
  if (!pending) return null;
  const n = pending.manualPages;
  return (
    <ConfirmSheet
      title="Eintrag neu setzen?"
      okLabel="Neu setzen"
      onOk={() => confirm()}
      onCancel={cancel}
      testId="relayout"
    >
      <b>
        {n === 1
          ? '1 von dir angepasste Seite dieses Eintrags wird neu gesetzt.'
          : `${n} von dir angepasste Seiten dieses Eintrags werden neu gesetzt.`}
      </b>{' '}
      Bildwahl, Layouts und Ausschnitte gehen dabei verloren.
    </ConfirmSheet>
  );
}

/**
 * Rückfrage als Bottom-Sheet (Abbrechen hat den Fokus, Escape und Tippen daneben brechen ab).
 * `testId` ergibt `<testId>-confirm` (Scrim) und `<testId>-ok` (Bestätigen).
 */
export function ConfirmSheet({
  title,
  children,
  okLabel,
  danger = false,
  busy = false,
  onOk,
  onCancel,
  testId,
}: {
  title: string;
  children: ReactNode;
  okLabel: string;
  danger?: boolean;
  busy?: boolean;
  onOk: () => void;
  onCancel: () => void;
  testId: string;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    return () => back?.focus();
  }, []);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    } else if (e.key === 'Tab') {
      // Fokus bleibt in der Rückfrage.
      e.preventDefault();
      (document.activeElement === cancelRef.current ? okRef : cancelRef).current?.focus();
    }
  };
  return (
    <div className="scrim" onClick={onCancel} data-testid={`${testId}-confirm`}>
      <section
        className="sheet-ui confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${testId}-title`}
        aria-describedby={`${testId}-text`}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKey}
      >
        <div className="handle" />
        <div className="sheet-body">
          <h2 id={`${testId}-title`}>{title}</h2>
          <p id={`${testId}-text`} className="hint">
            {children}
          </p>
          <div className="actions">
            <button ref={cancelRef} className="btn ghost" onClick={onCancel}>
              Abbrechen
            </button>
            <button
              ref={okRef}
              className={danger ? 'btn primary danger' : 'btn primary'}
              disabled={busy}
              onClick={onOk}
              data-testid={`${testId}-ok`}
            >
              {okLabel}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
