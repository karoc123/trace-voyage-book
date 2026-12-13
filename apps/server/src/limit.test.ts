import { describe, expect, it } from 'vitest';
import { createLimiter } from './limit.ts';

const tick = () => new Promise((r) => setTimeout(r, 1));

describe('createLimiter', () => {
  it('überschreitet die Parallelität nie und arbeitet alles ab', async () => {
    const limit = createLimiter(2);
    let active = 0;
    let peak = 0;
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        limit(async () => {
          active++;
          peak = Math.max(peak, active);
          await tick();
          active--;
          return i;
        }),
      ),
    );
    expect(peak).toBe(2);
    expect(results).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('gibt den Platz auch bei Fehlern frei', async () => {
    const limit = createLimiter(1);
    await expect(limit(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(await limit(() => Promise.resolve(1))).toBe(1);
  });

  it('lehnt ungültige Werte ab', () => {
    expect(() => createLimiter(0)).toThrow();
  });
});
