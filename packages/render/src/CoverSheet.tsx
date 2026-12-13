// Umschlag als ein Bogen in echten Millimetern (Phase 6): Rückseite + Rücken + Vorderseite
// mit Beschnitt bzw. Einschlag rundum. Dieselbe Komponente zeichnet Editor-Vorschau und Druck.
//
// Aufbau vorn (Phase 7, nach dem Vorbild kommerzieller Fotobücher): Titelbild oben, darunter ein
// geschlossener Bildstreifen und ein Band aus der verwischten, abgedunkelten Fortsetzung desselben
// Fotos mit Titel und Reisenden. Unschärfe, Spiegelung und Abdunkeln rechnet der Server mit sharp
// ins Bild (`overlay=blur-band`), im Druck gibt es keine Filter und keine Transparenz.
// Hinten: Karte bzw. Bild oben, dunkles Band mit Klappentext und Kennzahlen; die Barcode-Zone unten
// links bleibt frei (nicht weiß gefüllt), am Bildschirm zeigt eine Hilfslinie sie an.
// Rücken dunkel mit gedrehtem Titel. Hilfslinien (Falz, Rücken, Beschnitt, Sperrzone) nur am Bildschirm.

import type { CSSProperties, ReactNode } from 'react';
import { fitImage, splitEmoji, type Book, type CoverCrop, type CoverPlan, type RectMm } from '@tvb/core';
import { RouteSignature } from './autoPages.tsx';
import type { RenderContext, RenderMode } from './BookPage.tsx';
import { THEME_TOKENS } from './tokens.ts';
import { mm } from './units.ts';

const c = THEME_TOKENS.color;
const rectStyle = (r: RectMm): CSSProperties => ({ left: mm(r.x), top: mm(r.y), width: mm(r.w), height: mm(r.h) });

export type CoverSheetProps = {
  book: Book;
  plan: CoverPlan;
  mode: RenderMode;
  ctx: RenderContext;
  /** URL der Routenkarte für die Rückseite (falls erzeugt); sonst eine schlichte Routenlinie. */
  mapUrl?: string | undefined;
  /** Hilfslinien zeigen (nur am Bildschirm). */
  guides?: boolean;
};

function CoverImage({
  book,
  ctx,
  media,
  frame,
  crop,
  className,
}: {
  book: Book;
  ctx: RenderContext;
  media: string | undefined;
  frame: RectMm;
  crop?: CoverCrop | undefined;
  className?: string;
}) {
  const item = media ? ctx.media.get(media) : undefined;
  if (!media || !item)
    return <div className={`tvb-cover-fill tvb-cover-noimg ${className ?? ''}`} style={rectStyle(frame)} />;
  const focal = book.media[media]?.focal ?? item.focal;
  const fit = fitImage({ frame, image: item, focal, zoom: crop?.zoom, offset: crop?.offset });
  return (
    <div className={`tvb-slot ${className ?? ''}`} style={rectStyle(frame)} data-cover-image={media}>
      <img
        className="tvb-img"
        src={ctx.imageUrl(media, { displayWidthMm: fit.w })}
        alt=""
        style={{ left: mm(fit.x), top: mm(fit.y), width: mm(fit.w), height: mm(fit.h) }}
      />
    </div>
  );
}

/**
 * Band unter dem Bildstreifen: dasselbe Foto, an der Unterkante des Titelbilds gespiegelt, verwischt
 * und abgedunkelt (Derivat vom Server). So setzt das Band die Farben des Fotos fort.
 */
function BlurBand({ book, plan, ctx, rect }: { book: Book; plan: CoverPlan; ctx: RenderContext; rect: RectMm }) {
  const { media, frame, crop } = plan.front;
  const item = media ? ctx.media.get(media) : undefined;
  if (!media || !item) return <div className="tvb-cover-fill deep" style={rectStyle(rect)} />;
  const focal = book.media[media]?.focal ?? item.focal;
  const fit = fitImage({ frame, image: item, focal, zoom: crop.zoom, offset: crop.offset });
  // Spiegelachse: Unterkante des Titelbilds. Das gespiegelte Bild beginnt dort, wo das Original
  // (unterhalb des sichtbaren Rahmens) endet, gespiegelt nach oben.
  const axis = frame.y + frame.h;
  const top = 2 * axis - (frame.y + fit.y + fit.h);
  return (
    <div className="tvb-slot" style={rectStyle(rect)} data-cover-band="">
      <img
        className="tvb-img"
        src={ctx.imageUrl(media, { displayWidthMm: fit.w, overlay: 'blur-band' })}
        alt=""
        style={{
          left: mm(frame.x + fit.x - rect.x),
          top: mm(top - rect.y),
          width: mm(fit.w),
          height: mm(fit.h),
        }}
      />
    </div>
  );
}

function Runs({ text, ctx }: { text: string; ctx: RenderContext }): ReactNode {
  return splitEmoji(text).map((r, i) =>
    r.type === 'emoji' ? <img key={i} className="tvb-emoji" src={ctx.emojiUrl(r.text)} alt={r.text} /> : r.text,
  );
}

/** Titelgröße (pt): eine Zeile bis 44 pt; sehr lange Titel zweizeilig. Schätzung über die Zeichenzahl. */
function titleSize(title: string, widthMm: number, k: number): { pt: number; wrap: boolean } {
  const perChar = 0.3528 * 0.56; // mm je pt und Zeichen (Figtree 800, Mittelwert)
  const n = Math.max(1, title.length);
  const one = widthMm / (n * perChar);
  if (one >= 32 * k) return { pt: Math.min(44 * k, one), wrap: false };
  return { pt: Math.max(20 * k, Math.min(40 * k, ((2 * widthMm) / (n * perChar)) * 0.9)), wrap: true };
}

export function CoverSheet({ book, plan, mode, ctx, mapUrl, guides }: CoverSheetProps) {
  const g = plan.geometry;
  const accent = book.theme.accent;
  // Maße gelten für 205 mm Deckelbreite; größere Formate skalieren mit.
  const k = g.panel.w / 205;
  const frontCol = plan.front.titleBox;
  const backCol = plan.back.column;
  const title = titleSize(plan.title, frontCol.w, k);
  const spineFont = Math.min(10, (g.spine.w * 0.5) / 0.3528);
  const backBand = plan.back.kind === 'plain' ? 0 : g.bandTop;

  const style: CSSProperties = {
    width: mm(g.sheet.w),
    height: mm(g.sheet.h),
    '--tvb-accent': accent,
  } as CSSProperties;

  return (
    <section className="tvb-cover" style={style} lang="de" data-mode={mode}>
      {/* Band hinten und Rücken */}
      <div
        className="tvb-cover-fill deep"
        style={rectStyle({ x: 0, y: backBand, w: g.spine.x, h: g.sheet.h - backBand })}
      />
      <div className="tvb-cover-fill deep" style={rectStyle({ x: g.spine.x, y: 0, w: g.spine.w, h: g.sheet.h })} />

      {/* Rückseite oben: Karte oder Bild */}
      {plan.back.kind === 'map' &&
        (mapUrl ? (
          <img className="tvb-cover-map" src={mapUrl} alt="" style={rectStyle(plan.back.frame)} />
        ) : (
          <>
            <div className="tvb-cover-fill map" style={rectStyle(plan.back.frame)} />
            <RouteSignature
              trip={ctx.trip}
              box={{
                x: g.back.x + 20 * k,
                y: g.back.y + 16 * k,
                w: g.panel.w - 40 * k,
                h: plan.back.frame.h - g.back.y - 26 * k,
              }}
              accent={accent}
            />
          </>
        ))}
      {plan.back.kind === 'image' && (
        <CoverImage book={book} ctx={ctx} media={plan.back.media} frame={plan.back.frame} />
      )}

      {/* Vorderseite: Titelbild, Band (verwischte Fortsetzung), Bildstreifen */}
      <CoverImage book={book} ctx={ctx} media={plan.front.media} frame={plan.front.frame} crop={plan.front.crop} />
      <BlurBand book={book} plan={plan} ctx={ctx} rect={plan.front.band} />
      {/* Weißer Grund des Bildstreifens (Fugen und Ränder) bis zur Beschnittkante; im Einschlag daneben das Band */}
      {plan.front.stripBand && <div className="tvb-cover-fill paper" style={rectStyle(plan.front.stripBand)} />}
      {plan.front.stripWrap && <BlurBand book={book} plan={plan} ctx={ctx} rect={plan.front.stripWrap} />}
      {plan.thumbs.map((key, i) => (
        <CoverImage
          key={key}
          book={book}
          ctx={ctx}
          media={key}
          frame={plan.front.strip[i]!}
          className="tvb-cover-thumb"
        />
      ))}

      {/* Rücken */}
      {plan.spine.show && (
        <div className="tvb-cover-spine" style={rectStyle(g.spine)}>
          <div style={{ fontSize: `${spineFont.toFixed(2)}pt` }} data-cover-content="spine">
            {plan.spine.text}
            {plan.spine.year && <span>{plan.spine.year}</span>}
          </div>
        </div>
      )}

      {/* Vorderseite: Titelblock im Band */}
      <div className="tvb-cover-col front" style={rectStyle(frontCol)} data-cover-content="front">
        <h1 className={`tvb-cover-title${title.wrap ? ' wrap' : ''}`} style={{ fontSize: `${title.pt.toFixed(2)}pt` }}>
          {plan.title}
        </h1>
        {plan.subtitle && (
          <p className="tvb-cover-sub" style={{ fontSize: `${(12 * k).toFixed(2)}pt` }}>
            {plan.subtitle}
          </p>
        )}
        {plan.travelers && (
          <p className="tvb-cover-lead" style={{ fontSize: `${(11 * k).toFixed(2)}pt` }}>
            {plan.travelers}
          </p>
        )}
      </div>

      {/* Rückseite: Klappentext, Kennzahlen */}
      <div className="tvb-cover-col back" style={rectStyle(backCol)} data-cover-content="back">
        {plan.back.text ? (
          <p className="tvb-cover-blurb" style={{ fontSize: `${(10.5 * k).toFixed(2)}pt` }}>
            <Runs text={plan.back.text} ctx={ctx} />
          </p>
        ) : (
          plan.back.countries && (
            <p className="tvb-cover-countries" style={{ fontSize: `${(13 * k).toFixed(2)}pt` }}>
              {plan.back.countries}
            </p>
          )
        )}
        {plan.back.stats.length > 0 && (
          <div className="tvb-cover-stats">
            {plan.back.stats.map((s) => (
              <div key={s.label}>
                <span className="v" style={{ fontSize: `${(18 * k).toFixed(2)}pt` }}>
                  {s.value}
                  {s.unit && <span className="u">{s.unit}</span>}
                </span>
                <span className="l">{s.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Barcode-Zone: frei von Inhalt, nicht gefüllt (epubli setzt den Barcode); Prüfung über den Rahmen */}
      <div className="tvb-cover-barcode" style={rectStyle(g.barcode)} data-cover-barcode="" />

      {mode === 'screen' && guides && <CoverGuides plan={plan} />}
    </section>
  );
}

function CoverGuides({ plan }: { plan: CoverPlan }) {
  const g = plan.geometry;
  const b = g.bleed;
  const f1 = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  const est = plan.estimated ? ' (Schätzung)' : '';
  return (
    <div className="tvb-cover-guides" aria-hidden="true">
      {g.folds.map((x, i) => (
        <div key={i} className={`gl v${i === 1 || i === 2 ? ' fold' : ''}`} style={{ left: mm(x) }} />
      ))}
      <div className="gl h" style={{ top: mm(b) }} />
      <div className="gl h" style={{ top: mm(g.sheet.h - b) }} />
      <div className="gsafe" style={rectStyle(g.safeBack)} />
      <div className="gsafe" style={rectStyle(g.safeFront)} />
      <div className="gzone" style={rectStyle(g.barcode)}>
        <span className="gtag in">Barcode</span>
      </div>
      {/* Beschriftungen ohne Überlappung: oben je Deckel mittig, unten Einschlag links/rechts und Rücken mittig.
          Sichtbar bleibt nur, was innerhalb der gestrichelten Beschnitt-/Falzlinien liegt. */}
      <span className="gtag c" style={{ left: mm(g.back.x + g.panel.w / 2), top: mm(b + 1) }}>
        Rückseite {f1(g.panel.w)} mm
      </span>
      <span className="gtag c" style={{ left: mm(g.front.x + g.panel.w / 2), top: mm(b + 1) }}>
        Vorderseite {f1(g.panel.w)} mm
      </span>
      <span className="gtag b" style={{ left: mm(1), top: mm(g.sheet.h - b / 2) }}>
        Einschlag {f1(b)} mm
      </span>
      <span className="gtag r b" style={{ right: mm(1), top: mm(g.sheet.h - b / 2) }}>
        Einschlag {f1(b)} mm
      </span>
      <span className="gtag c b" style={{ left: mm(g.spine.x + g.spine.w / 2), top: mm(g.sheet.h - b / 2) }}>
        Rücken {f1(g.spine.w)} mm{est}
      </span>
    </div>
  );
}

/** Stile des Umschlags (Druck und Bildschirm); Werte aus den Theme-Tokens, alles deckend. */
export const COVER_CSS = `
.tvb-cover {
  position: relative; overflow: hidden; background: ${c.paper}; color: ${c['on-deep']};
  font-family: ${THEME_TOKENS.font.family}; font-kerning: normal;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.tvb-cover-fill { position: absolute; }
.tvb-cover-fill.deep { background: ${c.deep}; }
.tvb-cover-fill.paper { background: ${c.paper}; }
.tvb-cover-fill.map { background: ${c['map-land']}; }
.tvb-cover-noimg { background: ${c['deep-soft']}; }
.tvb-cover-map { position: absolute; display: block; object-fit: cover; }
.tvb-cover .tvb-signature { position: absolute; }
.tvb-cover-spine { position: absolute; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.tvb-cover-spine > div {
  transform: rotate(90deg); white-space: nowrap; display: flex; gap: 5mm; align-items: baseline;
  font-weight: 800; letter-spacing: 0.02em; color: ${c['on-deep']};
}
.tvb-cover-spine span {
  font-size: 0.7em; font-weight: 700; letter-spacing: ${THEME_TOKENS.tracking.kicker};
  text-transform: uppercase; color: ${c['on-deep-muted']};
}
.tvb-cover-col { position: absolute; display: flex; flex-direction: column; }
.tvb-cover-col.front { align-items: center; justify-content: center; text-align: center; }
.tvb-cover-countries { margin: 0; font-weight: 700; line-height: 1.3; color: ${c['on-deep']}; }
.tvb-cover-title {
  margin: 1.6mm 0 0; font-weight: 800; line-height: 0.95; letter-spacing: -0.03em;
  color: ${c['on-deep']}; white-space: nowrap;
}
.tvb-cover-title.wrap { white-space: normal; text-wrap: balance; }
.tvb-cover-sub { margin: 2.2mm 0 0; font-weight: 600; line-height: 1.2; color: ${c['on-deep']}; }
.tvb-cover-lead { margin: 2.6mm 0 0; font-weight: 400; line-height: 1.3; color: ${c['on-deep-muted']}; }
.tvb-cover-blurb { margin: 0; line-height: 1.42; color: ${c['on-deep']}; hyphens: auto; -webkit-hyphens: auto; }
.tvb-cover-stats { display: flex; gap: 5mm; margin-top: auto; padding-top: 6mm; }
.tvb-cover-stats > div {
  flex: 1 1 0; display: flex; flex-direction: column; gap: 1.2mm;
  border-top: 0.25mm solid ${c['on-deep-muted']}; padding-top: 2.4mm;
}
.tvb-cover-stats .v { font-weight: 800; line-height: 1; letter-spacing: -0.02em; color: ${c['on-deep']}; }
.tvb-cover-stats .u { font-size: 0.5em; font-weight: 700; margin-left: 0.8mm; }
.tvb-cover-stats .l {
  font-size: ${THEME_TOKENS.size.kicker}; font-weight: 700; letter-spacing: ${THEME_TOKENS.tracking.kicker};
  text-transform: uppercase; color: ${c['on-deep-muted']};
}
.tvb-cover-barcode { position: absolute; }
.tvb-cover-guides { position: absolute; inset: 0; pointer-events: none; }
.tvb-cover-guides .gl { position: absolute; }
.tvb-cover-guides .gl.v { top: 0; bottom: 0; border-left: 0.3mm dashed #00a3e0; }
.tvb-cover-guides .gl.v.fold { border-left-color: #ff00a8; }
.tvb-cover-guides .gl.h { left: 0; right: 0; border-top: 0.3mm dashed #00a3e0; }
.tvb-cover-guides .gsafe { position: absolute; border: 0.25mm dotted #8fd3f0; box-sizing: border-box; }
.tvb-cover-guides .gzone {
  position: absolute; border: 0.4mm dashed #ff00a8; box-sizing: border-box;
  display: flex; align-items: center; justify-content: center;
}
.tvb-cover-guides .gtag {
  position: absolute; font: 600 6pt ${THEME_TOKENS.font.family}; color: #00a3e0; background: #ffffff;
  padding: 0.3mm 0.8mm; white-space: nowrap;
}
.tvb-cover-guides .gtag.c { transform: translateX(-50%); }
.tvb-cover-guides .gtag.b { transform: translateY(-50%); }
.tvb-cover-guides .gtag.c.b { transform: translate(-50%, -50%); }
.tvb-cover-guides .gtag.in { position: static; color: #ff00a8; max-width: 100%; overflow: hidden; text-overflow: clip; }
`;
