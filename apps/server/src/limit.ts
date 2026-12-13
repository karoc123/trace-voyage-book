/**
 * Begrenzt, wie viele asynchrone Aufgaben gleichzeitig laufen (z. B. sharp-Jobs auf dem Pi 5).
 * Freie Plätze werden direkt an die nächste wartende Aufgabe übergeben, damit das Limit nie
 * überschritten wird.
 */
export type Limiter = <T>(task: () => Promise<T>) => Promise<T>;

export function createLimiter(concurrency: number): Limiter {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error(`Ungültige Parallelität: ${concurrency}`);
  }
  let active = 0;
  const waiting: (() => void)[] = [];

  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= concurrency) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      active++;
    }
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
