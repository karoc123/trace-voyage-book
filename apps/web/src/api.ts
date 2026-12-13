export type Health = { status: string; dataDir: { readable: boolean } };

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, signal ? { signal } : {});
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

export const apiUrl = {
  health: '/api/health',
  trips: '/api/trips',
  trip: (id: string) => `/api/trips/${encodeURIComponent(id)}`,
};

/** URL eines Bildes im Trip; `entryId` ist `null` bei Trip-Bildern (Titelbild). */
export function mediaUrl(tripId: string, entryId: string | null, name: string, width?: number): string {
  const parts = [tripId, ...(entryId ? [entryId] : []), name].map(encodeURIComponent).join('/');
  return `/api/media/${parts}${width ? `?w=${width}` : ''}`;
}
