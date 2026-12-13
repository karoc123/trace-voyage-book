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
/** Anteil der Deckelhöhe für Bild/Karte oben; darunter liegt das durchgehende dunkle Band. */
export const COVER_IMAGE_SHARE = 0.6;
/** Anzahl Bilder im Bildstreifen der Vorderseite. */
export const COVER_THUMBS = 5;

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
  /** Unterkante des Bildbereichs oben (Beginn des dunklen Bandes). */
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
  };
  title: string;
  subtitle: string;
  kicker: string;
  travelers: string;
  thumbs: string[];
  spine: { text: string; year: string; show: boolean; minMm: number };
  back: {
    kind: Cover['back']['kind'];
    media?: string;
    frame: RectMm;
    text: string;
    stats: { value: string; unit?: string; label: string }[];
  };
};

const MONTH_YEAR = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const NUMBER = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

function monthRange(start?: string, end?: string): string {
  const d = (iso?: string) =>
    iso && !Number.isNaN(Date.parse(iso)) ? new Date(`${iso.slice(0, 10)}T00:00:00Z`) : null;
  const a = d(start);
  const z = d(end);
  if (!a) return '';
  const sa = MONTH_YEAR.format(a);
  const sz = z ? MONTH_YEAR.format(z) : sa;
  if (sa === sz) return sa;
  if (a.getUTCFullYear() === z!.getUTCFullYear()) {
    return `${new Intl.DateTimeFormat('de-DE', { month: 'long', timeZone: 'UTC' }).format(a)} – ${sz}`;
  }
  return `${sa} – ${sz}`;
}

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

/** Titelbild-Vorschlag: Titelbild des Trips, sonst Bild der Titelseite, sonst erstes Hauptbild (quer bevorzugt). */
export function suggestFrontMedia(book: Book, trip: TripDetail): string | undefined {
  if (trip.titleImage) return tripMediaKey(trip.titleImage.name);
  const titlePage = book.pages.find((p) => p.kind === 'title');
  const slot = titlePage && Object.values(titlePage.slots).find((s) => s.type === 'image');
  if (slot?.type === 'image') return slot.media;
  const list = heroes(book, trip);
  return (list.find((m) => m.width > m.height) ?? list[0])?.key;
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

/** Gleichmäßig über die Reise verteilte Hauptbilder für den Bildstreifen (ohne das Titelbild). */
export function suggestThumbs(
  book: Book,
  trip: TripDetail,
  exclude: (string | undefined)[],
  n = COVER_THUMBS,
): string[] {
  const list = heroes(book, trip).filter((m) => !exclude.includes(m.key));
  if (list.length <= n) return list.map((m) => m.key);
  return Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]!.key);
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
  const frontFrame: RectMm = { x: g.frontBleed.x, y: 0, w: g.frontBleed.w, h: g.bandTop };
  let dpi: number | undefined;
  const item = frontKey ? media.get(frontKey) : undefined;
  if (item) {
    const focal = book.media[frontKey!]?.focal ?? item.focal;
    dpi = fitImage({ frame: frontFrame, image: item, focal, zoom: crop.zoom, offset: crop.offset }).dpi;
  }

  const range = tripDateRange(trip);
  const when = monthRange(range.start, range.end);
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
    },
    title: book.title,
    subtitle: book.subtitle,
    kicker: when ? `Ein Reisebuch · ${when}` : 'Ein Reisebuch',
    travelers: book.travelers.map((t) => t.name).join(' & '),
    thumbs,
    spine: { text: spineText, year, show: !!spineText && dims.spineMm >= minMm, minMm },
    back: {
      kind: backKind,
      ...(backMedia ? { media: backMedia } : {}),
      frame: { x: 0, y: 0, w: g.backBleed.w, h: backKind === 'plain' ? 0 : g.bandTop },
      text: c.back.text.trim() || suggestBlurb(trip),
      stats: coverStats(trip),
    },
  };
}
