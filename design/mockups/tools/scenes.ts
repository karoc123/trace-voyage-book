// Prozedurale, fotoähnliche Landschaften als SVG (synthetisch, keine echten Fotos).
// Jede Szene ist deterministisch (fester Seed). Gerastert und mit Körnung versehen wird in assets.ts.

export type Rng = () => number;

export function rng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (n: number) =>
  Math.round(Math.max(0, Math.min(255, n)))
    .toString(16)
    .padStart(2, '0');

function parse(c: string): [number, number, number] {
  const v = c.replace('#', '');
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

/** Lineare Mischung zweier Hex-Farben. */
export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  return `#${hex(r1 + (r2 - r1) * t)}${hex(g1 + (g2 - g1) * t)}${hex(b1 + (b2 - b1) * t)}`;
}

const f = (n: number) => n.toFixed(1);

/** 1-D-Mittelpunktverschiebung: gezackte Kammlinie von x0 bis x1. */
function ridgePoints(r: Rng, x0: number, x1: number, base: number, amp: number, rough: number, depth = 8) {
  const n = 2 ** depth + 1;
  const ys = new Array<number>(n).fill(base);
  ys[0] = base + (r() - 0.5) * amp;
  ys[n - 1] = base + (r() - 0.5) * amp;
  let step = n - 1;
  let scale = amp;
  while (step > 1) {
    const half = step / 2;
    for (let i = half; i < n; i += step) {
      ys[i] = ((ys[i - half] ?? base) + (ys[i + half] ?? base)) / 2 + (r() - 0.5) * scale;
    }
    step = half;
    scale *= step > (n - 1) / 16 ? 0.78 : rough;
  }
  return ys.map((y, i) => [x0 + ((x1 - x0) * i) / (n - 1), y] as [number, number]);
}

type Pt = [number, number];
const poly = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join(' ');

export type Layer = {
  base: number; // Anteil der Höhe
  amp: number; // Anteil der Höhe
  rough?: number;
  top: string;
  bottom: string;
  trees?: number; // Baumdichte 0..1
  blur?: 'S' | 'M'; // Tiefenunschärfe für ferne Schichten
  texture?: number; // Stärke der Geländetextur 0..1 (Standard 0.5)
  treeSize?: number; // Anteil der Höhe
  snow?: number; // Schneegrenze als Anteil unter dem höchsten Punkt (0 = kein Schnee)
  seed?: number;
};

export type Scene = {
  w: number;
  h: number;
  seed: number;
  sky: [number, string][];
  sun?: { x: number; y: number; r: number; core: string; glow: string; glowR?: number };
  clouds?: { n: number; y: [number, number]; color: string; shade: string; size?: number };
  layers: Layer[];
  water?: { y: number; top: string; bottom: string; reflect?: boolean; sunPath?: string; ripples?: string };
  mist?: { y: number; h: number; color: string }[];
  extras?: (ctx: Ctx) => string;
  extrasBehindWater?: (ctx: Ctx) => string;
  vignette?: number;
  warmth?: string; // Farbstich als Verlauf über alles (Raster, nicht im Druck-CSS)
};

export type Ctx = { w: number; h: number; r: Rng; ridges: Pt[][] };

function conifer(x: number, y: number, s: number, color: string): string {
  const w = s * 0.32;
  return `<path d="M${f(x)} ${f(y - s)} L${f(x + w * 0.55)} ${f(y - s * 0.55)} L${f(x + w * 0.3)} ${f(y - s * 0.55)} L${f(x + w)} ${f(y)} L${f(x - w)} ${f(y)} L${f(x - w * 0.3)} ${f(y - s * 0.55)} L${f(x - w * 0.55)} ${f(y - s * 0.55)} Z" fill="${color}"/>`;
}

function cloud(r: Rng, cx: number, cy: number, size: number, color: string, shade: string, id: string): string {
  let parts = '';
  const n = 5 + Math.floor(r() * 6);
  for (let i = 0; i < n; i++) {
    const dx = (r() - 0.5) * size * 2.2;
    const dy = (r() - 0.6) * size * 0.45;
    const rx = size * (0.35 + r() * 0.5);
    const ry = rx * (0.45 + r() * 0.25);
    parts += `<ellipse cx="${f(cx + dx)}" cy="${f(cy + dy + ry * 0.25)}" rx="${f(rx)}" ry="${f(ry)}" fill="${shade}"/>`;
    parts += `<ellipse cx="${f(cx + dx)}" cy="${f(cy + dy)}" rx="${f(rx * 0.92)}" ry="${f(ry * 0.85)}" fill="${color}"/>`;
  }
  return `<g filter="url(#${id})">${parts}</g>`;
}

export function renderScene(s: Scene): string {
  const { w, h } = s;
  const r = rng(s.seed);
  const defs: string[] = [];
  const body: string[] = [];
  const ridges: Pt[][] = [];

  defs.push(
    `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">${s.sky
      .map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`)
      .join('')}</linearGradient>`,
    `<filter id="blurS" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${f(w / 700)}"/></filter>`,
    `<filter id="blurM" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f(w / 160)}"/></filter>`,
    `<filter id="blurC" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f(w / 340)}"/></filter>`,
    `<filter id="blurL" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f(w / 45)}"/></filter>`,
  );
  body.push(`<rect width="${w}" height="${h}" fill="url(#sky)"/>`);

  if (s.sun) {
    const { x, y, r: sr, core, glow, glowR = 6 } = s.sun;
    defs.push(
      `<radialGradient id="glow"><stop offset="0" stop-color="${glow}" stop-opacity="0.85"/><stop offset="0.35" stop-color="${glow}" stop-opacity="0.35"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>`,
    );
    body.push(
      `<circle cx="${f(x * w)}" cy="${f(y * h)}" r="${f(sr * w * glowR)}" fill="url(#glow)"/>`,
      `<circle cx="${f(x * w)}" cy="${f(y * h)}" r="${f(sr * w)}" fill="${core}" filter="url(#blurS)"/>`,
    );
  }

  if (s.clouds) {
    const c = s.clouds;
    for (let i = 0; i < c.n; i++) {
      const cy = (c.y[0] + r() * (c.y[1] - c.y[0])) * h;
      const size = (c.size ?? 0.06) * w * (0.6 + r() * 0.8) * (0.6 + (cy / h) * 0.8);
      body.push(cloud(r, r() * w, cy, size, c.color, c.shade, 'blurC'));
    }
  }

  const drawLayers = (layers: Layer[], target: string[], mirrorY?: number, tint?: string) => {
    for (const L of layers) {
      const lr = rng(L.seed ?? Math.floor(r() * 1e9));
      const pts = ridgePoints(lr, -20, w + 20, L.base * h, L.amp * h, L.rough ?? 0.52);
      if (mirrorY === undefined) ridges.push(pts);
      const id = `g${defs.length}`;
      const top = tint ? mix(L.top, tint, 0.45) : L.top;
      const bottom = tint ? mix(L.bottom, tint, 0.55) : L.bottom;
      defs.push(
        `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`,
      );
      const minY = Math.min(...pts.map((p) => p[1]));
      const bottomY = h + 20;
      const shape = `${poly(pts)} L${w + 20} ${bottomY} L-20 ${bottomY} Z`;
      const tex = L.texture ?? 0.55;
      const texId = `t${defs.length}`;
      if (tex > 0) {
        const slope = (2.6 * tex).toFixed(2);
        const icpt = (1.04 - 1.3 * tex).toFixed(2);
        defs.push(
          `<filter id="${texId}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${(9 / w).toFixed(4)} ${(14 / w).toFixed(4)}" numOctaves="5" seed="${Math.floor(lr() * 999)}" result="n"/><feColorMatrix in="n" type="saturate" values="0" result="g"/><feComponentTransfer in="g" result="m"><feFuncR type="linear" slope="${slope}" intercept="${icpt}"/><feFuncG type="linear" slope="${slope}" intercept="${icpt}"/><feFuncB type="linear" slope="${slope}" intercept="${icpt}"/></feComponentTransfer><feBlend in="SourceGraphic" in2="m" mode="multiply" result="b"/><feComposite in="b" in2="SourceGraphic" operator="in"/></filter>`,
        );
      }
      // Schattenseiten (Licht von links): pro Kammpunkt die geglättete Steigung bestimmen und
      // abfallende Hänge mit weich auslaufenden Streifen abdunkeln (danach weichgezeichnet).
      let shade = '';
      const shadeColor = mix(top, '#0b0f1a', 0.35);
      const gid = `sg${defs.length}`;
      defs.push(
        `<linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shadeColor}" stop-opacity="1"/><stop offset="1" stop-color="${shadeColor}" stop-opacity="0"/></linearGradient>`,
      );
      const win = 14;
      const depth = Math.max(L.amp * h * 0.55, h * 0.05);
      const dx = pts[1]![0] - pts[0]![0] + 0.6;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - win)]!;
        const b = pts[Math.min(pts.length - 1, i + win)]!;
        const slope = (b[1] - a[1]) / (b[0] - a[0]);
        if (slope <= 0.05) continue;
        const k = Math.min(0.5, slope * 0.7);
        const [x, y] = pts[i]!;
        shade += `<rect x="${f(x - dx / 2)}" y="${f(y - 2)}" width="${f(dx)}" height="${f(depth)}" fill="url(#${gid})" fill-opacity="${k.toFixed(2)}"/>`;
      }
      shade = `<g filter="url(#blurM)">${shade}</g>`;
      const clipS = `s${defs.length}`;
      defs.push(`<clipPath id="${clipS}"><path d="${shape}"/></clipPath>`);
      let g = `<g${tex > 0 ? ` filter="url(#${texId})"` : ''}><path d="${shape}" fill="url(#${id})"/><g clip-path="url(#${clipS})">${shade}</g></g>`;
      if (L.snow) {
        const clip = `c${defs.length}`;
        defs.push(`<clipPath id="${clip}"><path d="${shape}"/></clipPath>`);
        const line = minY + L.snow * h;
        const snowPts = ridgePoints(lr, -20, w + 20, line, L.snow * h * 0.9, 0.62).map(([x, y]) => [x, y] as Pt);
        const snowColor = tint ? mix('#f4f6f8', tint, 0.4) : '#eef2f5';
        g += `<g clip-path="url(#${clip})"><path d="M-20 -20 L${w + 20} -20 ${poly(snowPts.slice().reverse()).replace('M', 'L')} Z" fill="${snowColor}"/>`;
        g += `</g>`;
      }
      if (L.trees) {
        const size = (L.treeSize ?? 0.04) * h;
        const color = tint ? mix(L.top, tint, 0.45) : L.top;
        for (let i = 0; i < pts.length; i++) {
          if (lr() > L.trees) continue;
          const [x, y] = pts[i]!;
          const s2 = size * (0.6 + lr() * 0.8);
          g += conifer(x + (lr() - 0.5) * 4, y + s2 * 0.25, s2, color);
        }
      }
      if (L.blur) g = `<g filter="url(#blur${L.blur})">${g}</g>`;
      if (mirrorY !== undefined) {
        g = `<g transform="translate(0 ${f(2 * mirrorY)}) scale(1 -1)">${g}</g>`;
      }
      target.push(g);
    }
  };

  if (s.water) {
    const wy = s.water.y * h;
    const behind = s.layers.filter((L) => L.base < s.water!.y);
    const front = s.layers.filter((L) => L.base >= s.water!.y);
    drawLayers(behind, body);
    if (s.mist) for (const m of s.mist) body.push(mistBand(m, w, h, defs));
    if (s.extrasBehindWater) body.push(s.extrasBehindWater({ w, h, r, ridges }));
    defs.push(
      `<linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.water.top}"/><stop offset="1" stop-color="${s.water.bottom}"/></linearGradient>`,
      `<clipPath id="waterClip"><rect x="0" y="${f(wy)}" width="${w}" height="${f(h - wy)}"/></clipPath>`,
    );
    body.push(`<rect x="0" y="${f(wy)}" width="${w}" height="${f(h - wy)}" fill="url(#water)"/>`);
    if (s.water.reflect) {
      const refl: string[] = [];
      // Spiegelung: Himmel nahe Horizont und Bergschichten, gedämpft, leicht unscharf
      drawLayers(behind, refl, wy, s.water.top);
      body.push(`<g clip-path="url(#waterClip)" filter="url(#blurS)">${refl.join('')}</g>`);
    }
    if (s.water.sunPath && s.sun) {
      const sx = s.sun.x * w;
      let rip = '';
      for (let i = 0; i < 90; i++) {
        const t = r();
        const y = wy + 2 + t * t * (h - wy);
        const spread = (6 + t * 70) * (w / 1440);
        rip += `<rect x="${f(sx + (r() - 0.5) * spread * 2.4 - spread / 2)}" y="${f(y)}" width="${f(spread * (0.4 + r()))}" height="${f(1 + t * 3)}" fill="${s.water.sunPath}"/>`;
      }
      body.push(`<g clip-path="url(#waterClip)" filter="url(#blurS)">${rip}</g>`);
    }
    if (s.water.ripples) {
      let rip = '';
      for (let i = 0; i < 150; i++) {
        const t = r();
        const y = wy + 3 + t * t * (h - wy);
        const len = (8 + t * 120) * (w / 1440);
        rip += `<rect x="${f(r() * w)}" y="${f(y)}" width="${f(len)}" height="${f(0.5 + t * 1.2)}" fill="${mix(s.water.ripples, s.water.bottom, 0.35 * (1 - t))}"/>`;
      }
      body.push(`<g clip-path="url(#waterClip)">${rip}</g>`);
    }
    drawLayers(front, body);
  } else {
    // Nebel zwischen den Schichten
    s.layers.forEach((L, i) => {
      drawLayers([L], body);
      const m = s.mist?.[i];
      if (m) body.push(mistBand(m, w, h, defs));
    });
  }

  if (s.extras) body.push(s.extras({ w, h, r, ridges }));

  if (s.warmth) {
    defs.push(
      `<linearGradient id="warm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${s.warmth}" stop-opacity="0.12"/><stop offset="1" stop-color="${s.warmth}" stop-opacity="0"/></linearGradient>`,
    );
    body.push(`<rect width="${w}" height="${h}" fill="url(#warm)"/>`);
  }
  const v = s.vignette ?? 0.35;
  defs.push(
    `<radialGradient id="vig" cx="0.5" cy="0.5" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${v}"/></radialGradient>`,
  );
  body.push(`<rect width="${w}" height="${h}" fill="url(#vig)"/>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs.join('')}</defs>${body.join('')}</svg>`;
}

function mistBand(m: { y: number; h: number; color: string }, w: number, h: number, defs: string[]): string {
  const id = `m${defs.length}`;
  defs.push(
    `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${m.color}" stop-opacity="0"/><stop offset="0.5" stop-color="${m.color}" stop-opacity="0.75"/><stop offset="1" stop-color="${m.color}" stop-opacity="0"/></linearGradient>`,
  );
  return `<rect x="0" y="${f((m.y - m.h / 2) * h)}" width="${w}" height="${f(m.h * h)}" fill="url(#${id})"/>`;
}

// ---------------------------------------------------------------------------------------------
// Vordergrund-Elemente

export function camperVan(x: number, y: number, s: number, body = '#e9e4da', accent = '#2f6f86'): string {
  // x,y = linke untere Ecke auf dem Boden, s = Länge in px
  const h = s * 0.5;
  const wheel = s * 0.085;
  return `<g>
  <ellipse cx="${f(x + s * 0.5)}" cy="${f(y + 1)}" rx="${f(s * 0.55)}" ry="${f(s * 0.035)}" fill="#1b1a18" opacity="0.55"/>
  <path d="M${f(x)} ${f(y - wheel * 0.6)} L${f(x)} ${f(y - h * 0.82)} Q${f(x)} ${f(y - h)} ${f(x + s * 0.06)} ${f(y - h)} L${f(x + s * 0.74)} ${f(y - h)} L${f(x + s * 0.86)} ${f(y - h * 0.62)} L${f(x + s * 0.98)} ${f(y - h * 0.52)} Q${f(x + s)} ${f(y - h * 0.5)} ${f(x + s)} ${f(y - h * 0.4)} L${f(x + s)} ${f(y - wheel * 0.6)} Z" fill="${body}"/>
  <rect x="${f(x)}" y="${f(y - h * 0.42)}" width="${f(s)}" height="${f(h * 0.1)}" fill="${accent}"/>
  <path d="M${f(x + s * 0.755)} ${f(y - h * 0.93)} L${f(x + s * 0.84)} ${f(y - h * 0.62)} L${f(x + s * 0.755)} ${f(y - h * 0.62)} Z" fill="#2a3540"/>
  <rect x="${f(x + s * 0.08)}" y="${f(y - h * 0.86)}" width="${f(s * 0.22)}" height="${f(h * 0.26)}" rx="2" fill="#33414c"/>
  <rect x="${f(x + s * 0.36)}" y="${f(y - h * 0.86)}" width="${f(s * 0.3)}" height="${f(h * 0.26)}" rx="2" fill="#33414c"/>
  <circle cx="${f(x + s * 0.2)}" cy="${f(y - wheel * 0.6)}" r="${f(wheel)}" fill="#1c1c1c"/>
  <circle cx="${f(x + s * 0.2)}" cy="${f(y - wheel * 0.6)}" r="${f(wheel * 0.45)}" fill="#8d8d8d"/>
  <circle cx="${f(x + s * 0.8)}" cy="${f(y - wheel * 0.6)}" r="${f(wheel)}" fill="#1c1c1c"/>
  <circle cx="${f(x + s * 0.8)}" cy="${f(y - wheel * 0.6)}" r="${f(wheel * 0.45)}" fill="#8d8d8d"/>
</g>`;
}

export function sailboat(
  x: number,
  y: number,
  s: number,
  hull = '#f3efe8',
  sail = '#f7f4ee',
  dark = '#2a2f33',
): string {
  return `<g>
  <path d="M${f(x - s * 0.5)} ${f(y)} L${f(x + s * 0.5)} ${f(y)} L${f(x + s * 0.38)} ${f(y + s * 0.12)} L${f(x - s * 0.4)} ${f(y + s * 0.12)} Z" fill="${hull}"/>
  <rect x="${f(x - s * 0.02)}" y="${f(y - s * 1.1)}" width="${f(Math.max(1, s * 0.02))}" height="${f(s * 1.1)}" fill="${dark}"/>
  <path d="M${f(x + s * 0.02)} ${f(y - s * 1.05)} L${f(x + s * 0.42)} ${f(y - s * 0.06)} L${f(x + s * 0.02)} ${f(y - s * 0.06)} Z" fill="${sail}"/>
  <path d="M${f(x - s * 0.03)} ${f(y - s * 0.9)} L${f(x - s * 0.3)} ${f(y - s * 0.06)} L${f(x - s * 0.03)} ${f(y - s * 0.06)} Z" fill="${mix(sail, dark, 0.15)}"/>
</g>`;
}

/** Häuser einer Altstadt am Hang, Dächer in Terrakotta. */
export function town(r: Rng, x0: number, x1: number, yBase: (x: number) => number, scale: number): string {
  const walls = ['#efe3cf', '#e8d6b8', '#f2ebdd', '#e3c9a4', '#d9c2a0', '#f0dcc0', '#e6e0d3'];
  const roofs = ['#b5532f', '#c4653a', '#a24a2b', '#c97a4a', '#9c4429'];
  let out = '';
  const rows = 4;
  for (let row = rows - 1; row >= 0; row--) {
    let x = x0 + r() * 10;
    while (x < x1) {
      const bw = scale * (0.7 + r() * 0.9);
      const bh = scale * (0.55 + r() * 0.7);
      const gy = yBase(x) + row * scale * 0.42;
      const wall = walls[Math.floor(r() * walls.length)]!;
      const roof = roofs[Math.floor(r() * roofs.length)]!;
      const shade = mix(wall, '#6b5a48', 0.32);
      out += `<rect x="${f(x)}" y="${f(gy - bh)}" width="${f(bw)}" height="${f(bh + scale)}" fill="${wall}"/>`;
      out += `<rect x="${f(x + bw * 0.82)}" y="${f(gy - bh)}" width="${f(bw * 0.18)}" height="${f(bh + scale)}" fill="${shade}"/>`;
      out += `<path d="M${f(x - bw * 0.06)} ${f(gy - bh)} L${f(x + bw * 0.5)} ${f(gy - bh - bw * 0.28)} L${f(x + bw * 1.06)} ${f(gy - bh)} Z" fill="${roof}"/>`;
      const cols = Math.max(1, Math.floor(bw / (scale * 0.28)));
      for (let c = 0; c < cols; c++) {
        for (let k = 0; k < 2; k++) {
          if (r() < 0.25) continue;
          out += `<rect x="${f(x + bw * 0.12 + (c * (bw * 0.7)) / cols)}" y="${f(gy - bh + bh * 0.2 + k * bh * 0.38)}" width="${f(scale * 0.09)}" height="${f(scale * 0.14)}" fill="${r() < 0.5 ? '#4b4a46' : '#3c6b5e'}"/>`;
        }
      }
      x += bw * (0.92 + r() * 0.2);
    }
  }
  return out;
}

export function lighthouse(x: number, y: number, s: number): string {
  const w = s * 0.16;
  return `<g>
  <path d="M${f(x - w)} ${f(y)} L${f(x - w * 0.7)} ${f(y - s)} L${f(x + w * 0.7)} ${f(y - s)} L${f(x + w)} ${f(y)} Z" fill="#f4f1ea"/>
  <path d="M${f(x + w * 0.25)} ${f(y)} L${f(x + w * 0.2)} ${f(y - s)} L${f(x + w * 0.7)} ${f(y - s)} L${f(x + w)} ${f(y)} Z" fill="#d4d0c6"/>
  <path d="M${f(x - w * 0.9)} ${f(y - s * 0.3)} L${f(x + w * 0.9)} ${f(y - s * 0.3)} L${f(x + w * 0.86)} ${f(y - s * 0.42)} L${f(x - w * 0.86)} ${f(y - s * 0.42)} Z" fill="#c2412c"/>
  <path d="M${f(x - w * 0.8)} ${f(y - s * 0.62)} L${f(x + w * 0.8)} ${f(y - s * 0.62)} L${f(x + w * 0.76)} ${f(y - s * 0.74)} L${f(x - w * 0.76)} ${f(y - s * 0.74)} Z" fill="#c2412c"/>
  <rect x="${f(x - w * 0.95)}" y="${f(y - s * 1.03)}" width="${f(w * 1.9)}" height="${f(s * 0.04)}" fill="#2c2c2c"/>
  <rect x="${f(x - w * 0.5)}" y="${f(y - s * 1.15)}" width="${f(w)}" height="${f(s * 0.12)}" fill="#f6d98a"/>
  <path d="M${f(x - w * 0.6)} ${f(y - s * 1.15)} Q${f(x)} ${f(y - s * 1.28)} ${f(x + w * 0.6)} ${f(y - s * 1.15)} Z" fill="#c2412c"/>
</g>`;
}

export function summitCross(x: number, y: number, s: number, color = '#2b2622'): string {
  const t = s * 0.06;
  return `<g><rect x="${f(x - t / 2)}" y="${f(y - s)}" width="${f(t)}" height="${f(s)}" fill="${color}"/><rect x="${f(x - s * 0.3)}" y="${f(y - s * 0.78)}" width="${f(s * 0.6)}" height="${f(t)}" fill="${color}"/></g>`;
}

export function hiker(x: number, y: number, s: number, color = '#22201d', pack = '#c4532f'): string {
  return `<g>
  <circle cx="${f(x)}" cy="${f(y - s * 0.9)}" r="${f(s * 0.09)}" fill="${color}"/>
  <path d="M${f(x - s * 0.1)} ${f(y - s * 0.78)} L${f(x + s * 0.1)} ${f(y - s * 0.78)} L${f(x + s * 0.08)} ${f(y - s * 0.4)} L${f(x - s * 0.08)} ${f(y - s * 0.4)} Z" fill="${color}"/>
  <rect x="${f(x - s * 0.2)}" y="${f(y - s * 0.76)}" width="${f(s * 0.12)}" height="${f(s * 0.28)}" rx="${f(s * 0.03)}" fill="${pack}"/>
  <path d="M${f(x - s * 0.07)} ${f(y - s * 0.42)} L${f(x - s * 0.14)} ${f(y)} L${f(x - s * 0.06)} ${f(y)} L${f(x)} ${f(y - s * 0.3)} L${f(x + s * 0.06)} ${f(y)} L${f(x + s * 0.14)} ${f(y)} L${f(x + s * 0.07)} ${f(y - s * 0.42)} Z" fill="${color}"/>
</g>`;
}
