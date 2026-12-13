import { useEffect, useState } from 'react';
import { APP_NAME } from '@tvb/core';

type Health = { status: string; dataDir: { readable: boolean } };

export function App() {
  const [health, setHealth] = useState<Health | 'error' | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch('/api/health', { signal: ctrl.signal })
      .then((res) => (res.ok ? (res.json() as Promise<Health>) : Promise.reject(new Error(String(res.status)))))
      .then(setHealth)
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) {
          console.error(err);
          setHealth('error');
        }
      });
    return () => ctrl.abort();
  }, []);

  return (
    <main className="app">
      <h1>{APP_NAME}</h1>
      <p className="status" data-testid="health">
        {health === null && 'Verbinde mit Server …'}
        {health === 'error' && 'Server nicht erreichbar.'}
        {health !== null &&
          health !== 'error' &&
          `Server: ${health.status} · Data-Repo ${health.dataDir.readable ? 'lesbar' : 'nicht gefunden'}`}
      </p>
    </main>
  );
}
