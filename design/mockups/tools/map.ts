// Stilisierte Karte im Stil „Papier“ (PLAN.md 7.2) als SVG, frei erfunden bzw. stark vereinfacht.
// Noch kein MapLibre: Küste, Relief und Route sind prozedural gezeichnet. Weltkoordinaten sind die
// Millimeter der Übersichts-Doppelseite (416 × 211 mm inkl. Außenbeschnitt). Ausschnitte (Kapitel,
// Cover-Rückseite) nutzen dieselbe Geometrie mit anderer viewBox.
//
// Ausgabe: assets/map/karten.js (setzt `window.TVB_KARTEN` und `window.TVB_LAENDER`). Die Seiten
// betten die SVGs inline ein, damit Figtree und die Akzentfarbe (`var(--tvb-accent)`) greifen.
// Alle Farben deckend, keine Deckkraft – das gilt auch für spätere Karten-PNGs.

import { mkdir, writeFile } from 'node:fs/promises';
import { THEME_TOKENS } from '@tvb/render/tokens';
import { rng, type Rng } from './scenes.ts';

type Pt = [number, number];
const C = THEME_TOKENS.color as Record<string, string>;
const f = (n: number) => n.toFixed(2);

function fractal(points: Pt[], r: Rng, iterations: number, strength: number, closed = false): Pt[] {
  let pts = points;
  for (let it = 0; it < iterations; it++) {
    const next: Pt[] = [];
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      const d = (r() - 0.5) * len * strength;
      next.push(a, [(a[0] + b[0]) / 2 - (dy / len) * d, (a[1] + b[1]) / 2 + (dx / len) * d]);
    }
    if (!closed) next.push(pts[pts.length - 1]!);
    pts = next;
  }
  return pts;
}

const path = (pts: Pt[], close = false) =>
  pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join(' ') + (close ? ' Z' : '');

function smooth(pts: Pt[]): string {
  // Catmull-Rom → Bézier für weiche Routen
  let d = `M${f(pts[0]![0])} ${f(pts[0]![1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2] ?? p2;
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

// ---------------------------------------------------------------------------------------------
// Geografie (erfunden, an die Fixture-Reise angelehnt: Deutschland → Österreich → Slowenien → Kroatien)

const r = rng(2025);
const COAST: Pt[] = fractal(
  [
    [36, 214],
    [58, 192],
    [94, 170],
    [128, 150],
    [160, 131],
    [186, 116],
    [206, 104],
    [219, 99],
    [228, 104],
    [225, 118],
    [229, 134],
    [238, 143],
    [244, 129],
    [251, 120],
    [259, 119],
    [262, 130],
    [272, 141],
    [286, 152],
    [301, 163],
    [319, 174],
    [339, 186],
    [361, 198],
    [384, 214],
  ],
  r,
  5,
  0.32,
);
const LAND: Pt[] = [[-5, -5], [421, -5], [421, 216], ...COAST.slice().reverse(), [-5, 216]];

const ISLANDS: Pt[][] = [
  [262, 142, 15, 4.5, 58],
  [279, 158, 12, 4, 40],
  [296, 170, 16, 3.6, 30],
  [318, 186, 13, 4.2, 28],
  [341, 199, 17, 3.8, 26],
  [305, 189, 9, 2.6, 24],
  [252, 152, 7, 2.6, 70],
].map(([cx, cy, a, b, rot]) => {
  const pts: Pt[] = [];
  const rad = (rot! * Math.PI) / 180;
  for (let i = 0; i < 9; i++) {
    const t = (i / 9) * Math.PI * 2;
    const x = Math.cos(t) * a! * (0.8 + r() * 0.35);
    const y = Math.sin(t) * b! * (0.8 + r() * 0.35);
    pts.push([cx! + x * Math.cos(rad) - y * Math.sin(rad), cy! + x * Math.sin(rad) + y * Math.cos(rad)]);
  }
  return fractal(pts, r, 3, 0.25, true);
});

const LAKES: Pt[][] = [
  [141, 75, 4.2, 1.8],
  [232, 79, 2.2, 1.3],
  [92, 44, 3, 1.4],
].map(([cx, cy, a, b]) => {
  const pts: Pt[] = [];
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2;
    pts.push([cx! + Math.cos(t) * a!, cy! + Math.sin(t) * b!]);
  }
  return fractal(pts, r, 2, 0.3, true);
});

const RIVERS: Pt[][] = [
  [
    [60, 60],
    [110, 82],
    [150, 92],
    [180, 108],
  ],
  [
    [150, 78],
    [200, 74],
    [245, 86],
    [300, 98],
    [360, 108],
    [421, 118],
  ],
  [
    [250, 70],
    [290, 64],
    [340, 72],
    [421, 80],
  ],
  [
    [20, 8],
    [70, 18],
    [130, 24],
    [210, 28],
  ],
].map((p) => fractal(p as Pt[], r, 4, 0.22));

const BORDERS: Pt[][] = [
  // DE | AT
  [
    [-5, 46],
    [40, 40],
    [70, 47],
    [96, 38],
    [130, 42],
    [162, 28],
    [200, 24],
    [236, 30],
    [262, 22],
  ],
  // AT | IT/SI
  [
    [96, 96],
    [130, 88],
    [170, 82],
    [212, 86],
    [250, 80],
    [290, 76],
    [318, 70],
    [350, 74],
  ],
  // IT | SI
  [
    [212, 86],
    [214, 98],
    [219, 99],
  ],
  // SI | HR
  [
    [228, 106],
    [246, 104],
    [266, 108],
    [290, 104],
    [318, 108],
    [346, 96],
    [350, 74],
  ],
  // AT | HU (Rand)
  [
    [262, 22],
    [290, 36],
    [318, 70],
  ],
].map((p) => fractal(p as Pt[], r, 3, 0.25));

/** Etappen der Reise (Weltkoordinaten in mm) – Reihenfolge der Einträge der Fixture-Reise. */
export const STOPS: { n: number; name: string; p: Pt; label: 'l' | 'r' | 't' | 'b' }[] = [
  { n: 1, name: 'Lindenbach', p: [58, 31], label: 'r' },
  { n: 2, name: 'Felsenpass', p: [104, 57], label: 'r' },
  { n: 3, name: 'Grünsee', p: [146, 71], label: 'r' },
  { n: 4, name: 'Tal der Mühlen', p: [176, 63], label: 't' },
  { n: 5, name: 'Kalnik', p: [240, 82], label: 't' },
  { n: 6, name: 'Vrbje', p: [266, 93], label: 'r' },
  { n: 7, name: 'Höhlen von Sotor', p: [247, 113], label: 'r' },
  { n: 8, name: 'Fähre', p: [266, 129], label: 'r' },
  { n: 9, name: 'Insel Bralovac', p: [289, 160], label: 'r' },
  { n: 10, name: 'Pelin', p: [317, 185], label: 'b' },
  { n: 11, name: 'Stara Luka', p: [343, 168], label: 'r' },
];

const sp = (n: number) => STOPS.find((s) => s.n === n)!.p;
const LEGS: { kind: 'car' | 'ferry' | 'foot' | 'return'; pts: Pt[] }[] = [
  {
    kind: 'car',
    pts: [
      sp(1),
      [80, 40],
      sp(2),
      [122, 66],
      sp(3),
      [160, 70],
      sp(4),
      [205, 66],
      sp(5),
      sp(6),
      [258, 104],
      sp(7),
      sp(8),
    ],
  },
  { kind: 'ferry', pts: [sp(8), [276, 144], sp(9)] },
  { kind: 'ferry', pts: [sp(9), [300, 176], sp(10)] },
  { kind: 'car', pts: [sp(10), [330, 180], sp(11)] },
  { kind: 'foot', pts: [sp(3), [138, 80], [150, 84], [156, 76], sp(3)] },
  {
    kind: 'return',
    pts: [sp(11), [362, 140], [372, 100], [350, 58], [300, 36], [230, 20], [150, 16], [90, 20], sp(1)],
  },
];

// ---------------------------------------------------------------------------------------------

function relief(rr: Rng): string {
  // Stilisierte Schummerung: kleine Bergkegel mit Licht- und Schattenseite (Licht von Nordwest).
  let out = '';
  const peaks: { x: number; y: number; s: number }[] = [];
  for (let i = 0; i < 900; i++) {
    const x = rr() * 430 - 10;
    const y = rr() * 120;
    const alps = Math.exp(-(((y - 62 + (x - 200) * 0.06) / 20) ** 2)) * (x > 50 && x < 380 ? 1 : 0.3);
    const karst = Math.exp(-(((y - 125 + (x - 300) * -0.2) / 12) ** 2)) * (x > 240 && x < 360 ? 0.55 : 0);
    const dens = Math.max(alps, karst);
    if (rr() > dens) continue;
    peaks.push({ x, y, s: 2 + rr() * 5 * dens + (alps > 0.8 ? rr() * 3 : 0) });
  }
  peaks.sort((a, b) => a.y - b.y);
  for (const { x, y, s } of peaks) {
    const h = s * 0.8;
    const lean = (rr() - 0.5) * s * 0.3;
    out += `<path d="M${f(x - s)} ${f(y)} L${f(x + lean)} ${f(y - h)} L${f(x + s)} ${f(y)} Z" fill="${C['map-land-2']}"/>`;
    out += `<path d="M${f(x + lean)} ${f(y - h)} L${f(x + s)} ${f(y)} L${f(x + s * 0.15)} ${f(y)} Z" fill="${C['map-relief']}"/>`;
    if (s > 5.2)
      out += `<path d="M${f(x + lean)} ${f(y - h)} L${f(x + lean - s * 0.22)} ${f(y - h * 0.7)} L${f(x + lean + s * 0.24)} ${f(y - h * 0.7)} Z" fill="#fbf8f2"/>`;
  }
  return out;
}

type MapOpts = {
  view: [number, number, number, number];
  /** Maßstab für Linien und Schrift (1 = Übersichts-Doppelseite). */
  k?: number;
  labels?: 'full' | 'chapter' | 'none';
  stops?: boolean;
  highlight?: number[]; // hervorgehobene Etappen (Kapitel)
  returnLeg?: boolean;
};

const reliefSvg = relief(rng(7));

export function mapSvg(o: MapOpts): string {
  const k = o.k ?? 1;
  const [vx, vy, vw, vh] = o.view;
  const accent = 'var(--tvb-accent)';
  const parts: string[] = [];
  parts.push(`<rect x="-10" y="-10" width="440" height="235" fill="${C['map-water-deep']}"/>`);
  // Küstenbänder (Wasserlinien) und Land
  parts.push(
    `<path d="${path(LAND, true)}" fill="${C['map-water']}" stroke="${C['map-water']}" stroke-width="${f(7 * k)}" stroke-linejoin="round"/>`,
  );
  parts.push(
    `<path d="${path(LAND, true)}" fill="${C['map-land']}" stroke="#c4d4d8" stroke-width="${f(2.6 * k)}" stroke-linejoin="round"/>`,
  );
  for (const isl of ISLANDS) {
    parts.push(
      `<path d="${path(isl, true)}" fill="${C['map-water']}" stroke="${C['map-water']}" stroke-width="${f(4 * k)}" stroke-linejoin="round"/>`,
    );
  }
  for (const isl of ISLANDS) {
    parts.push(
      `<path d="${path(isl, true)}" fill="${C['map-land']}" stroke="#c4d4d8" stroke-width="${f(1.6 * k)}" stroke-linejoin="round"/>`,
    );
  }
  parts.push(`<path d="${path(LAND, true)}" fill="${C['map-land']}"/>`);
  for (const isl of ISLANDS) parts.push(`<path d="${path(isl, true)}" fill="${C['map-land']}"/>`);
  parts.push(`<g>${reliefSvg}</g>`);
  for (const lake of LAKES) parts.push(`<path d="${path(lake, true)}" fill="${C['map-water']}"/>`);
  for (const rv of RIVERS)
    parts.push(
      `<path d="${path(rv)}" fill="none" stroke="${C['map-water']}" stroke-width="${f(0.5 * k)}" stroke-linecap="round"/>`,
    );
  for (const b of BORDERS)
    parts.push(
      `<path d="${path(b)}" fill="none" stroke="${C['map-border']}" stroke-width="${f(0.3 * k)}" stroke-dasharray="${f(1.6 * k)} ${f(0.9 * k)}"/>`,
    );

  // Route: weiße Kontur, dann Akzent; Linienart je Verkehrsmittel
  for (const leg of LEGS) {
    if (leg.kind === 'return' && !o.returnLeg) continue;
    const d = smooth(leg.pts);
    if (leg.kind === 'return') {
      parts.push(`<path d="${d}" fill="none" stroke="#ffffff" stroke-width="${f(1.4 * k)}" stroke-linecap="round"/>`);
      parts.push(
        `<path d="${d}" fill="none" stroke="${C['muted']}" stroke-width="${f(0.45 * k)}" stroke-dasharray="${f(0.1 * k)} ${f(1.2 * k)}" stroke-linecap="round"/>`,
      );
      continue;
    }
    parts.push(
      `<path d="${d}" fill="none" stroke="#ffffff" stroke-width="${f(2.3 * k)}" stroke-linecap="round" stroke-linejoin="round"/>`,
    );
    const dash =
      leg.kind === 'ferry'
        ? ` stroke-dasharray="${f(2.2 * k)} ${f(1.3 * k)}"`
        : leg.kind === 'foot'
          ? ` stroke-dasharray="${f(0.05 * k)} ${f(1.05 * k)}"`
          : '';
    parts.push(
      `<path d="${d}" fill="none" stroke="${accent}" stroke-width="${f((leg.kind === 'foot' ? 0.75 : 1.1) * k)}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`,
    );
  }

  const label = (x: number, y: number, text: string, cls: string, anchor = 'middle') =>
    `<text x="${f(x)}" y="${f(y)}" class="${cls}" text-anchor="${anchor}" style="font-size:${f(k * (cls.includes('country') ? 2.5 : cls.includes('sea') ? 3.4 : 2.15))}px">${text}</text>`;

  if (o.labels !== 'none') {
    const countries: [number, number, string][] = [
      [70, 14, 'DEUTSCHLAND'],
      [150, 50, 'ÖSTERREICH'],
      [294, 92, 'SLOWENIEN'],
      [350, 140, 'KROATIEN'],
      [118, 122, 'ITALIEN'],
    ];
    for (const [x, y, t] of countries) parts.push(label(x, y, t, 'map-country'));
    parts.push(label(160, 182, 'Adria', 'map-sea'));
  }

  if (o.stops !== false) {
    for (const s of STOPS) {
      const hi = !o.highlight || o.highlight.includes(s.n);
      const [x, y] = s.p;
      const rad = 2.1 * k;
      parts.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rad + 0.45 * k)}" fill="#ffffff"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(rad)}" fill="${hi ? accent : C['muted']}"/>`,
        `<text x="${f(x)}" y="${f(y + 0.78 * k)}" class="map-num" text-anchor="middle" style="font-size:${f(2.2 * k)}px">${s.n}</text>`,
      );
      if (o.labels === 'full' || (o.labels === 'chapter' && hi)) {
        const off = 3.4 * k;
        const pos =
          s.label === 'r'
            ? ([x + off, y + 0.75 * k, 'start'] as const)
            : s.label === 'l'
              ? ([x - off, y + 0.75 * k, 'end'] as const)
              : s.label === 't'
                ? ([x, y - off, 'middle'] as const)
                : ([x, y + off + 1.6 * k, 'middle'] as const);
        parts.push(
          `<text x="${f(pos[0])}" y="${f(pos[1])}" class="map-place" text-anchor="${pos[2]}" style="font-size:${f(2.25 * k)}px" stroke="#ffffff" stroke-width="${f(0.7 * k)}" paint-order="stroke" stroke-linejoin="round">${s.name}</text>`,
        );
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" class="map-svg" viewBox="${vx} ${vy} ${vw} ${vh}" preserveAspectRatio="xMidYMid slice">${parts.join('')}</svg>`;
}

/** Routen-Signatur: nur die Linie der Reise als Zeichen (Titel- und Schlussseite). */
function signatureSvg(): string {
  const d = LEGS.filter((l) => l.kind === 'car' || l.kind === 'ferry')
    .map((l) => smooth(l.pts))
    .join(' ');
  const ret = smooth(LEGS.find((l) => l.kind === 'return')!.pts);
  const stops = STOPS.map((s) => `<circle cx="${f(s.p[0])}" cy="${f(s.p[1])}" r="1.7" fill="var(--tvb-accent)"/>`).join(
    '',
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" class="sig-svg" viewBox="40 8 330 190"><path d="${ret}" fill="none" stroke="${C['rule-strong']}" stroke-width="0.9" stroke-dasharray="0.1 2.2" stroke-linecap="round"/><path d="${d}" fill="none" stroke="var(--tvb-accent)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>${stops}<circle cx="${f(sp(1)[0])}" cy="${f(sp(1)[1])}" r="3.4" fill="none" stroke="var(--tvb-accent)" stroke-width="0.9"/></svg>`;
}

// ---------------------------------------------------------------------------------------------
// Länder-Silhouetten (stark vereinfacht, Platzhalter bis Natural Earth in Phase 5). Normiert auf 100.

const LAENDER: Record<string, Pt[]> = {
  de: [
    [38, 0],
    [48, 4],
    [52, 0],
    [62, 6],
    [70, 4],
    [78, 10],
    [80, 22],
    [86, 30],
    [84, 44],
    [90, 56],
    [80, 62],
    [86, 74],
    [92, 86],
    [84, 92],
    [72, 90],
    [60, 96],
    [48, 94],
    [36, 98],
    [28, 92],
    [26, 80],
    [18, 72],
    [14, 58],
    [8, 48],
    [10, 34],
    [18, 26],
    [20, 14],
    [30, 10],
  ],
  at: [
    [0, 40],
    [10, 34],
    [22, 38],
    [30, 30],
    [42, 32],
    [50, 22],
    [60, 18],
    [66, 6],
    [80, 4],
    [92, 10],
    [100, 22],
    [96, 36],
    [92, 52],
    [80, 58],
    [66, 62],
    [50, 60],
    [38, 64],
    [26, 58],
    [14, 56],
    [4, 52],
  ],
  si: [
    [4, 30],
    [16, 22],
    [30, 18],
    [44, 8],
    [60, 4],
    [78, 2],
    [92, 10],
    [100, 6],
    [96, 22],
    [86, 34],
    [90, 46],
    [78, 56],
    [70, 62],
    [58, 60],
    [46, 70],
    [36, 64],
    [24, 66],
    [14, 58],
    [10, 46],
    [0, 42],
  ],
  hr: [
    [20, 0],
    [34, 6],
    [50, 4],
    [66, 10],
    [80, 8],
    [100, 16],
    [96, 26],
    [80, 26],
    [66, 24],
    [52, 22],
    [44, 30],
    [40, 42],
    [46, 52],
    [58, 64],
    [72, 78],
    [86, 92],
    [84, 98],
    [72, 94],
    [56, 82],
    [42, 70],
    [30, 56],
    [22, 44],
    [14, 40],
    [8, 30],
    [10, 18],
  ],
};

export async function writeMapAssets(assetsDir: string): Promise<void> {
  await mkdir(`${assetsDir}/map`, { recursive: true });
  const karten = {
    uebersicht: mapSvg({ view: [0, 0, 416, 211], labels: 'full', returnLeg: true }),
    kapitel: mapSvg({ view: [214, 64, 70, 62], k: 0.9, labels: 'chapter', highlight: [5, 6, 7] }),
    rueckseite: mapSvg({ view: [40, 6, 330, 200], k: 1.25, labels: 'none', returnLeg: true }),
    kopf: mapSvg({ view: [40, 6, 330, 200], k: 2.2, labels: 'none', stops: false }),
    signatur: signatureSvg(),
  };
  const laender: Record<string, string> = {};
  const lr = rng(5);
  for (const [id, pts] of Object.entries(LAENDER)) laender[id] = path(fractal(pts, lr, 3, 0.18, true), true);
  const js = `// Erzeugt von tools/map.ts (pnpm mockups:assets). Stilisierte, erfundene Geografie.\nwindow.TVB_KARTEN = ${JSON.stringify(karten)};\nwindow.TVB_LAENDER = ${JSON.stringify(laender)};\n`;
  await writeFile(`${assetsDir}/map/karten.js`, js);
  console.log('karten.js');
}
