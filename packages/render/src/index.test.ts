import { describe, expect, it } from 'vitest';
import { mm } from './index.ts';

describe('mm', () => {
  it('formatiert Millimeter als CSS-Länge', () => {
    expect(mm(211)).toBe('211mm');
    expect(mm(1 / 3)).toBe('0.333mm');
  });
});
