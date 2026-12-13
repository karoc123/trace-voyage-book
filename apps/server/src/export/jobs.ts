// Einfache Job-Warteschlange im Speicher (PLAN.md 3.4): Es läuft immer nur ein Export gleichzeitig,
// weitere warten. Jobs überleben keinen Neustart; das ist für ein Einzelnutzer-Werkzeug genug.

import { randomBytes } from 'node:crypto';

export type JobState = 'queued' | 'running' | 'done' | 'failed';

export type Job<R = unknown> = {
  id: string;
  kind: string;
  bookId: string;
  state: JobState;
  progress: { phase: string; done: number; total: number } | null;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  result?: R;
  error?: string;
};

export type JobContext = { progress: (phase: string, done: number, total: number) => void };

const MAX_FINISHED = 50;

export class JobQueue {
  private readonly jobs = new Map<string, Job>();
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly onError?: (err: unknown, job: Job) => void) {}

  get(id: string): Job | undefined {
    return this.jobs.get(id);
  }

  /** Reiht einen Job ein und gibt ihn sofort (Zustand `queued`) zurück. */
  enqueue<R>(kind: string, bookId: string, run: (ctx: JobContext) => Promise<R>): Job<R> {
    const job: Job<R> = {
      id: randomBytes(8).toString('hex'),
      kind,
      bookId,
      state: 'queued',
      progress: null,
      createdAt: new Date().toISOString(),
    };
    this.jobs.set(job.id, job as Job);
    this.prune();
    this.tail = this.tail.then(async () => {
      job.state = 'running';
      job.startedAt = new Date().toISOString();
      try {
        job.result = await run({ progress: (phase, done, total) => (job.progress = { phase, done, total }) });
        job.state = 'done';
      } catch (err) {
        job.state = 'failed';
        job.error = err instanceof Error ? err.message : String(err);
        this.onError?.(err, job as Job);
      } finally {
        job.finishedAt = new Date().toISOString();
      }
    });
    return job;
  }

  /** Wartet, bis alle eingereihten Jobs fertig sind (Tests, Herunterfahren). */
  idle(): Promise<void> {
    return this.tail;
  }

  private prune() {
    const finished = [...this.jobs.values()].filter((j) => j.state === 'done' || j.state === 'failed');
    for (const job of finished.slice(0, Math.max(0, finished.length - MAX_FINISHED))) this.jobs.delete(job.id);
  }
}
