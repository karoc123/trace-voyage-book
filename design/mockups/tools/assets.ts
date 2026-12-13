// Erzeugt die synthetischen, fotoähnlichen Mockup-Bilder (PLAN.md 2.4: nur synthetische Daten).
// Formate wie im echten Data-Repo: 1440×810 (quer) und 810×1440 (hoch). Ausgabe: assets/img/*.jpg,
// deckend (ohne Alphakanal). Varianten mit „-dunkel“ haben die Abdunklung für Text ins Bild
// eingerechnet (PLAN.md 3.2). Aufruf: pnpm mockups:assets

import { mkdir, writeFile } from 'node:fs/promises';
import sharp, { type Sharp } from 'sharp';
import { mockupsDir } from './paths.ts';
import {
  camperVan,
  hiker,
  lighthouse,
  mix,
  renderScene,
  rng,
  sailboat,
  summitCross,
  town,
  type Scene,
} from './scenes.ts';
import { writeMapAssets } from './map.ts';

const L = { w: 1440, h: 810 };
const P = { w: 810, h: 1440 };

const SCENES: Record<string, Scene> = {
  // Bergsee in der Abendsonne (Cover)
  'bergsee-abend': {
    ...L,
    seed: 11,
    sky: [
      [0, '#2d4f7c'],
      [0.35, '#6f87ad'],
      [0.62, '#e6a77a'],
      [0.75, '#f4c58c'],
    ],
    sun: { x: 0.68, y: 0.5, r: 0.018, core: '#fff3d6', glow: '#ffc47a', glowR: 9 },
    clouds: { n: 7, y: [0.08, 0.38], color: '#f2c3a4', shade: '#9a86a6', size: 0.08 },
    layers: [
      { base: 0.42, amp: 0.4, rough: 0.55, top: '#7c86a6', bottom: '#a396a6', snow: 0.06, blur: 'S' },
      { base: 0.5, amp: 0.22, rough: 0.5, top: '#4d5873', bottom: '#6b6a7c' },
      { base: 0.6, amp: 0.1, rough: 0.6, top: '#253447', bottom: '#2c3b4a', trees: 0.55, treeSize: 0.05 },
      { base: 0.95, amp: 0.1, rough: 0.5, top: '#1d2a22', bottom: '#151d18', trees: 0.3, treeSize: 0.12 },
    ],
    water: { y: 0.62, top: '#c99b86', bottom: '#2b3a52', reflect: true, sunPath: '#ffd9a3', ripples: '#d8b3a0' },
    mist: [{ y: 0.6, h: 0.06, color: '#e9c2a8' }],
    vignette: 0.4,
  },
  // Gestaffelte Bergketten im Morgendunst
  bergmorgen: {
    ...L,
    seed: 23,
    sky: [
      [0, '#9bb6cf'],
      [0.5, '#dbe2e3'],
      [0.62, '#f2e2c9'],
    ],
    sun: { x: 0.3, y: 0.42, r: 0.02, core: '#fff8e8', glow: '#ffe2b0', glowR: 10 },
    layers: [
      { base: 0.42, amp: 0.32, top: '#a7b6c6', bottom: '#c3cbd3', snow: 0.06, blur: 'S' },
      { base: 0.52, amp: 0.22, top: '#8297ab', bottom: '#a9b6c1', blur: 'S' },
      { base: 0.63, amp: 0.16, top: '#5e7590', bottom: '#8798a8', trees: 0.4, treeSize: 0.035 },
      { base: 0.75, amp: 0.13, top: '#3d5368', bottom: '#5c6d7c', trees: 0.6, treeSize: 0.05 },
      { base: 0.9, amp: 0.12, top: '#1f2f3a', bottom: '#253540', trees: 0.75, treeSize: 0.09 },
    ],
    mist: [
      { y: 0.55, h: 0.12, color: '#eef0ee' },
      { y: 0.66, h: 0.12, color: '#e7ebec' },
      { y: 0.78, h: 0.1, color: '#dfe5e8' },
    ],
    vignette: 0.25,
  },
  // Türkisfarbene Küste mit Inseln am Mittag
  'kueste-mittag': {
    ...L,
    seed: 37,
    sky: [
      [0, '#3f7fc0'],
      [0.45, '#8dbbe2'],
      [0.52, '#cfe2ef'],
    ],
    clouds: { n: 9, y: [0.06, 0.32], color: '#ffffff', shade: '#c4d3e2', size: 0.07 },
    layers: [
      { base: 0.47, amp: 0.06, top: '#8ea5b8', bottom: '#9cb0bf', seed: 5 },
      { base: 0.5, amp: 0.08, top: '#6c8a7c', bottom: '#83998b', seed: 8 },
      { base: 0.98, amp: 0.55, rough: 0.58, top: '#8a7d68', bottom: '#5d5446', seed: 77 },
    ],
    water: { y: 0.52, top: '#3f8fb0', bottom: '#29b3b0', ripples: '#7fd3d0' },
    extras: ({ w, h, r }) => {
      let out = '';
      // Macchia-Büsche auf dem Felsen im Vordergrund
      for (let i = 0; i < 70; i++) {
        const x = r() * w * 0.5 + w * 0.5;
        const y = h * (0.72 + r() * 0.3);
        if (x < w * (1.4 - y / h)) continue;
        out += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(10 + r() * 30).toFixed(1)}" ry="${(6 + r() * 14).toFixed(1)}" fill="${mix('#4f6b3a', '#7f8d4a', r())}"/>`;
      }
      out += sailboat(w * 0.28, h * 0.6, 34);
      out += sailboat(w * 0.42, h * 0.57, 18);
      return out;
    },
    vignette: 0.28,
  },
  // Sonnenuntergang am Meer (Panorama)
  'meer-sonnenuntergang': {
    ...L,
    seed: 41,
    sky: [
      [0, '#22304f'],
      [0.25, '#5b4f75'],
      [0.48, '#d0767a'],
      [0.6, '#f2a25e'],
      [0.66, '#ffd18a'],
    ],
    sun: { x: 0.62, y: 0.635, r: 0.026, core: '#fff1c9', glow: '#ffb35c', glowR: 8 },
    clouds: { n: 8, y: [0.12, 0.45], color: '#f0957a', shade: '#6d5175', size: 0.1 },
    layers: [
      { base: 0.655, amp: 0.05, top: '#6a4f63', bottom: '#7a5a66', seed: 3 },
      { base: 0.99, amp: 0.3, rough: 0.6, top: '#1a1418', bottom: '#120e10', seed: 99 },
    ],
    water: { y: 0.665, top: '#c97a6a', bottom: '#3a3150', sunPath: '#ffd59a', ripples: '#a5677a' },
    extras: ({ w, h }) => sailboat(w * 0.38, h * 0.7, 42, '#2a1f26', '#2f242c', '#1c1418'),
    vignette: 0.45,
  },
  // Grünes Tal mit Fluss
  'tal-fluss': {
    ...L,
    seed: 53,
    sky: [
      [0, '#5d93c7'],
      [0.4, '#a8c9e3'],
      [0.48, '#e2ebe8'],
    ],
    clouds: { n: 8, y: [0.05, 0.3], color: '#fbfbf8', shade: '#c6cfd8', size: 0.06 },
    layers: [
      { base: 0.38, amp: 0.38, top: '#8fa0b3', bottom: '#a8b6bf', snow: 0.06, blur: 'S' },
      { base: 0.5, amp: 0.22, top: '#5d7a62', bottom: '#6f8a62', trees: 0.5, treeSize: 0.03 },
      { base: 0.66, amp: 0.12, top: '#4b7040', bottom: '#78964a', trees: 0.35, treeSize: 0.04 },
      { base: 0.86, amp: 0.08, top: '#7c9a43', bottom: '#5f7d34' },
    ],
    extras: ({ w, h }) => {
      // Fluss als geschwungenes Band
      const d = `M${w * 0.47} ${h * 0.66} C ${w * 0.52} ${h * 0.72}, ${w * 0.36} ${h * 0.78}, ${w * 0.44} ${h * 0.86} S ${w * 0.62} ${h * 0.95}, ${w * 0.55} ${h * 1.02} L ${w * 0.74} ${h * 1.02} C ${w * 0.76} ${h * 0.93}, ${w * 0.5} ${h * 0.86}, ${w * 0.49} ${h * 0.8} S ${w * 0.52} ${h * 0.7}, ${w * 0.48} ${h * 0.66} Z`;
      return `<path d="${d}" fill="#6fb3bf"/><path d="${d}" fill="none" stroke="#a6d3d6" stroke-width="2"/>`;
    },
    vignette: 0.3,
  },
  // Altstadt am Hang über dem Meer
  altstadt: {
    ...L,
    seed: 67,
    sky: [
      [0, '#4f8cc4'],
      [0.5, '#b6d2e6'],
    ],
    clouds: { n: 5, y: [0.05, 0.25], color: '#ffffff', shade: '#cdd8e3', size: 0.06 },
    layers: [
      { base: 0.42, amp: 0.12, top: '#8ea9a0', bottom: '#9db4a8', seed: 12 },
      { base: 0.6, amp: 0.25, rough: 0.45, top: '#7d8a5a', bottom: '#6e7a4e', seed: 13 },
    ],
    water: { y: 0.8, top: '#2f8aa8', bottom: '#1f6f8a', ripples: '#69b9cc' },
    extrasBehindWater: ({ w, h, r }) => {
      let out = town(r, w * 0.12, w * 0.88, (x) => h * (0.5 + Math.abs(x / w - 0.5) * 0.35), 46);
      // Kirchturm
      const cx = w * 0.52;
      out += `<rect x="${cx - 18}" y="${h * 0.22}" width="36" height="${h * 0.32}" fill="#efe6d6"/><rect x="${cx + 8}" y="${h * 0.22}" width="10" height="${h * 0.32}" fill="#cbbfa9"/><path d="M${cx - 22} ${h * 0.22} L${cx} ${h * 0.13} L${cx + 22} ${h * 0.22} Z" fill="#a24a2b"/><rect x="${cx - 7}" y="${h * 0.26}" width="14" height="22" fill="#3b3a36"/>`;
      out += `<rect x="0" y="${h * 0.765}" width="${w}" height="${h * 0.04}" fill="#d9cdb8"/>`;
      return out;
    },
    extras: ({ w, h }) => sailboat(w * 0.72, h * 0.88, 40) + sailboat(w * 0.2, h * 0.92, 28),
    vignette: 0.25,
  },
  // Passstraße mit Camper
  passstrasse: {
    ...L,
    seed: 79,
    sky: [
      [0, '#4c83bd'],
      [0.45, '#b7cfe4'],
    ],
    clouds: { n: 6, y: [0.05, 0.3], color: '#ffffff', shade: '#c8d2dc', size: 0.07 },
    layers: [
      { base: 0.38, amp: 0.42, top: '#8796ab', bottom: '#a6aeb6', snow: 0.08, blur: 'S' },
      { base: 0.52, amp: 0.24, top: '#64776a', bottom: '#7d8a6e', trees: 0.3, treeSize: 0.03 },
      { base: 0.7, amp: 0.08, top: '#8c9a5a', bottom: '#7a8a4c' },
    ],
    extras: ({ w, h }) => {
      const road = `M${w * 0.18} ${h} C ${w * 0.4} ${h * 0.86}, ${w * 0.6} ${h * 0.8}, ${w * 0.56} ${h * 0.72} S ${w * 0.62} ${h * 0.66}, ${w * 0.66} ${h * 0.64} L ${w * 0.675} ${h * 0.645} C ${w * 0.66} ${h * 0.67}, ${w * 0.62} ${h * 0.7}, ${w * 0.66} ${h * 0.75} S ${w * 0.84} ${h * 0.92}, ${w * 0.82} ${h} Z`;
      const center = `M${w * 0.5} ${h} C ${w * 0.62} ${h * 0.88}, ${w * 0.66} ${h * 0.8}, ${w * 0.6} ${h * 0.73}`;
      return `<path d="${road}" fill="#55595b"/><path d="${center}" fill="none" stroke="#efe9d8" stroke-width="5" stroke-dasharray="26 22"/>${camperVan(w * 0.52, h * 0.865, 150)}`;
    },
    vignette: 0.28,
  },
  // Bucht mit Camper in der goldenen Stunde
  'bucht-camper': {
    ...L,
    seed: 83,
    sky: [
      [0, '#6a8fb6'],
      [0.4, '#e9c79b'],
      [0.55, '#f6d6a6'],
    ],
    sun: { x: 0.18, y: 0.46, r: 0.022, core: '#fff4d8', glow: '#ffd08a', glowR: 8 },
    clouds: { n: 5, y: [0.08, 0.3], color: '#f7dcc0', shade: '#b4a2a8', size: 0.08 },
    layers: [{ base: 0.5, amp: 0.1, top: '#8a8aa0', bottom: '#9a96a2', seed: 21 }],
    water: { y: 0.55, top: '#d9b892', bottom: '#3f7f95', sunPath: '#ffe1aa', ripples: '#a9c6c8' },
    extras: ({ w, h, r }) => {
      let out = `<path d="M0 ${h * 0.8} C ${w * 0.3} ${h * 0.74}, ${w * 0.6} ${h * 0.76}, ${w} ${h * 0.7} L ${w} ${h} L 0 ${h} Z" fill="#e3cfa6"/>`;
      out += `<path d="M0 ${h * 0.8} C ${w * 0.3} ${h * 0.74}, ${w * 0.6} ${h * 0.76}, ${w} ${h * 0.7}" fill="none" stroke="#f3ece0" stroke-width="5"/>`;
      for (let i = 0; i < 180; i++)
        out += `<circle cx="${(r() * w).toFixed(1)}" cy="${(h * (0.8 + r() * 0.2)).toFixed(1)}" r="${(1 + r() * 2.5).toFixed(1)}" fill="${mix('#c9b089', '#f1e3c4', r())}"/>`;
      // Pinien rechts
      out += `<rect x="${w * 0.86}" y="${h * 0.32}" width="10" height="${h * 0.42}" fill="#3a2c22"/><ellipse cx="${w * 0.87}" cy="${h * 0.3}" rx="120" ry="42" fill="#2f4a2c"/><ellipse cx="${w * 0.9}" cy="${h * 0.26}" rx="80" ry="30" fill="#3d5a35"/>`;
      out += camperVan(w * 0.56, h * 0.82, 190, '#f1ece2', '#c4532f');
      out += hiker(w * 0.4, h * 0.86, 70);
      return out;
    },
    vignette: 0.32,
  },
  // Wald mit Lichtstrahlen (hoch)
  'wald-licht': {
    ...P,
    seed: 97,
    sky: [
      [0, '#c9d6a8'],
      [0.6, '#7c9a5e'],
      [1, '#3c5233'],
    ],
    layers: [],
    extras: ({ w, h, r }) => {
      let out = '';
      // Lichtstrahlen
      for (let i = 0; i < 6; i++) {
        const x = w * (0.2 + r() * 0.6);
        out += `<path d="M${x} 0 L${x + 50} 0 L${x + 260} ${h} L${x + 120} ${h} Z" fill="#fff6d0" opacity="0.18" filter="url(#blurM)"/>`;
      }
      // Stämme in drei Tiefen
      for (const [depth, n, col, wd] of [
        [0, 12, '#6f805a', 10],
        [1, 9, '#4a5a3c', 22],
        [2, 6, '#2b3324', 48],
      ] as const) {
        for (let i = 0; i < n; i++) {
          const x = r() * w;
          const tw = wd * (0.7 + r() * 0.6);
          out += `<rect x="${x.toFixed(1)}" y="0" width="${tw.toFixed(1)}" height="${h}" fill="${col}"/>`;
          if (depth === 2)
            out += `<rect x="${(x + tw * 0.65).toFixed(1)}" y="0" width="${(tw * 0.25).toFixed(1)}" height="${h}" fill="#4d5a3a"/>`;
        }
      }
      // Waldboden mit Farn
      out += `<path d="M0 ${h * 0.84} Q ${w * 0.5} ${h * 0.8} ${w} ${h * 0.86} L ${w} ${h} L 0 ${h} Z" fill="#3e4f2a"/>`;
      for (let i = 0; i < 120; i++)
        out += `<ellipse cx="${(r() * w).toFixed(1)}" cy="${(h * (0.84 + r() * 0.16)).toFixed(1)}" rx="${(8 + r() * 26).toFixed(1)}" ry="${(3 + r() * 6).toFixed(1)}" fill="${mix('#5f7a32', '#9bb153', r())}"/>`;
      out += `<path d="M${w * 0.45} ${h} Q ${w * 0.52} ${h * 0.9} ${w * 0.5} ${h * 0.82} L ${w * 0.53} ${h * 0.82} Q ${w * 0.6} ${h * 0.92} ${w * 0.68} ${h} Z" fill="#a08a64"/>`;
      out += hiker(w * 0.52, h * 0.85, 110, '#1d1f1a', '#c4532f');
      return out;
    },
    vignette: 0.45,
  },
  // Wasserfall in der Schlucht (hoch)
  wasserfall: {
    ...P,
    seed: 101,
    sky: [
      [0, '#d6e4e8'],
      [0.25, '#9fb8bb'],
      [1, '#2c3c3a'],
    ],
    layers: [],
    extras: ({ w, h, r }) => {
      let out = '';
      // Felswände
      const wall = (side: number) => {
        let d = side < 0 ? `M0 0 L ${w * 0.38} 0` : `M${w} 0 L ${w * 0.62} 0`;
        for (let i = 1; i <= 20; i++) {
          const y = (h * i) / 20;
          const x = side < 0 ? w * (0.3 + r() * 0.12 - i * 0.004) : w * (0.7 - r() * 0.12 + i * 0.004);
          d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
        d += side < 0 ? ` L 0 ${h} Z` : ` L ${w} ${h} Z`;
        return d;
      };
      out += `<path d="${wall(-1)}" fill="#3e4b45"/><path d="${wall(1)}" fill="#33403b"/>`;
      for (let i = 0; i < 90; i++) {
        const side = r() < 0.5;
        const x = side ? r() * w * 0.3 : w * 0.7 + r() * w * 0.3;
        out += `<ellipse cx="${x.toFixed(1)}" cy="${(r() * h * 0.85).toFixed(1)}" rx="${(8 + r() * 28).toFixed(1)}" ry="${(5 + r() * 10).toFixed(1)}" fill="${mix('#3f6a3a', '#6f8f45', r())}"/>`;
      }
      // Wasser
      out += `<g filter="url(#blurS)"><path d="M${w * 0.44} ${h * 0.08} L ${w * 0.56} ${h * 0.08} L ${w * 0.6} ${h * 0.72} L ${w * 0.4} ${h * 0.72} Z" fill="#e8f1f1"/>`;
      for (let i = 0; i < 40; i++) {
        const x = w * (0.42 + r() * 0.16);
        out += `<rect x="${x.toFixed(1)}" y="${(h * (0.08 + r() * 0.3)).toFixed(1)}" width="${(2 + r() * 4).toFixed(1)}" height="${(h * (0.2 + r() * 0.3)).toFixed(1)}" fill="${r() < 0.5 ? '#bcd3d4' : '#ffffff'}"/>`;
      }
      out += `</g><ellipse cx="${w * 0.5}" cy="${h * 0.73}" rx="${w * 0.22}" ry="${h * 0.035}" fill="#f4f8f7" filter="url(#blurM)"/>`;
      out += `<path d="M0 ${h * 0.74} Q ${w * 0.5} ${h * 0.72} ${w} ${h * 0.75} L ${w} ${h} L 0 ${h} Z" fill="#2f8f88"/>`;
      for (let i = 0; i < 60; i++)
        out += `<rect x="${(r() * w).toFixed(1)}" y="${(h * (0.75 + r() * 0.25)).toFixed(1)}" width="${(10 + r() * 60).toFixed(1)}" height="1.5" fill="#5fb7ac"/>`;
      out += `<path d="M0 ${h * 0.9} Q ${w * 0.3} ${h * 0.86} ${w * 0.45} ${h * 0.93} L ${w * 0.5} ${h} L 0 ${h} Z" fill="#5d5a52"/>`;
      return out;
    },
    vignette: 0.45,
  },
  // Leuchtturm auf dem Felsen (hoch)
  leuchtturm: {
    ...P,
    seed: 113,
    sky: [
      [0, '#3c74b4'],
      [0.55, '#9cc3e3'],
      [0.62, '#d6e6ef'],
    ],
    clouds: { n: 6, y: [0.06, 0.4], color: '#ffffff', shade: '#c9d6e2', size: 0.12 },
    layers: [{ base: 0.98, amp: 0.2, rough: 0.6, top: '#857762', bottom: '#5a5040', seed: 7 }],
    water: { y: 0.63, top: '#2f7ea8', bottom: '#1d9a9e', ripples: '#78c6cc' },
    extras: ({ w, h }) =>
      `<path d="M${w * 0.25} ${h} L ${w * 0.32} ${h * 0.76} Q ${w * 0.5} ${h * 0.7} ${w * 0.7} ${h * 0.75} L ${w * 0.85} ${h} Z" fill="#7d705c"/><path d="M${w * 0.5} ${h * 0.72} Q ${w * 0.65} ${h * 0.73} ${w * 0.7} ${h * 0.75} L ${w * 0.85} ${h} L ${w * 0.62} ${h} Z" fill="#5e5444"/>` +
      lighthouse(w * 0.52, h * 0.73, h * 0.34),
    vignette: 0.3,
  },
  // Gipfelkreuz (hoch)
  gipfelkreuz: {
    ...P,
    seed: 127,
    sky: [
      [0, '#1f5ea8'],
      [0.55, '#7fb0dc'],
      [0.75, '#d5e6f0'],
    ],
    clouds: { n: 4, y: [0.55, 0.7], color: '#ffffff', shade: '#dbe5ee', size: 0.16 },
    layers: [{ base: 0.74, amp: 0.12, top: '#9fb1c6', bottom: '#c0ccd8', snow: 0.05, blur: 'S' }],
    extras: ({ w, h, r }) => {
      // Felsgipfel im Vordergrund mit Licht- und Schattenseite
      const px = w * 0.46;
      const py = h * 0.6;
      let rock = '';
      for (let i = 0; i < 40; i++) {
        const t = r();
        const x = px + (r() - 0.5) * w * (0.2 + t);
        const y = py + t * h * 0.4;
        rock += `<path d="M${x} ${y} l${10 + r() * 30} ${4 + r() * 14} l${-20 - r() * 30} ${2 + r() * 6} Z" fill="${mix('#4a4239', '#8a7d6a', r())}"/>`;
      }
      return (
        `<path d="M-10 ${h} L -10 ${h * 0.86} L ${w * 0.2} ${h * 0.74} L ${px} ${py} L ${w * 0.7} ${h * 0.7} L ${w + 10} ${h * 0.8} L ${w + 10} ${h} Z" fill="#7a6f60"/>` +
        `<path d="M${px} ${py} L ${w * 0.7} ${h * 0.7} L ${w + 10} ${h * 0.8} L ${w + 10} ${h} L ${w * 0.55} ${h} Z" fill="#5c5348"/>` +
        rock +
        summitCross(px, py + 4, h * 0.13) +
        hiker(w * 0.62, h * 0.69, h * 0.075)
      );
    },
    vignette: 0.3,
  },
  // Gasse in der Altstadt (hoch)
  gasse: {
    ...P,
    seed: 131,
    sky: [
      [0, '#4f8cc4'],
      [0.3, '#b4d0e6'],
    ],
    layers: [],
    extras: ({ w, h, r }) => {
      let out = '';
      const vx = w * 0.52;
      const vy = h * 0.52;
      out += `<path d="M0 0 L ${vx - 40} ${vy - 160} L ${vx - 40} ${vy + 90} L 0 ${h} Z" fill="#e6c9a0"/>`;
      out += `<path d="M${w} 0 L ${vx + 40} ${vy - 200} L ${vx + 40} ${vy + 90} L ${w} ${h} Z" fill="#c79a6e"/>`;
      out += `<path d="M${vx - 40} ${vy + 90} L ${vx + 40} ${vy + 90} L ${w} ${h} L 0 ${h} Z" fill="#b9ab96"/>`;
      for (let i = 0; i < 26; i++) {
        const y = vy + 90 + ((h - vy - 90) * i) / 26;
        out += `<rect x="0" y="${y.toFixed(1)}" width="${w}" height="1.5" fill="#a29580"/>`;
      }
      // Fenster mit Läden
      for (let k = 0; k < 7; k++) {
        const t = k / 7;
        const xl = t * (vx - 60);
        const scale = 1 - t * 0.85;
        for (let j = 0; j < 3; j++) {
          const y = h * 0.12 + j * h * 0.18 * scale + t * (vy - 200 - h * 0.12) * 0.9;
          out += `<rect x="${(xl + 20 * scale).toFixed(1)}" y="${y.toFixed(1)}" width="${(60 * scale).toFixed(1)}" height="${(110 * scale).toFixed(1)}" fill="${r() < 0.5 ? '#3f7a62' : '#2f5d74'}"/>`;
          const xr = w - xl - 80 * scale;
          out += `<rect x="${xr.toFixed(1)}" y="${y.toFixed(1)}" width="${(60 * scale).toFixed(1)}" height="${(110 * scale).toFixed(1)}" fill="${r() < 0.5 ? '#7a3f2f' : '#3f5a7a'}"/>`;
        }
      }
      // Wäscheleine
      out += `<path d="M${w * 0.18} ${h * 0.3} Q ${w * 0.5} ${h * 0.36} ${w * 0.82} ${h * 0.28}" fill="none" stroke="#3a3530" stroke-width="2"/>`;
      for (let i = 0; i < 6; i++) {
        const x = w * (0.25 + i * 0.1);
        out += `<rect x="${x}" y="${h * 0.325 + Math.sin(i) * 4}" width="${30 + r() * 20}" height="${40 + r() * 30}" fill="${['#e0502b', '#f4f1ea', '#2f6f86', '#e6b422', '#f4f1ea', '#8a5fb0'][i]}"/>`;
      }
      // Pflanzen
      for (let i = 0; i < 30; i++)
        out += `<circle cx="${(r() * 120).toFixed(1)}" cy="${(h * (0.72 + r() * 0.2)).toFixed(1)}" r="${(8 + r() * 18).toFixed(1)}" fill="${mix('#4f7a32', '#8fb04a', r())}"/>`;
      out += `<rect x="20" y="${h * 0.86}" width="90" height="70" fill="#b5532f"/>`;
      return out;
    },
    vignette: 0.4,
  },
};

/** Bilder, die zusätzlich mit eingerechneter Abdunklung unten gebraucht werden. */
const DARK_BOTTOM = ['meer-sonnenuntergang', 'bergsee-abend'];

async function grainAndEncode(svg: string, w: number, h: number, seed: number) {
  const base = await sharp(Buffer.from(svg)).resize(w, h).blur(0.6).removeAlpha().toBuffer();
  const noise = Buffer.alloc(w * h * 3);
  const r = rng(seed);
  for (let i = 0; i < w * h; i++) {
    const v = 128 + Math.round((r() + r() + r() - 1.5) * 26);
    noise[i * 3] = v;
    noise[i * 3 + 1] = v;
    noise[i * 3 + 2] = v;
  }
  const grain = await sharp(noise, { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toBuffer();
  return sharp(base)
    .composite([{ input: grain, blend: 'soft-light' }])
    .modulate({ saturation: 1.04 })
    .removeAlpha();
}

async function darkBottom(src: Sharp, w: number, h: number) {
  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="d" x1="0" y1="0" x2="0" y2="1"><stop offset="0.45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.62"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#d)"/></svg>`;
  return sharp(await src.toBuffer())
    .composite([{ input: Buffer.from(overlay) }])
    .removeAlpha();
}

function avatar(seed: number, bg: string, skin: string, hair: string, shirt: string, cap?: string): string {
  const r = rng(seed);
  const s = 600;
  const hairShape = cap
    ? `<path d="M195 245 Q300 120 405 245 L420 255 Q300 225 180 255 Z" fill="${cap}"/><rect x="170" y="245" width="170" height="22" rx="11" fill="${cap}"/>`
    : `<path d="M190 300 Q185 150 300 145 Q420 150 410 300 Q400 240 300 225 Q215 235 190 300 Z" fill="${hair}"/><path d="M190 290 Q170 420 215 470 L235 330 Z" fill="${hair}"/><path d="M410 290 Q430 420 385 470 L365 330 Z" fill="${hair}"/>`;
  let dots = '';
  for (let i = 0; i < 40; i++)
    dots += `<circle cx="${(r() * s).toFixed(0)}" cy="${(r() * s * 0.6).toFixed(0)}" r="${(2 + r() * 5).toFixed(1)}" fill="${mix(bg, '#ffffff', 0.25)}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><rect width="${s}" height="${s}" fill="${bg}"/>${dots}
  <path d="M90 600 Q100 440 300 420 Q500 440 510 600 Z" fill="${shirt}"/>
  <rect x="265" y="360" width="70" height="80" fill="${mix(skin, '#000000', 0.12)}"/>
  <ellipse cx="300" cy="300" rx="108" ry="125" fill="${skin}"/>
  ${hairShape}
  <circle cx="262" cy="305" r="9" fill="#2a2420"/><circle cx="338" cy="305" r="9" fill="#2a2420"/>
  <path d="M265 355 Q300 382 335 355" fill="none" stroke="#9a4a3a" stroke-width="8" stroke-linecap="round"/>
  <path d="M250 455 Q300 500 350 455" fill="none" stroke="${mix(shirt, '#000000', 0.25)}" stroke-width="10"/>
</svg>`;
}

async function main() {
  const out = `${mockupsDir}/assets/img`;
  await mkdir(out, { recursive: true });
  let i = 0;
  for (const [name, scene] of Object.entries(SCENES)) {
    i++;
    const img = await grainAndEncode(renderScene(scene), scene.w, scene.h, 1000 + i);
    await img.clone().jpeg({ quality: 80, mozjpeg: true }).toFile(`${out}/${name}.jpg`);
    if (DARK_BOTTOM.includes(name)) {
      const dark = await darkBottom(img.clone(), scene.w, scene.h);
      await dark.jpeg({ quality: 80, mozjpeg: true }).toFile(`${out}/${name}-dunkel.jpg`);
    }
    console.log(`${name} (${scene.w}×${scene.h})`);
  }
  const avatars = {
    'avatar-mara': avatar(1, '#e69a5a', '#e9c2a0', '#5a3a26', '#2f6f86'),
    'avatar-jonas': avatar(2, '#6f9fb4', '#d7a983', '#2c2520', '#e0502b', '#2f4a3a'),
  };
  for (const [name, svg] of Object.entries(avatars)) {
    await sharp(Buffer.from(svg)).removeAlpha().jpeg({ quality: 82 }).toFile(`${out}/${name}.jpg`);
    console.log(name);
  }
  await writeMapAssets(`${mockupsDir}/assets`);
  await writeFile(`${out}/.synthetisch`, 'Alle Bilder hier sind prozedural erzeugt (tools/assets.ts).\n');
}

await main();
