import type {
  BackupInfo,
  Book,
  BookOptions,
  BookSummary,
  CreateBookRequest,
  LayoutContext,
  TrashEntry,
  TripDetail,
  TripSummary,
} from '@tvb/core';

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

// ---------------------------------------------------------------------------------------------
// Bücher und Editor (Phase 4)

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

async function request<T>(url: string, init: RequestInit = {}): Promise<{ data: T; res: Response }> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => undefined);
    const msg = (body as { error?: string } | undefined)?.error ?? `HTTP ${res.status}`;
    throw new HttpError(res.status, msg, body);
  }
  const data = (res.status === 204 ? undefined : await res.json()) as T;
  return { data, res };
}

const json = (body: unknown, method = 'POST'): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const bookUrl = (id: string) => `/api/books/${encodeURIComponent(id)}`;

export type VersionedBook = { book: Book; etag: string | null };
export type SaveResult = { status: 'saved'; etag: string | null } | { status: 'conflict'; etag: string | null };
export type JobState = 'queued' | 'running' | 'done' | 'failed';
export type ExportJob = {
  id: string;
  state: JobState;
  progress: { phase: string; done: number; total: number } | null;
  error?: string;
  result?: {
    files: string[];
    textOverflowPages?: number[];
    check?: { ok: boolean; issues: string[]; warnings?: string[] };
  };
};

export const api = {
  trips: () => request<TripSummary[]>(apiUrl.trips).then((r) => r.data),
  trip: (id: string) => request<TripDetail>(apiUrl.trip(id)).then((r) => r.data),
  books: () => request<BookSummary[]>('/api/books').then((r) => r.data),
  createBook: (body: CreateBookRequest) => request<Book>('/api/books', json(body)).then((r) => r.data),
  book: async (id: string): Promise<VersionedBook> => {
    const { data, res } = await request<Book>(bookUrl(id));
    return { book: data, etag: res.headers.get('etag') };
  },
  /** Autosave: mit If-Match nur auf der bekannten Fassung; ohne = „meine Fassung behalten“. */
  saveBook: async (book: Book, ifMatch: string | null): Promise<SaveResult> => {
    const headers: Record<string, string> = { 'content-type': 'application/json', prefer: 'return=minimal' };
    if (ifMatch) headers['if-match'] = ifMatch;
    const res = await fetch(bookUrl(book.id), { method: 'PUT', headers, body: JSON.stringify(book) });
    if (res.status === 409) return { status: 'conflict', etag: res.headers.get('etag') };
    if (!res.ok) {
      const body: unknown = await res.json().catch(() => undefined);
      throw new HttpError(res.status, (body as { error?: string } | undefined)?.error ?? `HTTP ${res.status}`, body);
    }
    return { status: 'saved', etag: res.headers.get('etag') };
  },
  deleteBook: (id: string) => request<void>(bookUrl(id), { method: 'DELETE' }),
  /** „Zuletzt gelöscht“ (Papierkorb unter `books/.trash/`). */
  trash: () => request<TrashEntry[]>('/api/trash').then((r) => r.data),
  restoreTrash: (trashId: string) =>
    request<Book>(`/api/trash/${encodeURIComponent(trashId)}/restore`, { method: 'POST' }).then((r) => r.data),
  purgeTrash: (trashId: string) => request<void>(`/api/trash/${encodeURIComponent(trashId)}`, { method: 'DELETE' }),
  layoutContext: (id: string) => request<LayoutContext>(`${bookUrl(id)}/layout-context`).then((r) => r.data),
  regenerate: async (id: string): Promise<VersionedBook> => {
    const { data, res } = await request<{ book: Book }>(`${bookUrl(id)}/regenerate`, { method: 'POST' });
    return { book: data.book, etag: res.headers.get('etag') };
  },
  backups: (id: string) => request<BackupInfo[]>(`${bookUrl(id)}/backups`).then((r) => r.data),
  restore: async (id: string, file: string): Promise<VersionedBook> => {
    const { data, res } = await request<Book>(`${bookUrl(id)}/backups/${encodeURIComponent(file)}/restore`, {
      method: 'POST',
    });
    return { book: data, etag: res.headers.get('etag') };
  },
  /** Export-Job: Innenteil (Standard) oder Umschlag (`cover.pdf`, verlangt Maße aus dem Coverrechner). */
  startExport: (id: string, part: 'interior' | 'cover' = 'interior') =>
    request<ExportJob>(`${bookUrl(id)}/export`, json(part === 'cover' ? { part } : { contactSheet: false })).then(
      (r) => r.data,
    ),
  job: (jobId: string) => request<ExportJob>(`/api/jobs/${encodeURIComponent(jobId)}`).then((r) => r.data),
  exportUrl: (id: string, file = 'innenteil.pdf') => `${bookUrl(id)}/exports/${encodeURIComponent(file)}`,
  assetUrl: (id: string, file: string) => `${bookUrl(id)}/assets/${encodeURIComponent(file)}`,
  /** Profilbild hochladen; der Server prüft und kodiert neu, Antwort ist der Dateiname. */
  uploadAsset: (id: string, traveler: string, file: Blob) =>
    request<{ file: string }>(`${bookUrl(id)}/assets?traveler=${encodeURIComponent(traveler)}`, {
      method: 'POST',
      headers: { 'content-type': file.type || 'application/octet-stream' },
      body: file,
    }).then((r) => r.data),
  /** Karten für (geänderte) Optionen neu zeichnen; liefert den neuen Layout-Kontext. */
  refreshMaps: (id: string, options: Partial<BookOptions>) =>
    request<LayoutContext>(`${bookUrl(id)}/maps`, json({ options })).then((r) => r.data),
};

/** Flagge eines Landes (ISO-3166-1 alpha-2, flag-icons). */
export const flagUrl = (iso: string) => `/api/flags/${encodeURIComponent(iso.toLowerCase())}`;
