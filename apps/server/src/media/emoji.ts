// Emoji als deckende Bilder (PLAN.md 12, Notizen aus Phase 2).
//
// Chromium bettet Farb-Emoji (Noto Color Emoji, CBDT) als Type3-Schrift mit Bild-Glyphen samt
// Soft-Maske ins PDF ein – das ist Transparenz und für epubli verboten. Deshalb rendert der Server
// jedes Emoji einmal mit sharp/Pango aus der Schrift „Noto Color Emoji“ (Systemschrift, im
// Playwright-Image enthalten, oder `EMOJI_FONT_FILE`), rechnet es auf die Hintergrundfarbe der Seite
// und liefert ein PNG ohne Alphakanal. Ergebnisse liegen in `CACHE_DIR/emoji/`.

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { hexToEmoji } from '@tvb/core';
import type { Limiter } from '../limit.ts';

const EMOJI_VERSION = 1;
/** Kantenlänge in Pixeln; bei ca. 3,5 mm Druckgröße sind das über 900 dpi. */
export const EMOJI_SIZE_PX = 128;

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export class EmojiService {
  constructor(private readonly opts: { cacheDir: string; fontFile?: string | undefined; limit: Limiter }) {}

  /** PNG (RGB, ohne Alpha) für `hex` wie `2600-fe0f`; `null`, wenn `hex` kein einzelnes Emoji ist. */
  async png(hex: string, background: string): Promise<Buffer | null> {
    const emoji = hexToEmoji(hex);
    if (!emoji || !/^[0-9a-f]{6}$/.test(background)) return null;
    const file = path.join(this.opts.cacheDir, 'emoji', `v${EMOJI_VERSION}`, `${hex}-${background}.png`);
    try {
      return await readFile(file);
    } catch {
      // noch nicht im Cache
    }
    const buffer = await this.opts.limit(() => this.render(emoji, `#${background}`));
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      await writeFile(tmp, buffer);
      await rename(tmp, file);
    } catch {
      await rm(tmp, { force: true });
    }
    return buffer;
  }

  private async render(emoji: string, background: string): Promise<Buffer> {
    const text = sharp({
      text: {
        text: `<span font_family="Noto Color Emoji" size="96pt">${escapeXml(emoji)}</span>`,
        rgba: true,
        dpi: 72,
        ...(this.opts.fontFile ? { fontfile: this.opts.fontFile } : {}),
      },
    });
    const rendered = await text.png().toBuffer();
    return sharp(rendered)
      .resize(EMOJI_SIZE_PX, EMOJI_SIZE_PX, { fit: 'contain', background })
      .flatten({ background })
      .removeAlpha()
      .png()
      .toBuffer();
  }
}
