import { describe, expect, it } from 'vitest';
import { mmToPt, ptToMm } from './units.ts';

describe('units', () => {
  it('rechnet die Quadrat-Seite inkl. Beschnitt (211 mm) in 598,11 pt um', () => {
    expect(mmToPt(211)).toBeCloseTo(598.11, 2);
  });

  it('ist umkehrbar', () => {
    expect(ptToMm(mmToPt(205))).toBeCloseTo(205, 10);
  });
});
