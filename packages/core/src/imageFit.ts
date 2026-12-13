// Einpassen eines Bildes in einen Rahmen („cover“) mit Fokuspunkt, Zoom und Verschiebung.
// Editor und Druck nutzen dieselbe Rechnung; das Ergebnis sind echte mm relativ zum Rahmen.

import type { FocalPoint } from './trip.ts';
import { MM_PER_INCH } from './units.ts';

export type ImageFit = {
  /** Lage und Größe des ganzen Bildes relativ zur linken oberen Ecke des Rahmens, in mm. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Effektive Auflösung im Druck. */
  dpi: number;
};

export type FitInput = {
  frame: { w: number; h: number };
  image: { width: number; height: number };
  focal?: FocalPoint | undefined;
  /** ≥ 1; 1 = Rahmen gerade gefüllt. */
  zoom?: number | undefined;
  /**
   * Verschiebung des Bildmittelpunkts in Bildanteilen (0..1), wird zum Fokuspunkt addiert.
   * Phase 4 (Ausschnittmodus) schreibt diesen Wert.
   */
  offset?: { x: number; y: number } | undefined;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function fitImage(input: FitInput): ImageFit {
  const { frame, image } = input;
  const zoom = Math.max(1, input.zoom ?? 1);
  const scale = Math.max(frame.w / image.width, frame.h / image.height) * zoom; // mm je Pixel
  const w = image.width * scale;
  const h = image.height * scale;
  const fx = clamp((input.focal?.x ?? 0.5) + (input.offset?.x ?? 0), 0, 1);
  const fy = clamp((input.focal?.y ?? 0.5) + (input.offset?.y ?? 0), 0, 1);
  // Fokuspunkt möglichst in die Rahmenmitte, ohne dass Ränder sichtbar werden.
  const x = clamp(frame.w / 2 - fx * w, frame.w - w, 0);
  const y = clamp(frame.h / 2 - fy * h, frame.h - h, 0);
  return { x, y, w, h, dpi: image.width / (w / MM_PER_INCH) };
}

export type DpiLevel = 'ok' | 'warn' | 'bad';

export function dpiLevel(dpi: number, thresholds: { dpiWarn: number; dpiBad: number }): DpiLevel {
  if (dpi < thresholds.dpiBad) return 'bad';
  if (dpi < thresholds.dpiWarn) return 'warn';
  return 'ok';
}
