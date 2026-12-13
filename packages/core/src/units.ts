/** Millimeter je Zoll. */
export const MM_PER_INCH = 25.4;
/** PDF-Punkte je Zoll. */
export const PT_PER_INCH = 72;

/** Millimeter in PDF-Punkte (1 pt = 1/72 Zoll). */
export function mmToPt(mm: number): number {
  return (mm / MM_PER_INCH) * PT_PER_INCH;
}

/** PDF-Punkte in Millimeter. */
export function ptToMm(pt: number): number {
  return (pt / PT_PER_INCH) * MM_PER_INCH;
}
