// Landesflaggen aus `flag-icons` (MIT, © Panayiotis Lipiridis, github.com/lipis/flag-icons).
// Ausgeliefert als SVG, solange die Datei nach dem Bereinigen deckend ist; Deckkraftangaben in
// Beschneidungspfaden sind wirkungslos und werden entfernt. Bleibt echte Transparenz übrig, wird
// die Flagge auf Weiß zu einem PNG gerastert (Druckregel: keine Transparenz, PLAN.md 7).

import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import sharp from 'sharp';

export type FlagImage = { type: 'image/svg+xml' | 'image/png'; body: Buffer };

const OPACITY = /\b(?:fill-|stroke-)?opacity\s*=\s*"\s*([0-9.]+)\s*"|\b(?:fill-|stroke-)?opacity\s*:\s*([0-9.]+)/gi;

/** Deckkraft in `<clipPath>` entfernen; liefert die bereinigte Datei und ob Transparenz übrig ist. */
export function sanitizeFlagSvg(svg: string): { svg: string; transparent: boolean } {
  const cleaned = svg.replace(/<clipPath\b[\s\S]*?<\/clipPath>/g, (clip) =>
    clip.replace(/\s(?:fill-|stroke-)?opacity\s*=\s*"[^"]*"/g, ''),
  );
  let transparent = /rgba\(|hsla\(|<mask\b|<filter\b|\bmask=|\bfilter=/i.test(cleaned);
  for (const m of cleaned.matchAll(OPACITY)) {
    const v = Number(m[1] ?? m[2]);
    if (!(v >= 1)) transparent = true;
  }
  return { svg: cleaned, transparent };
}

export class FlagService {
  private readonly dir: string;
  private readonly cache = new Map<string, Promise<FlagImage | null>>();

  constructor(dir?: string) {
    this.dir =
      dir ?? path.join(path.dirname(createRequire(import.meta.url).resolve('flag-icons/package.json')), 'flags', '4x3');
  }

  /** Flagge zum ISO-3166-Code (zwei Buchstaben), sonst `null`. */
  get(code: string): Promise<FlagImage | null> {
    const iso = code.toLowerCase();
    if (!/^[a-z]{2}$/.test(iso)) return Promise.resolve(null);
    let hit = this.cache.get(iso);
    if (!hit) {
      hit = this.load(iso);
      this.cache.set(iso, hit);
    }
    return hit;
  }

  private async load(iso: string): Promise<FlagImage | null> {
    let raw: string;
    try {
      raw = await readFile(path.join(this.dir, `${iso}.svg`), 'utf8');
    } catch {
      return null;
    }
    const { svg, transparent } = sanitizeFlagSvg(raw);
    if (!transparent) return { type: 'image/svg+xml', body: Buffer.from(svg) };
    const body = await sharp(Buffer.from(svg), { density: 300 })
      .resize({ height: 240 })
      .flatten({ background: '#ffffff' })
      .png()
      .toBuffer();
    return { type: 'image/png', body };
  }
}
