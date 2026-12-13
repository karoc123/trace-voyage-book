import { describe, expect, it } from 'vitest';
import { blocksToPlainText, markdownToBlocks } from './text.ts';

describe('markdownToBlocks', () => {
  it('entfernt eine führende H1, die den Titel wiederholt', () => {
    const blocks = markdownToBlocks('# Am See\n\nErster Absatz.', { title: 'Am  see' });
    expect(blocks).toEqual([{ type: 'paragraph', inlines: [{ text: 'Erster Absatz.' }] }]);
  });

  it('behält eine führende H1 mit anderem Text und Zwischenüberschriften', () => {
    const blocks = markdownToBlocks('# Etwas anderes\n\nText\n\n## Unterwegs', { title: 'Am See' });
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'heading']);
    expect(blocks[2]).toEqual({ type: 'heading', level: 2, inlines: [{ text: 'Unterwegs' }] });
  });

  it('setzt Links als reinen Text und verwirft Autolinks', () => {
    const blocks = markdownToBlocks('Siehe [die Karte](https://example.org/karte) oder <https://example.org>.');
    expect(blocksToPlainText(blocks)).toBe('Siehe die Karte oder .');
  });

  it('übernimmt Hervorhebungen als Läufe', () => {
    const [block] = markdownToBlocks('ganz *leise* und **laut** und ***beides***');
    expect(block).toEqual({
      type: 'paragraph',
      inlines: [
        { text: 'ganz ' },
        { text: 'leise', em: true },
        { text: ' und ' },
        { text: 'laut', strong: true },
        { text: ' und ' },
        { text: 'beides', em: true, strong: true },
      ],
    });
  });

  it('liest Listen (auch verschachtelt, flach angehängt) und nummerierte Listen', () => {
    const blocks = markdownToBlocks('- eins\n- zwei\n  - zwei-a\n- drei\n\n1. erstens\n2. zweitens');
    expect(blocks).toEqual([
      {
        type: 'list',
        ordered: false,
        items: [[{ text: 'eins' }], [{ text: 'zwei' }], [{ text: 'zwei-a' }], [{ text: 'drei' }]],
      },
      { type: 'list', ordered: true, items: [[{ text: 'erstens' }], [{ text: 'zweitens' }]] },
    ]);
  });

  it('verwirft Bilder und HTML', () => {
    const blocks = markdownToBlocks(
      [
        '![Alt](media/x.jpg)',
        '',
        '<div class="x">Block-HTML</div>',
        '',
        'Text mit <b>inline</b> HTML und ![Bild](y.jpg) darin.',
      ].join('\n'),
    );
    expect(blocks).toEqual([{ type: 'paragraph', inlines: [{ text: 'Text mit inline HTML und darin.' }] }]);
  });

  it('macht aus weichen Umbrüchen Leerzeichen und behält harte Umbrüche', () => {
    const [block] = markdownToBlocks('Zeile eins\nZeile zwei  \nZeile drei');
    expect(block).toEqual({ type: 'paragraph', inlines: [{ text: 'Zeile eins Zeile zwei\nZeile drei' }] });
  });

  it('liefert für leeren Text keine Blöcke', () => {
    expect(markdownToBlocks('')).toEqual([]);
    expect(markdownToBlocks('<!-- nur Kommentar -->')).toEqual([]);
  });
});
