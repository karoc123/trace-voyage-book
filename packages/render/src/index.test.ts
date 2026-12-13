import { describe, expect, it } from 'vitest';
import { formatDayRange, mm } from './index.ts';

describe('mm', () => {
  it('formatiert Millimeter als CSS-Länge', () => {
    expect(mm(211)).toBe('211mm');
    expect(mm(1 / 3)).toBe('0.333mm');
  });
});

describe('formatDayRange', () => {
  it('schreibt mehrtägige Einträge mit Wochentagen, Monat nur einmal', () => {
    expect(formatDayRange('2025-06-02', '2025-06-03')).toBe('Mo 2. – Di 3. Juni 2025');
  });
  it('nennt beide Monate über eine Monatsgrenze und beide Jahre über einen Jahreswechsel', () => {
    expect(formatDayRange('2025-06-30', '2025-07-01')).toBe('Mo 30. Juni – Di 1. Juli 2025');
    expect(formatDayRange('2025-12-31', '2026-01-01')).toBe('Mi 31. Dezember 2025 – Do 1. Januar 2026');
  });
});
