// Gemeinsames für die Kommandozeilen-Werkzeuge: Konfiguration wie beim Server (Umgebungsvariablen),
// App im selben Prozess auf 127.0.0.1 mit freiem Port starten, damit Chromium die Druck-Route lädt.

import { access } from 'node:fs/promises';
import path from 'node:path';
import { buildApp, internalBaseUrl } from '../app.ts';
import { loadConfig, type Config } from '../config.ts';

export async function startInternalServer(): Promise<{ config: Config; baseUrl: string; close: () => Promise<void> }> {
  const config = loadConfig();
  try {
    await access(path.join(config.webDistDir, 'index.html'));
  } catch {
    throw new Error(`Keine gebaute SPA unter ${config.webDistDir} – vorher \`pnpm build\` ausführen.`);
  }
  const app = await buildApp(config, { logger: false });
  await app.listen({ host: '127.0.0.1', port: 0 });
  return { config, baseUrl: internalBaseUrl(app), close: () => app.close() };
}

export function fail(err: unknown): never {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
