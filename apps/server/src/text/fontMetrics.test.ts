import { BODY_TEXT, estimateMeasure, lineHeightMm, type TextBlock } from '@tvb/core';
import { describe, expect, it } from 'vitest';
import { figtreeMeasure } from './fontMetrics.ts';
import { travelerSlug } from '../books/generate.ts';

const para = (text: string): TextBlock => ({ type: 'paragraph', inlines: [{ text }] });

describe('Figtree-Metrik', () => {
  it('liest echte Zeichenbreiten und misst plausibel', async () => {
    const measure = await figtreeMeasure();
    expect(measure).not.toBe(estimateMeasure);
    const line = lineHeightMm(BODY_TEXT);
    expect(measure([para('Kurz.')], 80, BODY_TEXT)).toBeCloseTo(line);
    // „iiii“ ist schmaler als „MMMM“
    const narrow = measure([para('ii '.repeat(200))], 40, BODY_TEXT);
    const wide = measure([para('MM '.repeat(200))], 40, BODY_TEXT);
    expect(wide).toBeGreaterThan(narrow * 1.5);
    // Brottext: etwa 1000 Zeichen auf 80 mm ergeben 12–20 Zeilen
    const text = 'Wir fahren am Morgen weiter an der Küste entlang und halten an einer kleinen Bucht. '.repeat(12);
    const lines = measure([para(text)], 80, BODY_TEXT) / line;
    expect(lines).toBeGreaterThan(11);
    expect(lines).toBeLessThan(21);
  });

  it('bildet Dateikürzel für Profilbilder', () => {
    expect(travelerSlug('Jörg Müller')).toBe('joerg-mueller');
    expect(travelerSlug('  Ana-Marija Šarić ')).toBe('ana-marija-saric');
  });
});
