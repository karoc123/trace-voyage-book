// ESLint-Regel `tvb/no-print-transparency` (PLAN.md 3.2, CLAUDE.md): Druck-CSS und Seitenkomponenten
// dürfen keine Transparenz erzeugen. epubli lehnt PDFs mit Transparenz ab, und Chromium schreibt
// dafür Soft-Masken bzw. ExtGState-Alpha ins PDF.
//
// Geprüft werden Zeichenketten und Template-Literale (CSS-Text) sowie Schlüssel von Objekt-Literalen
// (React-Style-Objekte). Absichtlich grob: lieber ein Fehlalarm als eine Transparenz im Druck.

/** @type {Array<[RegExp, string]>} */
export const CSS_PATTERNS = [
  [/(^|[^-\w])opacity\s*:/i, 'opacity'],
  [/\b(?:rgba|hsla)\s*\(/i, 'Farbe mit Alphakanal (rgba/hsla)'],
  [/\b(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color)\s*\([^)]*\//i, 'Farbe mit Alphakanal (Schrägstrich-Syntax)'],
  [/\btransparent\b/i, 'transparent'],
  [/#(?:[0-9a-f]{4}|[0-9a-f]{8})(?![0-9a-z_-])/i, 'Hex-Farbe mit Alphakanal'],
  [/\b(?:box|text)-shadow\s*:/i, 'Schatten'],
  [/(^|[^-\w])(?:backdrop-)?filter\s*:/i, 'Filter'],
  [/mix-blend-mode\s*:/i, 'Mischmodus'],
  [/\bmask(?:-image)?\s*:/i, 'Maske'],
];

const STYLE_KEYS = new Map([
  ['opacity', 'opacity'],
  ['boxShadow', 'Schatten'],
  ['textShadow', 'Schatten'],
  ['filter', 'Filter'],
  ['backdropFilter', 'Filter'],
  ['mixBlendMode', 'Mischmodus'],
  ['mask', 'Maske'],
  ['maskImage', 'Maske'],
  ['WebkitMaskImage', 'Maske'],
]);

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: { description: 'Keine Transparenz im Druck-CSS (PLAN.md 3.2)' },
    schema: [],
    messages: { forbidden: '{{what}} ist im Druck verboten (keine Transparenz, PLAN.md 3.2).' },
  },
  create(context) {
    const checkText = (node, text) => {
      for (const [re, what] of CSS_PATTERNS) {
        if (re.test(text)) {
          context.report({ node, messageId: 'forbidden', data: { what } });
          return;
        }
      }
    };
    return {
      Literal(node) {
        if (typeof node.value === 'string') checkText(node, node.value);
      },
      TemplateElement(node) {
        checkText(node, node.value.cooked ?? node.value.raw);
      },
      Property(node) {
        if (node.parent?.type !== 'ObjectExpression') return;
        const key = node.key;
        const name =
          !node.computed && key.type === 'Identifier' ? key.name : key.type === 'Literal' ? String(key.value) : null;
        const what = name === null ? undefined : STYLE_KEYS.get(name);
        if (what) context.report({ node: key, messageId: 'forbidden', data: { what } });
      },
    };
  },
};

export default rule;
