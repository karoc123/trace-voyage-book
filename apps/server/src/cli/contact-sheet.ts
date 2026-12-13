// Kontaktbogen eines Buchs: alle Doppelseiten verkleinert als PNG (CLAUDE.md: nach jeder Änderung
// an Layouts oder Seitenkomponenten ansehen).
//
//   pnpm contact-sheet <bookId>   →   books/<bookId>/exports/kontaktbogen.png

import path from 'node:path';
import { EXPORT_FILES, exportContactSheet } from '../export/exporter.ts';
import { exportsDir } from '../routes/export.ts';
import { fail, startInternalServer } from './common.ts';

const bookId = process.argv[2];
if (!bookId) fail('Aufruf: contact-sheet <bookId>');

try {
  const server = await startInternalServer();
  try {
    const outFile = path.join(exportsDir(server.config.booksDir, bookId), EXPORT_FILES.contactSheet);
    await exportContactSheet({ baseUrl: server.baseUrl, bookId, outFile });
    console.log(outFile);
  } finally {
    await server.close();
  }
} catch (err) {
  fail(err);
}
