// Umschlag-Editor (Phase 6, Mockup 01): Vorschau des ganzen Bogens mit Hilfslinien (Falz, Rücken,
// Beschnitt/Einschlag, Barcode-Zone), darunter Maße aus dem Coverrechner, Vorderseite (Titel,
// Titelbild mit Ausschnitt, Bildstreifen), Rücken und Rückseite (Karte, Bild oder schlicht).
// Ohne eingetragene Maße zeigt die Vorschau eine Schätzung, der Cover-Export ist gesperrt.

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useGesture } from '@use-gesture/react';
import {
  COVER_CALCULATOR_URL,
  coverDimsIssues,
  coverImageChoices,
  effectiveCoverDims,
  estimateCoverDims,
  getFormat,
  rankFrontImages,
  resolveCover,
  SPINE_TEXT_MIN_MM,
  suggestBlurb,
  type Book,
  type CoverDims,
  type CoverPlan,
} from '@tvb/core';
import { CoverSheet } from '@tvb/render';
import { api } from '../api.ts';
import { navigate, paths } from '../router.tsx';
import { setBookSubtitle, setBookTitle, setCover, setCoverDims, setFrontCrop, setFrontMedia } from './commands.ts';
import { MAX_ZOOM, panCrop, zoomCrop, type CropState } from './geometry.ts';
import { Icon } from './icons.tsx';
import { Segmented, Switch } from './OptionsView.tsx';
import { CSS_PX_PER_MM, thumbUrl, useScreenContext } from './PageView.tsx';
import { AppBar, BottomNav, SaveBanner, SaveLabel, Toast, UndoRedo } from './Shell.tsx';
import { mapOptionsKey } from './store.ts';
import { editorStore, useEditor, useSize } from './useEditor.ts';

type Focus = 'all' | 'front' | 'back';

const num = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 });
const parseMm = (s: string) => {
  const n = Number(
    s
      .trim()
      .replace(/\s*mm$/i, '')
      .replace(',', '.'),
  );
  return Number.isFinite(n) ? n : NaN;
};

/** Umschlagkarte nachziehen (nach Maßänderung oder wenn sie fehlt): erst speichern, dann zeichnen. */
async function refreshCoverMap(): Promise<void> {
  const s = editorStore.getState();
  if (!s.bookId || !s.book) return;
  if (!(await s.flush())) return;
  const ctx = await api.refreshMaps(s.bookId, s.book.options);
  const now = editorStore.getState();
  if (now.bookId === s.bookId && now.book) now.setLayoutContext(ctx, mapOptionsKey(now.book.options));
}

export function CoverView() {
  const book = useEditor((s) => s.book)!;
  const trip = useEditor((s) => s.trip)!;
  const media = useEditor((s) => s.media);
  const coverMap = useEditor((s) => s.ctx?.layout.assets?.coverMap);
  const run = useEditor((s) => s.run);
  const plan = useMemo(() => resolveCover(book, trip), [book, trip]);
  const [guides, setGuides] = useState(true);
  const [focus, setFocus] = useState<Focus>('all');
  const [cropping, setCropping] = useState(false);
  const [stageRef, stage] = useSize<HTMLDivElement>();
  const g = plan.geometry;

  // Ausschnitt der Vorschau: ganzer Bogen oder eine Seite (mit Rücken) bildschirmbreit
  const view =
    focus === 'front'
      ? { x: g.spine.x, w: g.sheet.w - g.spine.x }
      : focus === 'back'
        ? { x: 0, w: g.spine.x + g.spine.w }
        : { x: 0, w: g.sheet.w };
  const pxPerMm = stage.w > 0 ? stage.w / view.w : 0;
  const ctx = useScreenContext(book.id, trip, media, Math.max(pxPerMm, 1));
  const mapUrl = coverMap && ctx.assetUrl ? ctx.assetUrl(coverMap) : undefined;

  // Karte der Rückseite einmal anfordern, wenn sie fehlt (z. B. Buch aus Phase 5)
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || coverMap || book.cover.back.kind !== 'map') return;
    asked.current = true;
    refreshCoverMap().catch(() => undefined);
  }, [coverMap, book.cover.back.kind]);

  const scale = pxPerMm / CSS_PX_PER_MM;
  const stageStyle = {
    height: pxPerMm ? g.sheet.h * pxPerMm : undefined,
    '--s': scale || 1,
  } as CSSProperties;

  return (
    <>
      <AppBar
        title="Cover"
        subtitle={
          <>
            {book.title || 'Buch'} · <SaveLabel />
          </>
        }
        back={paths.book(book.id)}
      >
        <UndoRedo />
      </AppBar>
      <div className="scroll" data-testid="cover-view">
        <SaveBanner />
        <div className="coverstage" ref={stageRef} style={stageStyle} data-testid="cover-preview">
          {pxPerMm > 0 && (
            <div
              className="coverstage-inner"
              style={{
                width: g.sheet.w * CSS_PX_PER_MM,
                transform: `translateX(${-view.x * pxPerMm}px) scale(${scale})`,
              }}
            >
              <CoverSheet book={book} plan={plan} mode="screen" ctx={ctx} mapUrl={mapUrl} guides={guides} />
            </div>
          )}
          {cropping && pxPerMm > 0 && plan.front.media && (
            <FrontCrop book={book} plan={plan} pxPerMm={pxPerMm} offsetMm={view.x} />
          )}
        </div>
        <div className="coverbar">
          <Segmented<Focus>
            value={focus}
            items={[
              ['back', 'Rückseite'],
              ['all', 'Ganz'],
              ['front', 'Vorderseite'],
            ]}
            onChange={setFocus}
          />
          <button
            className={guides ? 'chip on' : 'chip'}
            aria-pressed={guides}
            onClick={() => setGuides(!guides)}
            data-testid="cover-guides"
          >
            Hilfslinien
          </button>
        </div>
        {plan.estimated ? (
          <p className="warnline" data-testid="cover-estimated">
            <Icon name="warn" small /> Maße geschätzt – Cover-Export gesperrt, bis die Werte aus dem Coverrechner
            eingetragen sind.
          </p>
        ) : (
          <p className="okline">
            <Icon name="check" small /> Maße aus dem Coverrechner: {num(plan.dims.totalWmm)} × {num(plan.dims.totalHmm)}{' '}
            mm, Rücken {num(plan.dims.spineMm)} mm.
          </p>
        )}

        <DimsCard key={JSON.stringify(book.cover.dims ?? null)} book={book} plan={plan} />

        <div className="sectiontitle">Vorderseite</div>
        <div className="card form">
          <label className="field">
            <span>Titel</span>
            <input
              key={book.title}
              defaultValue={book.title}
              enterKeyHint="done"
              data-testid="cover-title"
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={(e) => run(setBookTitle(e.currentTarget.value))}
            />
          </label>
          <label className="field">
            <span>Untertitel</span>
            <input
              key={book.subtitle}
              defaultValue={book.subtitle}
              placeholder="optional"
              enterKeyHint="done"
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={(e) =>
                e.currentTarget.value.trim() !== book.subtitle && run(setBookSubtitle(e.currentTarget.value))
              }
            />
          </label>
          <p className="meta">Titel und Untertitel gelten auch für die Titelseite im Buch.</p>
          <FrontImage
            book={book}
            plan={plan}
            cropping={cropping}
            setCropping={setCropping}
            onPick={() => setFocus('front')}
          />
          <Switch
            label="Bildstreifen"
            hint="Rund zehn kleine Bilder als Streifen unter dem Titelbild"
            on={book.cover.thumbStrip}
            onChange={(v) => run(setCover({ thumbStrip: v }, v ? 'Bildstreifen an' : 'Bildstreifen aus'))}
          />
        </div>

        <div className="sectiontitle">Rücken</div>
        <div className="card form">
          <label className="field">
            <span>Rückentext</span>
            <input
              key={book.cover.spineText}
              defaultValue={book.cover.spineText}
              placeholder={book.title}
              enterKeyHint="done"
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={(e) =>
                e.currentTarget.value !== book.cover.spineText &&
                run(setCover({ spineText: e.currentTarget.value.trim() }, 'Rückentext geändert'))
              }
            />
          </label>
          <label className="field">
            <span>Rückentext ab Rückenbreite (mm)</span>
            <input
              key={plan.spine.minMm}
              defaultValue={num(plan.spine.minMm)}
              inputMode="decimal"
              enterKeyHint="done"
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={(e) => {
                const v = parseMm(e.currentTarget.value);
                if (Number.isFinite(v) && v >= 0 && v !== plan.spine.minMm)
                  run(
                    setCover({ spineMinMm: v === SPINE_TEXT_MIN_MM ? undefined : v }, 'Mindestbreite Rücken geändert'),
                  );
              }}
            />
          </label>
          <p className="meta">
            {plan.spine.show
              ? `Rücken ${num(plan.dims.spineMm)} mm – der Rückentext wird gedruckt.`
              : `Rücken ${num(plan.dims.spineMm)} mm – zu schmal, der Rücken bleibt ohne Text.`}
          </p>
        </div>

        <div className="sectiontitle">Rückseite</div>
        <div className="card form">
          <Segmented<Book['cover']['back']['kind']>
            value={book.cover.back.kind}
            items={[
              ['map', 'Karte'],
              ['image', 'Bild'],
              ['plain', 'Schlicht'],
            ]}
            onChange={(kind) =>
              run(
                setCover({ back: { kind } }, `Rückseite: ${{ map: 'Karte', image: 'Bild', plain: 'schlicht' }[kind]}`),
              )
            }
          />
          {book.cover.back.kind === 'image' && (
            <ImagePicker
              book={book}
              selected={plan.back.media}
              label="Bild der Rückseite"
              onPick={(m) => run(setCover({ back: { media: m } }, 'Bild der Rückseite gewählt'))}
            />
          )}
          <label className="field">
            <span>Klappentext</span>
            <textarea
              key={book.cover.back.text}
              rows={5}
              defaultValue={book.cover.back.text}
              placeholder={suggestBlurb(trip)}
              onBlur={(e) =>
                e.currentTarget.value.trim() !== book.cover.back.text &&
                run(setCover({ back: { text: e.currentTarget.value.trim() } }, 'Klappentext geändert'))
              }
            />
          </label>
          <p className="meta">
            Leer: Anfang der Reisebeschreibung. Kennzahlen und Barcode-Zone setzt der Umschlag selbst.
          </p>
        </div>
        <div className="actions">
          <button className="btn ghost" onClick={() => navigate(paths.exportView(book.id))}>
            <Icon name="export" small /> Zum Export
          </button>
        </div>
      </div>
      <div className="dock">
        <Toast />
        <BottomNav bookId={book.id} active="cover" />
      </div>
    </>
  );
}

function DimsCard({ book, plan }: { book: Book; plan: CoverPlan }) {
  const run = useEditor((s) => s.run);
  const showToast = useEditor((s) => s.showToast);
  const format = getFormat(book.formatId);
  const estimate = estimateCoverDims(format, book.pages.length, book.paper);
  const current = effectiveCoverDims(book).dims;
  const initial = (d: CoverDims | undefined) => ({
    totalWmm: d ? num(d.totalWmm) : '',
    totalHmm: d ? num(d.totalHmm) : '',
    spineMm: d ? num(d.spineMm) : '',
    bleedMm: d ? num(d.bleedMm) : '',
  });
  const [form, setForm] = useState(() => initial(book.cover.dims));
  const parsed = {
    totalWmm: parseMm(form.totalWmm),
    totalHmm: parseMm(form.totalHmm),
    spineMm: parseMm(form.spineMm),
    bleedMm: parseMm(form.bleedMm),
  };
  const complete = Object.values(parsed).every((v) => Number.isFinite(v)) && parsed.totalWmm > 0 && parsed.totalHmm > 0;
  const issues = complete ? coverDimsIssues(parsed, format) : [];
  const apply = (d: CoverDims) => {
    // Seitenzahl und Papier merken: Der Preflight meldet, wenn sie später nicht mehr passen.
    run(setCoverDims({ ...d, pages: book.pages.length, paper: book.paper }));
    if (book.cover.back.kind === 'map') {
      refreshCoverMap().catch((err: unknown) =>
        showToast(`Karte nicht erneuert: ${err instanceof Error ? err.message : String(err)}`),
      );
    }
  };
  const field = (key: keyof typeof form, label: string, est: number) => (
    <label className="field">
      <span>{label}</span>
      <input
        value={form[key]}
        inputMode="decimal"
        placeholder={`≈ ${num(est)}`}
        data-testid={`cover-dims-${key}`}
        onChange={(e) => setForm({ ...form, [key]: e.currentTarget.value })}
      />
    </label>
  );
  return (
    <>
      <div className="sectiontitle">
        Maße aus dem Coverrechner
        {plan.estimated && (
          <i className="badge" data-testid="cover-estimate-badge">
            Schätzung
          </i>
        )}
      </div>
      <div className="card form">
        <p className="hint">
          <b>Werte aus dem Coverrechner übernehmen.</b> Im{' '}
          <a href={COVER_CALCULATOR_URL} target="_blank" rel="noreferrer">
            epubli-Coverrechner
          </a>{' '}
          {format.label}, {book.pages.length} Seiten und das Papier wählen und die angezeigten Maße hier eintragen (mm).
        </p>
        <div className="grid2">
          {field('totalWmm', 'Gesamtbreite', estimate.totalWmm)}
          {field('totalHmm', 'Gesamthöhe', estimate.totalHmm)}
          {field('spineMm', 'Rücken', estimate.spineMm)}
          {field('bleedMm', 'Beschnitt/Einschlag', estimate.bleedMm)}
        </div>
        <p className="meta">
          Schätzung (nicht verbindlich): {num(estimate.totalWmm)} × {num(estimate.totalHmm)} mm, Rücken{' '}
          {num(estimate.spineMm)} mm, Einschlag {num(estimate.bleedMm)} mm.
          {plan.estimated ? '' : ` Eingetragen: ${num(current.totalWmm)} × ${num(current.totalHmm)} mm.`}
        </p>
        {book.cover.dims &&
          ((book.cover.dims.pages !== undefined && book.cover.dims.pages !== book.pages.length) ||
            (book.cover.dims.paper !== undefined && book.cover.dims.paper !== book.paper)) && (
            <p className="warnline" data-testid="cover-dims-stale">
              <Icon name="warn" small /> Die Maße gelten für {book.cover.dims.pages ?? '?'} Seiten
              {book.cover.dims.paper && book.cover.dims.paper !== book.paper ? ' und ein anderes Papier' : ''} – bitte
              im Coverrechner neu holen.
            </p>
          )}
        {issues.map((i) => (
          <p className="warnline" key={i}>
            <Icon name="warn" small /> {i}
          </p>
        ))}
        <div className="actions">
          <button
            className="btn primary"
            disabled={!complete}
            data-testid="cover-dims-apply"
            onClick={() => apply(parsed)}
          >
            <Icon name="check" small /> Maße übernehmen
          </button>
          {book.cover.dims ? (
            <button className="btn ghost" onClick={() => run(setCoverDims(undefined))}>
              <Icon name="restore" small /> Entfernen
            </button>
          ) : (
            <button className="btn ghost" onClick={() => setForm(initial(estimate))}>
              Schätzung einsetzen
            </button>
          )}
        </div>
      </div>
    </>
  );
}

function ImagePicker({
  book,
  selected,
  label,
  onPick,
  ranked = false,
}: {
  book: Book;
  selected: string | undefined;
  label: string;
  onPick: (media: string) => void;
  /** Nach Eignung als Titelbild sortieren (Querformat, Auflösung, Motiv, Helligkeit). */
  ranked?: boolean;
}) {
  const trip = useEditor((s) => s.trip)!;
  const choices = useMemo(
    () => (ranked ? rankFrontImages(book, trip).map((r) => r.key) : coverImageChoices(book, trip)),
    [book, trip, ranked],
  );
  return (
    <div className="field">
      <span>{label}</span>
      <div className="coverpick" role="listbox" aria-label={label}>
        {choices.map((key) => (
          <button
            key={key}
            role="option"
            aria-selected={key === selected}
            className={key === selected ? 'on' : undefined}
            onClick={() => onPick(key)}
          >
            <img src={thumbUrl(trip.id, key, 160)} alt="" loading="lazy" />
          </button>
        ))}
      </div>
    </div>
  );
}

function cropStateOf(book: Book, plan: CoverPlan): CropState | null {
  const key = plan.front.media;
  const item = key ? editorStore.getState().media.get(key) : undefined;
  if (!key || !item) return null;
  return {
    frame: { w: plan.front.frame.w, h: plan.front.frame.h },
    image: { width: item.width, height: item.height },
    focal: book.media[key]?.focal ?? item.focal,
    zoom: plan.front.crop.zoom,
    offset: plan.front.crop.offset,
  };
}

function FrontImage({
  book,
  plan,
  cropping,
  setCropping,
  onPick,
}: {
  book: Book;
  plan: CoverPlan;
  cropping: boolean;
  setCropping: (v: boolean) => void;
  onPick: () => void;
}) {
  const run = useEditor((s) => s.run);
  const format = getFormat(book.formatId);
  const s = cropStateOf(book, plan);
  const dpi = plan.front.dpi !== undefined ? Math.round(plan.front.dpi) : undefined;
  return (
    <>
      <ImagePicker
        book={book}
        selected={plan.front.media}
        label="Titelbild (beste Vorschläge zuerst)"
        ranked
        onPick={(m) => {
          run(setFrontMedia(m));
          onPick();
        }}
      />
      {s && (
        <div className="croprow">
          <span className={`dpi ${plan.front.dpiLevel ?? 'ok'}`} data-testid="cover-dpi">
            {dpi} dpi
          </span>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={s.zoom}
            aria-label="Zoom Titelbild"
            onChange={(e) => {
              const next = zoomCrop(s, Number(e.currentTarget.value));
              run(setFrontCrop(next.zoom, next.offset), { toast: false });
            }}
            onPointerUp={() => editorStore.getState().endGesture()}
            onKeyUp={() => editorStore.getState().endGesture()}
          />
          <span className="zoomval">{s.zoom.toFixed(1)}×</span>
        </div>
      )}
      {dpi !== undefined && dpi < format.dpiWarn && (
        <p className="warnline">
          <Icon name="warn" small /> Titelbild nur {dpi} dpi im Druck (empfohlen ab {format.dpiWarn}).
        </p>
      )}
      {s && (
        <div className="actions">
          <button className={cropping ? 'btn primary' : 'btn ghost'} onClick={() => setCropping(!cropping)}>
            <Icon name="crop" small /> {cropping ? 'Ausschnitt fertig' : 'Ausschnitt verschieben'}
          </button>
          <button className="btn ghost" onClick={() => run(setFrontCrop(1, { x: 0, y: 0 }))}>
            <Icon name="restore" small /> Zurücksetzen
          </button>
        </div>
      )}
    </>
  );
}

/** Gestenfläche über dem Titelbild der Vorschau: Ziehen verschiebt, zwei Finger zoomen. */
function FrontCrop({
  book,
  plan,
  pxPerMm,
  offsetMm,
}: {
  book: Book;
  plan: CoverPlan;
  pxPerMm: number;
  offsetMm: number;
}) {
  const start = useRef<CropState | null>(null);
  const run = (s: CropState) => editorStore.getState().run(setFrontCrop(s.zoom, s.offset), { toast: false });
  const end = () => {
    const changed = start.current !== null;
    start.current = null;
    const st = editorStore.getState();
    st.endGesture();
    if (changed) st.showToast('Ausschnitt geändert', true);
  };
  const fresh = () => cropStateOf(editorStore.getState().book!, plan);
  const bind = useGesture(
    {
      onDragStart: () => {
        start.current = fresh();
      },
      onDrag: ({ movement: [mx, my], pinching, cancel }) => {
        if (pinching) return cancel();
        if (start.current) run(panCrop(start.current, mx / pxPerMm, my / pxPerMm));
      },
      onDragEnd: end,
      onPinchStart: () => {
        start.current = fresh();
      },
      onPinch: ({ offset: [scale] }) => {
        if (start.current) run(zoomCrop(start.current, scale));
      },
      onPinchEnd: end,
    },
    {
      drag: { filterTaps: true, pointer: { touch: true } },
      pinch: { scaleBounds: { min: 1, max: MAX_ZOOM }, from: () => [book.cover.frontCrop?.zoom ?? 1, 0] },
    },
  );
  const f = plan.front.frame;
  return (
    <div
      className="cropsurface cover"
      {...bind()}
      style={{ left: (f.x - offsetMm) * pxPerMm, top: f.y * pxPerMm, width: f.w * pxPerMm, height: f.h * pxPerMm }}
      aria-label="Ausschnitt: ziehen verschiebt, zwei Finger zoomen"
    />
  );
}
