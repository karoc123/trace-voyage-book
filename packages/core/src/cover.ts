// Umschlag (PLAN.md 2.1, 4, 6.5; Phase 6): Maße, Geometrie des Bogens und automatischer Vorschlag.
//
// Der Umschlag ist eine eigene PDF-Datei: Rückseite + Rücken + Vorderseite auf einem Bogen, rundum
// mit Beschnitt bzw. Einschlag. Die verbindlichen Maße liefert nur der epubli-Coverrechner
// (epubli.de/preise) je Format, Papier und Seitenzahl. Ohne eingetragene Werte rechnet die App mit
// einer *Schätzung* (`estimateCoverDims`); dann ist der Cover-Export gesperrt.

import type { Book, Cover } from './book.ts';
import { entryImages } from './autoBook.ts';
import { getFormat, type FormatPreset } from './formats.ts';
import { fitImage, dpiLevel, type DpiLevel } from './imageFit.ts';
import type { RectMm } from './layouts.ts';
import { mediaIndex, tripMediaKey } from './placements.ts';
import { inlinesToText } from './text.ts';
import type { MediaItem, TripDetail } from './trip.ts';
import { tripCountriesDe, tripDateRange, tripDayCount } from './tripFacts.ts';
import { tripNumbers } from './tripStats.ts';

export type CoverDims = NonNullable<Cover['dims']>;
export type CoverCrop = { zoom: number; offset: { x: number; y: number } };

/** Link zum Coverrechner (Hinweis im Editor). */
export const COVER_CALCULATOR_URL = 'https://www.epubli.com/preise';

/**
 * Annahmen der Schätzung (nicht bestätigt, PLAN.md 12): Hardcover mit 18 mm Einschlag rundum wie im
 * Mockup 01, Deckel so groß wie das Endformat, Rücken = Blattstärke × Blätter + 6 mm Deckelzugabe.
 */
export const COVER_ESTIMATE = {
  turnInMm: 18,
  boardAllowanceMm: 6,
  /** Blattstärke (ein Blatt = zwei Seiten) je Papier in mm, Erfahrungswerte für mattes Bilderdruckpapier. */
  sheetMm: { '90g': 0.1, '150g': 0.16, '170g': 0.18, '250g': 0.27 } as Record<string, number>,
  defaultSheetMm: 0.18,
} as const;

/** Rückentext erst ab dieser Rückenbreite (Standard, im Buch über `cover.spineMinMm` einstellbar). */
export const SPINE_TEXT_MIN_MM = 6;
/** Abstand von Inhalt und Barcode-Zone zum Rand der sichtbaren Deckelfläche. */
export const COVER_SAFE_MM = 12;
/** Anteil der Deckelhöhe für Bild/Karte oben; darunter Bildstreifen und Band (vorn) bzw. dunkles Band (hinten). */
export const COVER_IMAGE_SHARE = 0.62;
/** Anzahl Bilder im geschlossenen Bildstreifen der Vorderseite. */
export const COVER_THUMBS = 10;
/** Weiße Fuge zwischen den Bildern des Streifens und darüber/darunter (mm, bei 205 mm Deckelbreite). */
export const COVER_STRIP_GAP_MM = 1;
/**
 * Weißer Rand links (am Falz zum Rücken) und rechts (an der Beschnittkante) des Bildstreifens, gleich
 * breit (mm, bei 205 mm Deckelbreite). Die Bilder bleiben so auf der sichtbaren Deckelfläche.
 */
export const COVER_STRIP_MARGIN_MM = 3;

const round1 = (n: number) => Math.round(n * 10) / 10;
const roundHalf = (n: number) => Math.round(n * 2) / 2;

/** Geschätzte Rückenbreite (mm, auf 0,5 mm gerundet). */
export function estimateSpineMm(pages: number, paperId: string): number {
  const sheet = COVER_ESTIMATE.sheetMm[paperId] ?? COVER_ESTIMATE.defaultSheetMm;
  return roundHalf((Math.max(0, pages) / 2) * sheet + COVER_ESTIMATE.boardAllowanceMm);
}

/** Geschätzte Covermaße für Format, Seitenzahl und Papier – nur Vorschau, nie für den Export. */
export function estimateCoverDims(format: FormatPreset, pages: number, paperId: string): CoverDims {
  const spineMm = estimateSpineMm(pages, paperId);
  const b = COVER_ESTIMATE.turnInMm;
  return {
    totalWmm: round1(2 * format.trimMm.w + spineMm + 2 * b),
    totalHmm: round1(format.trimMm.h + 2 * b),
    spineMm,
    bleedMm: b,
  };
}

/** Eingetragene Maße oder Schätzung. */
export function effectiveCoverDims(book: Book): { dims: CoverDims; estimated: boolean } {
  if (book.cover.dims) return { dims: book.cover.dims, estimated: false };
  return {
    dims: estimateCoverDims(getFormat(book.formatId), book.pages.length, book.paper),
    estimated: true,
  };
}

export type CoverGeometry = {
  /** Ganzer Bogen inklusive Beschnitt/Einschlag (mm). */
  sheet: { w: number; h: number };
  bleed: number;
  /** Sichtbare Deckelfläche (Endformat des Umschlags) je Seite. */
  panel: { w: number; h: number };
  back: RectMm;
  spine: RectMm;
  front: RectMm;
  /** Deckelfläche samt äußerem Beschnitt (für randabfallende Bilder). */
  backBleed: RectMm;
  frontBleed: RectMm;
  /** Senkrechte Linien: Beschnitt links, Falz Rückseite/Rücken, Falz Rücken/Vorderseite, Beschnitt rechts. */
  folds: [number, number, number, number];
  /** Barcode-Zone unten links auf der Rückseite. */
  barcode: RectMm;
  safeBack: RectMm;
  safeFront: RectMm;
  /** Unterkante des Bildbereichs oben (vorn Beginn des Bildstreifens, hinten des dunklen Bandes). */
  bandTop: number;
};

export function coverGeometry(dims: CoverDims, format: FormatPreset): CoverGeometry {
  const b = dims.bleedMm;
  const pw = (dims.totalWmm - dims.spineMm - 2 * b) / 2;
  const ph = dims.totalHmm - 2 * b;
  const back: RectMm = { x: b, y: b, w: pw, h: ph };
  const spine: RectMm = { x: b + pw, y: b, w: dims.spineMm, h: ph };
  const front: RectMm = { x: b + pw + dims.spineMm, y: b, w: pw, h: ph };
  const s = COVER_SAFE_MM;
  const z = format.barcodeZoneCoverMm;
  return {
    sheet: { w: dims.totalWmm, h: dims.totalHmm },
    bleed: b,
    panel: { w: pw, h: ph },
    back,
    spine,
    front,
    backBleed: { x: 0, y: 0, w: b + pw, h: dims.totalHmm },
    frontBleed: { x: front.x, y: 0, w: pw + b, h: dims.totalHmm },
    folds: [b, b + pw, b + pw + dims.spineMm, dims.totalWmm - b],
    barcode: { x: b + s, y: b + ph - s - z.h, w: z.w, h: z.h },
    safeBack: { x: b + s, y: b + s, w: pw - 2 * s, h: ph - 2 * s },
    safeFront: { x: front.x + s, y: b + s, w: pw - 2 * s, h: ph - 2 * s },
    bandTop: round1(b + ph * COVER_IMAGE_SHARE),
  };
}

/**
 * Plausibilität eingetragener Maße: Die Deckelfläche muss ungefähr dem Endformat entsprechen
 * (Hardcover-Deckel stehen ein paar Millimeter über). Liefert Meldungen, leer = plausibel.
 */
export function coverDimsIssues(dims: CoverDims, format: FormatPreset): string[] {
  const issues: string[] = [];
  const g = coverGeometry(dims, format);
  const { w, h } = format.trimMm;
  if (g.panel.w < w - 1 || g.panel.w > w + 20) {
    issues.push(`Deckelbreite ${round1(g.panel.w)} mm passt nicht zum Endformat ${w} mm`);
  }
  if (g.panel.h < h - 1 || g.panel.h > h + 20) {
    issues.push(`Deckelhöhe ${round1(g.panel.h)} mm passt nicht zum Endformat ${h} mm`);
  }
  if (dims.spineMm > 80) issues.push(`Rücken ${dims.spineMm} mm ist unplausibel breit`);
  if (dims.bleedMm > 30) issues.push(`Beschnitt/Einschlag ${dims.bleedMm} mm ist unplausibel groß`);
  return issues;
}

export const intersects = (a: RectMm, b: RectMm) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// ---------------------------------------------------------------------------------------------
// Vorschlag

export type CoverPlan = {
  dims: CoverDims;
  estimated: boolean;
  geometry: CoverGeometry;
  format: FormatPreset;
  front: {
    /** Bildschlüssel (`<entryId>/<name>` bzw. `/<name>` fürs Titelbild des Trips). */
    media?: string;
    crop: CoverCrop;
    /** Bereich des Titelbilds (mm, Bogenkoordinaten). */
    frame: RectMm;
    /** Effektive Auflösung des Titelbilds im Druck. */
    dpi?: number;
    dpiLevel?: DpiLevel;
    /** Band unter dem Bildstreifen: verwischte, abgedunkelte Fortsetzung des Titelbilds. */
    band: RectMm;
    /** Bereich für Titel, Untertitel und Reisende (im Band, zentriert). */
    titleBox: RectMm;
    /**
     * Rahmen der Bilder im Bildstreifen (gleich viele wie `thumbs`): quadratisch, gleich groß, nur auf
     * der sichtbaren Vorderseite, links und rechts gleicher Rand, dazwischen gleiche Fugen.
     */
    strip: RectMm[];
    /** Weißer Grund des Bildstreifens (Ränder und Fugen): genau die sichtbare Vorderseite, Falz bis Beschnittkante. */
    stripBand?: RectMm;
    /** Einschlag rechts neben dem Bildstreifen: Fortsetzung des Bands als Hintergrund, kein Bild. */
    stripWrap?: RectMm;
  };
  title: string;
  subtitle: string;
  travelers: string;
  thumbs: string[];
  spine: { text: string; year: string; show: boolean; minMm: number };
  back: {
    kind: Cover['back']['kind'];
    media?: string;
    frame: RectMm;
    /** Klappentext; ohne Reisebeschreibung leer (dann rücken Länder und Kennzahlen nach oben). */
    text: string;
    /** Länderzeile, wenn kein Klappentext da ist. */
    countries: string;
    /** Spalte für Klappentext und Kennzahlen rechts neben der Barcode-Zone. */
    column: RectMm;
    stats: { value: string; unit?: string; label: string }[];
  };
};

const NUMBER = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

/** Ohne Emoji und Steuerzeichen (Rücken und Titel als reiner Text). */
const plain = (s: string) =>
  s
    .replace(/\p{Extended_Pictographic}|\u{FE0F}|\u{200D}|[\u{1F1E6}-\u{1F1FF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Klappentext-Vorschlag: Anfang der Reisebeschreibung (ganze Sätze, höchstens ~260 Zeichen). */
export function suggestBlurb(trip: TripDetail, max = 260): string {
  const text = plain(
    trip.descriptionBlocks
      .map((b) => ('inlines' in b && Array.isArray(b.inlines) ? inlinesToText(b.inlines) : ''))
      .join(' '),
  );
  if (!text) return '';
  if (text.length <= max) return text;
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [];
  let out = '';
  for (const s of sentences) {
    if ((out + s).trim().length > max) break;
    out += s;
  }
  if (out.trim()) return out.trim();
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).trimEnd()} …`;
}

/** Hauptbilder der eingeschlossenen Einträge in Buchreihenfolge. */
function heroes(book: Book, trip: TripDetail): (MediaItem & { key: string })[] {
  const out: (MediaItem & { key: string })[] = [];
  for (const e of trip.entries) {
    if (!(book.entries[e.id]?.included ?? true)) continue;
    const hero = entryImages(book, e).find((m) => m.hero);
    if (hero) out.push(hero);
  }
  return out;
}

/** Rahmen des Titelbilds auf der Vorderseite (für Vorschlag und Plan). */
function frontFrameOf(g: CoverGeometry): RectMm {
  return { x: g.frontBleed.x, y: 0, w: g.frontBleed.w, h: g.bandTop };
}

export type FrontScore = { key: string; score: number; dpi: number; reasons: string[] };

/**
 * Bewertet ein Bild als Titelbild: quer und passend zum Bildrahmen, hoch aufgelöst, Motiv (Fokuspunkt)
 * nicht am Rand, mittlere Helligkeit mit Kontrast. Titelbild des Trips und Hauptbilder bekommen
 * einen Bonus, sind aber nur ein Kriterium.
 */
export function scoreFrontImage(
  item: MediaItem & { key: string },
  frame: RectMm,
  format: FormatPreset,
  bonus: { tripTitle?: boolean; hero?: boolean } = {},
): FrontScore {
  const reasons: string[] = [];
  let score = 0;
  const aspect = item.width / item.height;
  const frameAspect = frame.w / frame.h;
  // Format: quer und nah am Rahmen (wenig Beschnitt)
  if (aspect < 1) {
    score -= 4;
    reasons.push('hochkant');
  } else {
    const loss = 1 - Math.min(aspect, frameAspect) / Math.max(aspect, frameAspect);
    score += 2 - 4 * loss;
    reasons.push(`quer (Beschnitt ${Math.round(loss * 100)} %)`);
  }
  // Auflösung im Rahmen
  const fit = fitImage({ frame, image: item, focal: item.focal });
  const level = dpiLevel(fit.dpi, format);
  score += level === 'ok' ? Math.min(2, 1 + (fit.dpi - format.dpiWarn) / 150) : level === 'warn' ? -1 : -6;
  reasons.push(`${Math.round(fit.dpi)} dpi`);
  // Motiv: Fokuspunkt nicht am Rand (sonst schneidet der Rahmen das Motiv an)
  const off = Math.max(Math.abs(item.focal.x - 0.5), Math.abs(item.focal.y - 0.5));
  score -= Math.max(0, off - 0.2) * 5;
  // Helligkeit und Kontrast (vom Server gemessen, falls vorhanden)
  if (item.luma !== undefined) {
    const l = item.luma;
    if (l < 0.18 || l > 0.85) {
      score -= 2.5;
      reasons.push(l < 0.18 ? 'sehr dunkel' : 'sehr hell');
    } else if (l < 0.28 || l > 0.75) score -= 0.8;
    else score += 0.8;
  }
  if (item.contrast !== undefined) score += Math.min(1, Math.max(-1, (item.contrast - 0.16) * 8));
  if (bonus.tripTitle) {
    score += 1.5;
    reasons.push('Titelbild der Reise');
  }
  if (bonus.hero) score += 0.5;
  return { key: item.key, score, dpi: fit.dpi, reasons };
}

/** Bewertete Kandidaten fürs Titelbild (bestes zuerst). */
export function rankFrontImages(book: Book, trip: TripDetail, dims?: CoverDims): FrontScore[] {
  const format = getFormat(book.formatId);
  const frame = frontFrameOf(coverGeometry(dims ?? effectiveCoverDims(book).dims, format));
  const out: FrontScore[] = [];
  if (trip.titleImage) {
    const key = tripMediaKey(trip.titleImage.name);
    out.push(scoreFrontImage({ ...trip.titleImage, key }, frame, format, { tripTitle: true }));
  }
  for (const e of trip.entries) {
    if (!(book.entries[e.id]?.included ?? true)) continue;
    for (const m of entryImages(book, e)) out.push(scoreFrontImage(m, frame, format, { hero: m.hero }));
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Titelbild-Vorschlag: das am besten bewertete Bild (siehe `scoreFrontImage`). */
export function suggestFrontMedia(book: Book, trip: TripDetail): string | undefined {
  return rankFrontImages(book, trip)[0]?.key;
}

/** Auswahl fürs Titelbild im Editor: Titelbild des Trips, dann alle Bilder der eingeschlossenen Einträge. */
export function coverImageChoices(book: Book, trip: TripDetail): string[] {
  const out: string[] = [];
  if (trip.titleImage) out.push(tripMediaKey(trip.titleImage.name));
  for (const e of trip.entries) {
    if (!(book.entries[e.id]?.included ?? true)) continue;
    for (const m of entryImages(book, e)) if (!out.includes(m.key)) out.push(m.key);
  }
  return out;
}

const spread = <T>(list: T[], n: number): T[] =>
  list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]!);

/** Eignung als kleines Streifenbild: nicht sehr dunkel/hell, etwas Kontrast; Hauptbild leicht bevorzugt. */
function thumbScore(m: MediaItem & { hero?: boolean }): number {
  let score = m.hero ? 0.3 : 0;
  if (m.luma !== undefined) {
    if (m.luma < 0.2 || m.luma > 0.85) score -= 2;
    else if (m.luma < 0.3 || m.luma > 0.75) score -= 0.6;
  }
  if (m.contrast !== undefined) score += Math.min(0.8, Math.max(-0.8, (m.contrast - 0.16) * 6));
  return score;
}

/**
 * Bilder für den Bildstreifen, gleichmäßig über die Reise verteilt (ohne Titel- und Rückseitenbild):
 * je Eintrag das am besten geeignete Bild (meist das Hauptbild, aber kein sehr dunkles oder flaues);
 * reichen die Einträge nicht, kommen weitere gut geeignete Bilder in Buchreihenfolge dazu.
 */
export function suggestThumbs(
  book: Book,
  trip: TripDetail,
  exclude: (string | undefined)[],
  n = COVER_THUMBS,
): string[] {
  const all: (MediaItem & { key: string; hero?: boolean; score: number })[] = [];
  const best: string[] = [];
  for (const e of trip.entries) {
    if (!(book.entries[e.id]?.included ?? true)) continue;
    const items = entryImages(book, e)
      .filter((m) => !exclude.includes(m.key))
      .map((m) => ({ ...m, score: thumbScore(m) }));
    if (items.length === 0) continue;
    all.push(...items);
    best.push(items.reduce((a, b) => (b.score > a.score ? b : a)).key);
  }
  if (best.length >= n) return spread(best, n);
  const chosen = new Set(best);
  const rest = all.filter((m) => !chosen.has(m.key));
  const good = rest.filter((m) => m.score > -1);
  const pool = good.length >= n - chosen.size ? good : rest;
  for (const m of spread(pool, n - chosen.size)) chosen.add(m.key);
  return all.filter((m) => chosen.has(m.key)).map((m) => m.key);
}

/** Kennzahlen für die Rückseite. */
export function coverStats(trip: TripDetail): CoverPlan['back']['stats'] {
  const stats: CoverPlan['back']['stats'] = [];
  const days = tripDayCount(trip);
  if (days > 0) stats.push({ value: String(days), label: days === 1 ? 'Tag' : 'Tage' });
  const countries = tripCountriesDe(trip).length;
  if (countries > 0) stats.push({ value: String(countries), label: countries === 1 ? 'Land' : 'Länder' });
  const km = tripNumbers(trip).totalKm;
  if (km !== undefined && km >= 1) stats.push({ value: NUMBER.format(km), unit: 'km', label: 'unterwegs' });
  if (stats.length < 3) {
    const n = trip.entries.length;
    if (n > 0) stats.push({ value: String(n), label: n === 1 ? 'Etappe' : 'Etappen' });
  }
  return stats.slice(0, 3);
}

/**
 * Automatischer Vorschlag, überlagert mit den Einstellungen aus `book.cover`: was im Buch gesetzt
 * ist, gilt; der Rest wird aus Trip und Buch abgeleitet. Rein, ohne Seiteneffekte.
 */
export function resolveCover(book: Book, trip: TripDetail): CoverPlan {
  const format = getFormat(book.formatId);
  const { dims, estimated } = effectiveCoverDims(book);
  const g = coverGeometry(dims, format);
  const media = mediaIndex(trip);
  const c = book.cover;

  const frontKey = c.frontMedia && media.has(c.frontMedia) ? c.frontMedia : suggestFrontMedia(book, trip);
  const crop: CoverCrop = c.frontCrop ?? { zoom: 1, offset: { x: 0, y: 0 } };
  const frontFrame = frontFrameOf(g);
  let dpi: number | undefined;
  const item = frontKey ? media.get(frontKey) : undefined;
  if (item) {
    const focal = book.media[frontKey!]?.focal ?? item.focal;
    dpi = fitImage({ frame: frontFrame, image: item, focal, zoom: crop.zoom, offset: crop.offset }).dpi;
  }

  const range = tripDateRange(trip);
  const year = range.start?.slice(0, 4) ?? '';
  const minMm = c.spineMinMm ?? SPINE_TEXT_MIN_MM;
  const spineText = plain(c.spineText || book.title);

  const backKind = c.back.kind;
  const backMedia =
    backKind === 'image'
      ? c.back.media && media.has(c.back.media)
        ? c.back.media
        : heroes(book, trip)
            .filter((m) => m.key !== frontKey)
            .at(-1)?.key
      : undefined;
  const thumbs = c.thumbStrip ? suggestThumbs(book, trip, [frontKey, backMedia]) : [];

  // Vorderseite: Bild oben, Bildstreifen auf weißem Grund, Band mit Titel bis unten (Maße für 205 mm Breite)
  const k = g.panel.w / 205;
  const gap = COVER_STRIP_GAP_MM * k;
  const margin = COVER_STRIP_MARGIN_MM * k;
  const strip: RectMm[] = [];
  let bandY = g.bandTop;
  let stripBand: RectMm | undefined;
  let stripWrap: RectMm | undefined;
  if (thumbs.length > 0) {
    // Wie im Vorbild: gleich große Quadrate nur auf der sichtbaren Vorderseite (Falz bis Beschnittkante),
    // links und rechts derselbe weiße Rand, dazwischen gleiche Fugen. Der weiße Grund endet an der
    // Beschnittkante; im Einschlag daneben läuft das Band als Hintergrund hoch.
    const n = thumbs.length;
    const tw = (g.panel.w - 2 * margin - gap * (n - 1)) / n;
    const y = g.bandTop + gap;
    thumbs.forEach((_, i) => strip.push({ x: g.front.x + margin + i * (tw + gap), y, w: tw, h: tw }));
    bandY = y + tw + gap;
    stripBand = { x: g.front.x, y: g.bandTop, w: g.panel.w, h: bandY - g.bandTop };
    const trim = g.front.x + g.panel.w;
    if (g.sheet.w > trim) stripWrap = { x: trim, y: g.bandTop, w: g.sheet.w - trim, h: bandY - g.bandTop };
  }
  const band: RectMm = { x: g.front.x, y: bandY, w: g.sheet.w - g.front.x, h: g.sheet.h - bandY };
  const padX = 15 * k;
  const titleBox: RectMm = {
    x: g.front.x + padX,
    y: bandY + 6 * k,
    w: g.panel.w - 2 * padX,
    h: g.front.y + g.panel.h - 9 * k - (bandY + 6 * k),
  };

  // Rückseite: Spalte rechts neben der Barcode-Zone
  const backX = g.barcode.x + g.barcode.w + 10 * k;
  const column: RectMm = {
    x: backX,
    y: g.bandTop + 11 * k,
    w: g.back.x + g.panel.w - 15 * k - backX,
    h: g.back.y + g.panel.h - 14 * k - (g.bandTop + 11 * k),
  };
  const blurb = c.back.text.trim() || suggestBlurb(trip);

  return {
    dims,
    estimated,
    geometry: g,
    format,
    front: {
      ...(frontKey ? { media: frontKey } : {}),
      crop,
      frame: frontFrame,
      ...(dpi !== undefined ? { dpi, dpiLevel: dpiLevel(dpi, format) } : {}),
      band,
      titleBox,
      strip,
      ...(stripBand ? { stripBand } : {}),
      ...(stripWrap ? { stripWrap } : {}),
    },
    title: book.title,
    subtitle: book.subtitle,
    travelers: book.travelers.map((t) => t.name).join(' & '),
    thumbs,
    spine: { text: spineText, year, show: !!spineText && dims.spineMm >= minMm, minMm },
    back: {
      kind: backKind,
      ...(backMedia ? { media: backMedia } : {}),
      frame: { x: 0, y: 0, w: g.backBleed.w, h: backKind === 'plain' ? 0 : g.bandTop },
      text: blurb,
      countries: blurb ? '' : tripCountriesDe(trip).join(' · '),
      column,
      stats: coverStats(trip),
    },
  };
}
