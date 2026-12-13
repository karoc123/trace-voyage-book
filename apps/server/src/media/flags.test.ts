import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { FlagService, sanitizeFlagSvg } from './flags.ts';

describe('Flaggen (flag-icons)', () => {
  it('entfernt wirkungslose Deckkraft in Beschneidungspfaden', () => {
    const svg =
      '<svg><defs><clipPath id="a"><path fill-opacity=".7" d="M0 0h1v1z"/></clipPath></defs><path fill="#fff" d="M0 0h2v2z"/></svg>';
    const r = sanitizeFlagSvg(svg);
    expect(r.transparent).toBe(false);
    expect(r.svg).not.toContain('opacity');
    expect(sanitizeFlagSvg('<svg><path fill-opacity=".5" d="M0 0"/></svg>').transparent).toBe(true);
    expect(sanitizeFlagSvg('<svg><path style="opacity:0.3" d="M0 0"/></svg>').transparent).toBe(true);
    expect(sanitizeFlagSvg('<svg><path fill-opacity="1" d="M0 0"/></svg>').transparent).toBe(false);
  });

  it('liefert jede Flagge deckend: SVG ohne Transparenz oder PNG ohne Alpha', async () => {
    const flags = new FlagService();
    for (const iso of ['hr', 'at', 'si', 'de', 'it', 'jp', 'pt', 'es']) {
      const f = await flags.get(iso);
      expect(f, iso).not.toBeNull();
      if (f!.type === 'image/svg+xml') {
        expect(sanitizeFlagSvg(f!.body.toString()).transparent, iso).toBe(false);
      } else {
        expect((await sharp(f!.body).metadata()).hasAlpha, iso).toBe(false);
      }
    }
    expect(await flags.get('qq')).toBeNull();
    expect(await flags.get('../x')).toBeNull();
  });
});
