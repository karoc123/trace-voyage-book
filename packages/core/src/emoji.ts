// Emoji-Erkennung für den Satz. Farb-Emoji landen im PDF sonst als Bitmap-Glyphen mit Alphamaske
// (SMask = Transparenz, PLAN.md 3.2). Deshalb setzt die Render-Komponente Emoji als deckende Bilder,
// die der Server mit Noto Color Emoji auf die Hintergrundfarbe rechnet (`/api/emoji/...`).

// Der `v`-Schalter (Unicode-Sets) wird zur Laufzeit gebaut: das TS-Ziel ist ES2023, Node ≥ 20 und
// aktuelle Browser unterstützen ihn. Neben RGI-Emoji zählen Piktogramme ab U+2300 mit optionalem
// VS16 (z. B. „🌧“ ohne Variantenwähler); ©, ®, ™ und Pfeile bleiben Text.
const EMOJI_SOURCE = String.raw`\p{RGI_Emoji}|[\p{Extended_Pictographic}--[\u0000-⋿]]️?`;

export function emojiRegExp(flags = 'gv'): RegExp {
  return new RegExp(EMOJI_SOURCE, flags);
}

export type TextRun = { type: 'text'; text: string } | { type: 'emoji'; text: string };

/** Zerlegt Text in Läufe aus normalem Text und einzelnen Emoji. */
export function splitEmoji(text: string): TextRun[] {
  const runs: TextRun[] = [];
  let last = 0;
  for (const m of text.matchAll(emojiRegExp())) {
    if (m.index > last) runs.push({ type: 'text', text: text.slice(last, m.index) });
    runs.push({ type: 'emoji', text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) runs.push({ type: 'text', text: text.slice(last) });
  return runs;
}

/** `☀️` → `2600-fe0f` (Dateiname/URL-Segment). */
export function emojiToHex(emoji: string): string {
  return [...emoji].map((c) => c.codePointAt(0)!.toString(16)).join('-');
}

/** Umkehrung von {@link emojiToHex}; `null`, wenn das Ergebnis kein einzelnes Emoji ist. */
export function hexToEmoji(hex: string): string | null {
  if (!/^[0-9a-f]{1,6}(-[0-9a-f]{1,6}){0,15}$/.test(hex)) return null;
  const cps = hex.split('-').map((h) => parseInt(h, 16));
  if (cps.some((cp) => cp > 0x10ffff)) return null;
  const text = String.fromCodePoint(...cps);
  return new RegExp(`^(?:${EMOJI_SOURCE})$`, 'v').test(text) ? text : null;
}
