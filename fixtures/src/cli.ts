// Aufruf: pnpm fixtures [Zielverzeichnis] [--entries=60 --images=10]   (Standard: fixtures/data)
// Mit --entries/--images entsteht ein großer synthetischer Trip für den Lasttest (Phase 7).
import path from 'node:path';
import { generateFixture } from './generate.ts';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const v = args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  return v === undefined ? undefined : Number(v);
};
const entries = flag('entries');
const images = flag('images');
const positional = args.filter((a) => !a.startsWith('--'));
const outDir = path.resolve(positional[0] ?? path.join(import.meta.dirname, '../data'));
const result = await generateFixture(
  entries ? { outDir, scale: { entries, imagesPerEntry: images ?? 10 } } : { outDir },
);

console.log(`Synthetischer Trip „${result.tripId}“ erzeugt in ${result.tripDir}`);
console.log(
  `${result.entries.length} Einträge (davon ${result.entries.filter((e) => e.draft).length} Entwurf), ${result.imageCount} Bilder`,
);
