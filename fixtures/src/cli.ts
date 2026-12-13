// Aufruf: pnpm fixtures [Zielverzeichnis]   (Standard: fixtures/data)
import path from 'node:path';
import { generateFixture } from './generate.ts';

const outDir = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../data'));
const result = await generateFixture({ outDir });

console.log(`Synthetischer Trip „${result.tripId}“ erzeugt in ${result.tripDir}`);
console.log(
  `${result.entries.length} Einträge (davon ${result.entries.filter((e) => e.draft).length} Entwurf), ${result.imageCount} Bilder`,
);
