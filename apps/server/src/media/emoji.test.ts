import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLimiter } from '../limit.ts';
import { EmojiService } from './emoji.ts';

describe('EmojiService', () => {
  let dir: string;
  let service: EmojiService;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'tvb-emoji-'));
    service = new EmojiService({ cacheDir: dir, limit: createLimiter(1) });
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('liefert deckende PNGs ohne Alphakanal und nutzt den Cache', async () => {
    const png = await service.png('2600-fe0f', 'ffffff');
    expect(png).not.toBeNull();
    const meta = await sharp(png!).metadata();
    expect(meta).toMatchObject({ format: 'png', width: 128, height: 128, channels: 3, hasAlpha: false });
    expect(await service.png('2600-fe0f', 'ffffff')).toEqual(png);
  });

  it('lehnt Nicht-Emoji und ungültige Hintergründe ab', async () => {
    expect(await service.png('41', 'ffffff')).toBeNull();
    expect(await service.png('2600-fe0f', 'fff')).toBeNull();
  });
});
