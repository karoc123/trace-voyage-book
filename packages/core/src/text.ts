// Textaufbereitung (PLAN.md 3.3): Markdown aus dem Data-Repo (oder ein Text-Override im Editor)
// wird in eine kleine, druckfreundliche Blockstruktur übersetzt.
//
// - Eine führende `#`-Überschrift, die den Titel wiederholt, wird entfernt.
// - Links werden als reiner Text gesetzt (Linktext ohne URL); reine Autolinks entfallen.
// - Unterstützt: Absätze, Hervorhebungen (kursiv/fett), Listen, Zwischenüberschriften.
// - Bilder und HTML im Markdown werden verworfen.

import MarkdownIt, { type Token } from 'markdown-it';
import { z } from 'zod';

export const InlineSchema = z.object({
  text: z.string(),
  em: z.boolean().optional(),
  strong: z.boolean().optional(),
});
export type Inline = z.infer<typeof InlineSchema>;

export const TextBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('paragraph'), inlines: z.array(InlineSchema) }),
  z.object({ type: z.literal('heading'), level: z.number().int().min(1).max(6), inlines: z.array(InlineSchema) }),
  z.object({ type: z.literal('list'), ordered: z.boolean(), items: z.array(z.array(InlineSchema)) }),
]);
export type TextBlock = z.infer<typeof TextBlockSchema>;

// html: true, damit HTML als eigene Tokens erkannt und verworfen wird (sonst landet es als Text im Buch).
const md = new MarkdownIt('commonmark', { html: true });

function pushText(out: Inline[], text: string, em: boolean, strong: boolean): void {
  if (text === '') return;
  const last = out.at(-1);
  if (last && (last.em ?? false) === em && (last.strong ?? false) === strong) {
    last.text += text;
    return;
  }
  const inline: Inline = { text };
  if (em) inline.em = true;
  if (strong) inline.strong = true;
  out.push(inline);
}

function inlineTokens(tokens: Token[] | null, out: Inline[]): void {
  let em = 0;
  let strong = 0;
  let skipDepth = 0; // > 0 innerhalb eines Autolinks
  for (const t of tokens ?? []) {
    if (skipDepth > 0) {
      if (t.type === 'link_open') skipDepth++;
      if (t.type === 'link_close') skipDepth--;
      continue;
    }
    switch (t.type) {
      case 'text':
      case 'code_inline':
        pushText(out, t.content, em > 0, strong > 0);
        break;
      case 'softbreak':
        pushText(out, ' ', em > 0, strong > 0);
        break;
      case 'hardbreak':
        pushText(out, '\n', em > 0, strong > 0);
        break;
      case 'em_open':
        em++;
        break;
      case 'em_close':
        em--;
        break;
      case 'strong_open':
        strong++;
        break;
      case 'strong_close':
        strong--;
        break;
      case 'link_open':
        if (t.markup === 'autolink') skipDepth = 1;
        break;
      // link_close, image, html_inline und Unbekanntes: verwerfen (Bilder samt Alt-Text).
      default:
        break;
    }
  }
}

/** Entfernt Leerraum an Anfang und Ende und leere Läufe. */
function trimInlines(inlines: Inline[]): Inline[] {
  const out = inlines.map((i) => ({ ...i }));
  while (out.length > 0) {
    const first = out[0]!;
    first.text = first.text.replace(/^\s+/, '');
    if (first.text === '') out.shift();
    else break;
  }
  while (out.length > 0) {
    const last = out.at(-1)!;
    last.text = last.text.replace(/\s+$/, '');
    if (last.text === '') out.pop();
    else break;
  }
  return out.map((i) => ({ ...i, text: i.text.replace(/[ \t]{2,}/g, ' ') }));
}

export function inlinesToText(inlines: Inline[]): string {
  return inlines.map((i) => i.text).join('');
}

function normalizeTitle(s: string): string {
  return s.normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('de');
}

export type MarkdownToBlocksOptions = {
  /** Titel des Eintrags/Trips; eine führende H1 mit gleichem Text wird entfernt. */
  title?: string;
};

export function markdownToBlocks(source: string, opts: MarkdownToBlocksOptions = {}): TextBlock[] {
  const tokens = md.parse(source, {});
  const blocks: TextBlock[] = [];
  let list: Extract<TextBlock, { type: 'list' }> | null = null;
  let listDepth = 0;
  let item: Inline[] | null = null;
  let heading: { level: number } | null = null;

  const flushItem = () => {
    if (list && item) {
      const trimmed = trimInlines(item);
      if (trimmed.length > 0) list.items.push(trimmed);
    }
    item = null;
  };

  for (const t of tokens) {
    switch (t.type) {
      case 'bullet_list_open':
      case 'ordered_list_open':
        if (listDepth === 0) list = { type: 'list', ordered: t.type === 'ordered_list_open', items: [] };
        else flushItem(); // verschachtelte Listen werden flach angehängt
        listDepth++;
        break;
      case 'bullet_list_close':
      case 'ordered_list_close':
        listDepth--;
        if (listDepth === 0) {
          flushItem();
          if (list && list.items.length > 0) blocks.push(list);
          list = null;
        }
        break;
      case 'list_item_open':
        flushItem();
        item = [];
        break;
      case 'list_item_close':
        flushItem();
        break;
      case 'heading_open':
        heading = { level: Number(t.tag.slice(1)) || 2 };
        break;
      case 'heading_close':
        heading = null;
        break;
      case 'inline': {
        if (listDepth > 0) {
          if (item === null) item = [];
          if (item.length > 0) pushText(item, ' ', false, false);
          inlineTokens(t.children, item);
          break;
        }
        const inlines: Inline[] = [];
        inlineTokens(t.children, inlines);
        const trimmed = trimInlines(inlines);
        if (trimmed.length === 0) break;
        if (heading) blocks.push({ type: 'heading', level: heading.level, inlines: trimmed });
        else blocks.push({ type: 'paragraph', inlines: trimmed });
        break;
      }
      case 'code_block':
      case 'fence': {
        const text = t.content.replace(/\s+$/, '');
        if (text === '') break;
        if (listDepth > 0) {
          if (item === null) item = [];
          pushText(item, (item.length > 0 ? ' ' : '') + text, false, false);
        } else {
          blocks.push({ type: 'paragraph', inlines: [{ text }] });
        }
        break;
      }
      // html_block, hr, blockquote_* (Inhalt bleibt erhalten), paragraph_*: nichts zu tun.
      default:
        break;
    }
  }

  const first = blocks[0];
  if (
    opts.title !== undefined &&
    first?.type === 'heading' &&
    first.level === 1 &&
    normalizeTitle(inlinesToText(first.inlines)) === normalizeTitle(opts.title)
  ) {
    blocks.shift();
  }
  return blocks;
}

/** Reiner Text der Blöcke, Absätze durch Leerzeilen getrennt (z. B. für Vorschauen und Zählungen). */
export function blocksToPlainText(blocks: TextBlock[]): string {
  return blocks
    .map((b) => (b.type === 'list' ? b.items.map((i) => `• ${inlinesToText(i)}`).join('\n') : inlinesToText(b.inlines)))
    .join('\n\n');
}
