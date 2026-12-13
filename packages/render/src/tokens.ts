// Theme-Tokens v1 (PLAN.md 7.1, abgeleitet aus den Mockups in design/mockups, Phase 2b).
// Ein Design, komplett über Tokens gesteuert: weitere Themes sind später nur neue Token-Sätze.
// Alle Farben deckend (keine Transparenz, PLAN.md 3.2). Größen in pt, Abstände in mm.
//
// `design/mockups/tokens.css` wird mit `pnpm mockups:tokens` aus `tokensToCss()` erzeugt; ein Test
// stellt sicher, dass beide übereinstimmen.

export type ThemeTokens = {
  color: Record<string, string>;
  font: Record<string, string>;
  size: Record<string, string>;
  leading: Record<string, string>;
  tracking: Record<string, string>;
  space: Record<string, string>;
  line: Record<string, string>;
};

/** Standard-Akzentfarbe („Zinnober“). `book.theme.accent` überschreibt sie. */
export const DEFAULT_ACCENT = '#e0502b';

/** Vorschläge für die Akzentfarbe im Editor (alle mit Weiß und auf „Papier“-Karten lesbar). */
export const ACCENT_PRESETS = [
  { id: 'zinnober', label: 'Zinnober', hex: '#e0502b' },
  { id: 'petrol', label: 'Petrol', hex: '#127281' },
  { id: 'safran', label: 'Safran', hex: '#e69a12' },
  { id: 'tanne', label: 'Tanne', hex: '#2f7a4d' },
  { id: 'beere', label: 'Beere', hex: '#b0306a' },
] as const;

export const THEME_TOKENS: ThemeTokens = {
  color: {
    paper: '#ffffff',
    ink: '#1d1c1a',
    'ink-soft': '#3d3a36',
    muted: '#76706a',
    rule: '#dcd6cd',
    'rule-strong': '#bdb5aa',
    // Getönte Flächen (Statistik, Kapitel-Auszeichnung), aus Akzent und Papier gemischt gedacht,
    // aber als feste deckende Werte, damit nichts transparent wird.
    tint: '#f6f1ea',
    deep: '#14262d',
    'deep-soft': '#22414b',
    'on-deep': '#ffffff',
    'on-deep-muted': '#9fb4ba',
    'on-image': '#ffffff',
    // Karte „Papier“ (PLAN.md 7.2)
    'map-land': '#f3eee4',
    'map-land-2': '#e9e1d2',
    'map-relief': '#d9cfbc',
    // Schummerung (Natural-Earth-Relief): Schatten und Licht um die Landfarben
    'map-shade': '#cbbda4',
    'map-light': '#fcfaf6',
    'map-shade-2': '#c9bda8',
    'map-light-2': '#f2ede3',
    'map-water': '#b4c7cd',
    'map-water-deep': '#a3b9c0',
    'map-border': '#a79c8c',
    'map-label': '#6d665d',
    // Verkehrsmittel (Statistik); auf der Karte zusätzlich als Linienart unterschieden
    'transport-car': '#e0502b',
    'transport-ferry': '#1f74a0',
    'transport-bike': '#5e8a2e',
    'transport-foot': '#8a5fb0',
    'transport-train': '#3b4a8c',
    'transport-bus': '#c7861c',
    'transport-plane': '#5c6670',
    'transport-other': '#8c8479',
  },
  font: {
    family: "'Figtree', sans-serif",
    'weight-regular': '400',
    'weight-semibold': '600',
    'weight-bold': '700',
    'weight-black': '800',
  },
  size: {
    display: '58pt',
    'display-s': '40pt',
    title: '21pt',
    'title-s': '15pt',
    lead: '11pt',
    body: '9.5pt',
    meta: '7.5pt',
    kicker: '6.8pt',
    caption: '7pt',
    figure: '26pt',
    'figure-l': '44pt',
    folio: '7pt',
  },
  leading: {
    display: '0.92',
    title: '1.08',
    body: '1.45',
    tight: '1.2',
  },
  tracking: {
    display: '-0.025em',
    title: '-0.012em',
    kicker: '0.16em',
    caps: '0.08em',
  },
  space: {
    gutter: '2mm',
    'col-gap': '6mm',
    'block-s': '2mm',
    'block-m': '4mm',
    'block-l': '8mm',
    'block-xl': '14mm',
    folio: '8mm',
  },
  line: {
    hair: '0.2mm',
    rule: '0.35mm',
    progress: '0.7mm',
    route: '1.1mm',
    'route-casing': '2.1mm',
  },
};

/** CSS-Custom-Properties (`--tvb-<gruppe>-<name>`), dazu `--tvb-accent`. */
export function tokensToCss(tokens: ThemeTokens = THEME_TOKENS, accent: string = DEFAULT_ACCENT): string {
  const lines: string[] = [];
  for (const [group, values] of Object.entries(tokens)) {
    for (const [name, value] of Object.entries(values as Record<string, string>)) {
      lines.push(`  --tvb-${group}-${name}: ${value};`);
    }
  }
  return `/* Erzeugt aus packages/render/src/tokens.ts (pnpm mockups:tokens). Nicht von Hand ändern. */\n:root {\n  --tvb-accent: ${accent};\n${lines.join('\n')}\n}\n`;
}
