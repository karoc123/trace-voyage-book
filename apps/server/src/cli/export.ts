// PDF-Export eines Buchs von der Kommandozeile (wie `POST /api/books/:id/export`).
//
//   pnpm export <bookId> [--no-contact-sheet]
//   pnpm export <bookId> --cover     (nur Umschlag: cover.pdf, cover.pruefung.json)
//
// Schreibt books/<bookId>/exports/innenteil.pdf, innenteil.pruefung.json und kontaktbogen.png und
// gibt Prüfergebnis und Zeiten aus. Exit-Code 1, wenn die PDF-Prüfung (PLAN.md 8) fehlschlägt.

import { BookStore } from '../books/store.ts';
import { runCoverExport, runExport } from '../routes/export.ts';
import { fail, startInternalServer } from './common.ts';

const bookId = process.argv[2];
if (!bookId || bookId.startsWith('--')) fail('Aufruf: export <bookId> [--no-contact-sheet] [--cover]');

try {
  const server = await startInternalServer();
  try {
    const store = new BookStore(server.config.booksDir);
    if (process.argv.includes('--cover')) {
      const cover = await runCoverExport({ store, baseUrl: () => server.baseUrl }, bookId, {
        onProgress: (phase, done, total) => process.stderr.write(`${phase} ${done}/${total}\n`),
      });
      console.log(JSON.stringify(cover, null, 2));
      if (!cover.check.ok) process.exitCode = 1;
    } else {
      const result = await runExport({ store, baseUrl: () => server.baseUrl }, bookId, {
        contactSheet: !process.argv.includes('--no-contact-sheet'),
        onProgress: (phase, done, total) => process.stderr.write(`${phase} ${done}/${total}\n`),
      });
      const ms = (n: number) => Math.round(n);
      console.log(
        JSON.stringify(
          {
            ...result,
            timings: {
              ...result.timings,
              totalMs: ms(result.timings.totalMs),
              renderMs: ms(result.timings.renderMs),
              mergeMs: ms(result.timings.mergeMs),
              checkMs: ms(result.timings.checkMs),
              blocksMs: result.timings.blocksMs.map(ms),
            },
            maxRssMb: Math.round(process.resourceUsage().maxRSS / 1024),
          },
          null,
          2,
        ),
      );
      if (!result.check.ok) process.exitCode = 1;
    }
  } finally {
    await server.close();
  }
} catch (err) {
  fail(err);
}
