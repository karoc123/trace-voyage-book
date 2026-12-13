// Format-Presets für epubli (PLAN.md 2.1). Alle Druckmaße des Buchs kommen von hier.
//
// Bestätigt (epubli.com, Stand 2026-12-13): Endformate, 3 mm Beschnitt rundum, mindestens 36 Seiten,
// Vielfaches von 4, Bildband nur 250 g mit 36–444 Seiten.
// NICHT bestätigt und daher nur Startwerte (PLAN.md 12, Punkt 5): Sicherheitsränder/Bundsteg,
// Barcode-Zonen, Maximalumfang je Papier beim Quadrat und ob 250 g fürs Quadrat angeboten wird.

import { z } from 'zod';
import { mmToPt } from './units.ts';

export const FORMAT_IDS = ['epubli-quadrat-205', 'epubli-bildband-300x294'] as const;
export const FormatIdSchema = z.enum(FORMAT_IDS);
export type FormatId = z.infer<typeof FormatIdSchema>;

export type Paper = { id: string; label: string; maxPages: number };

export type FormatPreset = {
  id: FormatId;
  label: string;
  /** Endformat (beschnitten), Breite × Höhe in mm. */
  trimMm: { w: number; h: number };
  /** Beschnittzugabe je Seite in mm (rundum). */
  bleedMm: number;
  /** Sicherheitsabstand vom Endformat-Rand; innen = Bund. */
  safeMm: { outer: number; inner: number; top: number; bottom: number };
  minPages: number;
  pageMultiple: number;
  maxPages: number;
  /** Freizuhaltende Fläche unten rechts auf der letzten Innenseite. */
  barcodeZoneInteriorMm: { w: number; h: number };
  /** Freizuhaltende Fläche unten links auf der Cover-Rückseite. */
  barcodeZoneCoverMm: { w: number; h: number };
  /** Unter diesem effektiven dpi-Wert gibt es eine Warnung (gelb). */
  dpiWarn: number;
  /** Unter diesem effektiven dpi-Wert gilt ein Bild als zu klein (rot). */
  dpiBad: number;
  papers: Paper[];
  defaultPaper: string;
};

export const FORMAT_PRESETS: Record<FormatId, FormatPreset> = {
  'epubli-quadrat-205': {
    id: 'epubli-quadrat-205',
    label: 'Quadrat 20,5 × 20,5 cm',
    trimMm: { w: 205, h: 205 },
    bleedMm: 3,
    safeMm: { outer: 12, inner: 18, top: 12, bottom: 14 },
    minPages: 36,
    pageMultiple: 4,
    maxPages: 444,
    barcodeZoneInteriorMm: { w: 40, h: 25 },
    barcodeZoneCoverMm: { w: 50, h: 35 },
    dpiWarn: 150,
    dpiBad: 100,
    // Maximalumfänge sind Platzhalter, bis sie aus dem epubli-Rechner übernommen sind.
    papers: [
      { id: '90g', label: '80–90 g matt', maxPages: 444 },
      { id: '150g', label: '140–150 g matt', maxPages: 444 },
      { id: '170g', label: '170 g matt', maxPages: 444 },
      // Ob epubli 250 g fürs Quadrat anbietet, ist nicht bestätigt.
      { id: '250g', label: '250 g matt (nicht bestätigt)', maxPages: 444 },
    ],
    defaultPaper: '170g',
  },
  'epubli-bildband-300x294': {
    id: 'epubli-bildband-300x294',
    label: 'Bildband 30 × 29,4 cm',
    trimMm: { w: 300, h: 294 },
    bleedMm: 3,
    safeMm: { outer: 14, inner: 20, top: 14, bottom: 16 },
    minPages: 36,
    pageMultiple: 4,
    maxPages: 444,
    barcodeZoneInteriorMm: { w: 40, h: 25 },
    barcodeZoneCoverMm: { w: 50, h: 35 },
    dpiWarn: 150,
    dpiBad: 100,
    papers: [{ id: '250g', label: '250 g matt', maxPages: 444 }],
    defaultPaper: '250g',
  },
};

export function getFormat(id: FormatId): FormatPreset {
  return FORMAT_PRESETS[id];
}

/** Papier-Standard je Format. */
export const DEFAULT_PAPER: Record<FormatId, string> = {
  'epubli-quadrat-205': FORMAT_PRESETS['epubli-quadrat-205'].defaultPaper,
  'epubli-bildband-300x294': FORMAT_PRESETS['epubli-bildband-300x294'].defaultPaper,
};

/** Größe einer PDF-Seite (Endformat + Beschnitt rundum) in mm. */
export function pageSizeMm(format: FormatPreset): { w: number; h: number } {
  return { w: format.trimMm.w + 2 * format.bleedMm, h: format.trimMm.h + 2 * format.bleedMm };
}

/** Größe einer PDF-Seite in pt, auf 2 Nachkommastellen gerundet (Quadrat: 598,11 pt). */
export function pageSizePt(format: FormatPreset): { w: number; h: number } {
  const { w, h } = pageSizeMm(format);
  return { w: Math.round(mmToPt(w) * 100) / 100, h: Math.round(mmToPt(h) * 100) / 100 };
}

export type PageCountIssue = 'too-few' | 'not-multiple' | 'too-many';

/** Prüft eine Seitenzahl gegen Minimum, Vielfaches und Maximum (Papier, sonst Format). */
export function pageCountIssues(format: FormatPreset, pages: number, paperId?: string): PageCountIssue[] {
  const issues: PageCountIssue[] = [];
  if (pages < format.minPages) issues.push('too-few');
  if (pages % format.pageMultiple !== 0) issues.push('not-multiple');
  const paper = format.papers.find((p) => p.id === paperId);
  if (pages > (paper?.maxPages ?? format.maxPages)) issues.push('too-many');
  return issues;
}

/** Seite 1 ist rechts; gerade Seitenzahlen (1-basiert) liegen links. */
export function pageSide(pageIndex: number): 'left' | 'right' {
  return pageIndex % 2 === 0 ? 'right' : 'left';
}
