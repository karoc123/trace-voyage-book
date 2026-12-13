// Aufteilung eines Eintragstextes in Abschnitte (`Slot { type: 'text', part }`).
//
// Vorläufig (Phase 2): Die Grenzen werden über ein Zeichenbudget je Abschnitt gezogen, bevorzugt an
// Blockgrenzen, sonst am Satzende, sonst an einem Wortende. Phase 3 ersetzt das Budget durch die
// gemessene Texthöhe (`measure`, PLAN.md 5).

import { inlinesToText, type Inline, type TextBlock } from './text.ts';

export function blockLength(block: TextBlock): number {
  return block.type === 'list'
    ? block.items.reduce((n, item) => n + inlinesToText(item).length, 0)
    : inlinesToText(block.inlines).length;
}

/** Trennt Inlines bei Zeichenposition `at` (bezogen auf den zusammengesetzten Text). */
function splitInlines(inlines: Inline[], at: number): [Inline[], Inline[]] {
  const head: Inline[] = [];
  const tail: Inline[] = [];
  let pos = 0;
  for (const inline of inlines) {
    const end = pos + inline.text.length;
    if (end <= at) head.push(inline);
    else if (pos >= at) tail.push(inline);
    else {
      head.push({ ...inline, text: inline.text.slice(0, at - pos) });
      tail.push({ ...inline, text: inline.text.slice(at - pos) });
    }
    pos = end;
  }
  const trimEnd = (list: Inline[]) => {
    const last = list.at(-1);
    if (last) last.text = last.text.replace(/\s+$/, '');
    return list.filter((i) => i.text !== '');
  };
  const trimStart = (list: Inline[]) => {
    const first = list[0];
    if (first) first.text = first.text.replace(/^\s+/, '');
    return list.filter((i) => i.text !== '');
  };
  return [trimEnd(head), trimStart(tail)];
}

/** Beste Trennstelle ≤ `max`: Satzende, sonst Wortgrenze, sonst hart. */
function breakPosition(text: string, max: number): number {
  const window = text.slice(0, max + 1);
  let best = -1;
  for (const m of window.matchAll(/[.!?…]["»“]?\s+/g)) best = m.index + m[0].length;
  if (best > max * 0.4) return best;
  const space = window.lastIndexOf(' ');
  if (space > 0) return space + 1;
  return max;
}

/**
 * Teilt Blöcke in Abschnitte. `budgets[i]` ist das Zeichenbudget von Abschnitt i, das letzte Budget
 * gilt für alle weiteren Abschnitte. Liefert mindestens einen (ggf. leeren) Abschnitt.
 */
export function splitTextParts(blocks: TextBlock[], budgets: number[]): TextBlock[][] {
  if (budgets.length === 0 || budgets.some((b) => b <= 0)) throw new Error('Budgets müssen positiv sein');
  const parts: TextBlock[][] = [[]];
  let used = 0;
  const budget = () => budgets[Math.min(parts.length - 1, budgets.length - 1)]!;
  const newPart = () => {
    parts.push([]);
    used = 0;
  };
  const queue = [...blocks];
  while (queue.length > 0) {
    const block = queue.shift()!;
    const len = blockLength(block);
    const current = parts.at(-1)!;
    if (used + len <= budget()) {
      current.push(block);
      used += len;
      continue;
    }
    const room = budget() - used;
    // Absatz aufteilen, wenn noch nennenswert Platz ist; sonst neuer Abschnitt.
    if (block.type === 'paragraph' && room > 80) {
      const text = inlinesToText(block.inlines);
      const at = breakPosition(text, room);
      const [head, tail] = splitInlines(block.inlines, at);
      if (head.length > 0) current.push({ type: 'paragraph', inlines: head });
      newPart();
      if (tail.length > 0) queue.unshift({ type: 'paragraph', inlines: tail });
      continue;
    }
    if (current.length === 0) {
      // Block passt allein nicht in einen leeren Abschnitt (z. B. lange Liste): trotzdem setzen.
      current.push(block);
      used += len;
      continue;
    }
    newPart();
    queue.unshift(block);
  }
  return parts;
}

/**
 * Vorläufige Budgets (Zeichen) für Eintragstexte: Abschnitt 0 steht auf der Eintragsseite unter dem
 * Tageskopf, alle weiteren auf zweispaltigen Textseiten. Grob kalibriert für das Quadrat bei 9,5 pt.
 */
export const ENTRY_TEXT_BUDGETS = [900, 3400];

export function entryTextParts(blocks: TextBlock[]): TextBlock[][] {
  return splitTextParts(blocks, ENTRY_TEXT_BUDGETS);
}
