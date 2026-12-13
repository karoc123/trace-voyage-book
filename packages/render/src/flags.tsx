// Vereinfachte Landesflaggen als Inline-SVG (keine Emoji, keine Abhängigkeit). Wappen sind auf
// wenige Formen reduziert; bei der Druckgröße (3–5 mm) ist das kaum zu unterscheiden. Unbekannte
// Länder bekommen ein neutrales Feld mit ISO-Kürzel. Alle Farben deckend.

import { createContext, useContext, type ReactNode } from 'react';
import { findCountry } from '@tvb/core';

/**
 * Liefert die URL einer deckenden Flagge (flag-icons über `GET /api/flags/:iso`, 4 : 3). Ohne
 * Anbieter (Mockups, Tests) zeichnet `Flag` die vereinfachten Flaggen unten.
 */
export const FlagUrlContext = createContext<((iso: string) => string) | undefined>(undefined);

const W = 30;
const H = 20;

function h(...colors: string[]): ReactNode {
  const s = H / colors.length;
  return colors.map((c, i) => <rect key={i} y={i * s} width={W} height={s + 0.01} fill={c} />);
}
function v(...colors: string[]): ReactNode {
  const s = W / colors.length;
  return colors.map((c, i) => <rect key={i} x={i * s} width={s + 0.01} height={H} fill={c} />);
}
function nordic(bg: string, cross: string, inner?: string): ReactNode {
  return (
    <>
      <rect width={W} height={H} fill={bg} />
      <rect x={8} width={inner ? 5 : 4} height={H} fill={cross} />
      <rect y={inner ? 7.5 : 8} width={W} height={inner ? 5 : 4} fill={cross} />
      {inner && <rect x={9.25} width={2.5} height={H} fill={inner} />}
      {inner && <rect y={8.75} width={W} height={2.5} fill={inner} />}
    </>
  );
}

/** Schachbrett im kroatischen Wappen: 5 × 5 Felder, rote Felder bei gerader Summe. */
const CHECKER = Array.from({ length: 25 }, (_, i) => [i % 5, Math.floor(i / 5)] as const).filter(
  ([c, r]) => (c + r) % 2 === 0,
);

const FLAGS: Record<string, () => ReactNode> = {
  AT: () => h('#c8102e', '#ffffff', '#c8102e'),
  DE: () => h('#000000', '#dd0000', '#ffce00'),
  HR: () => (
    <>
      {h('#ff0000', '#ffffff', '#171796')}
      <path d="M12 5 H18 V11 Q18 14.4 15 15.4 Q12 14.4 12 11 Z" fill="#ffffff" stroke="#ff0000" strokeWidth={0.35} />
      {CHECKER.map(([c, r], i) => (
        <rect key={i} x={12 + c * 1.2} y={5 + r * 1.2} width={1.2} height={1.2} fill="#ff0000" />
      ))}
      <path d="M12.2 4.9 L12.6 3.6 L13.8 3.9 L15 3.3 L16.2 3.9 L17.4 3.6 L17.8 4.9 Z" fill="#0093dd" />
    </>
  ),
  SI: () => (
    <>
      {h('#ffffff', '#0057b8', '#ed1c24')}
      <path
        d="M6.2 3.6 H11.8 V9.4 Q11.8 12.4 9 13.6 Q6.2 12.4 6.2 9.4 Z"
        fill="#0057b8"
        stroke="#ed1c24"
        strokeWidth={0.5}
      />
      <path d="M6.7 10.2 L8 8.4 L9 9.6 L10 8.4 L11.3 10.2 Q10.4 12.2 9 12.9 Q7.6 12.2 6.7 10.2 Z" fill="#ffffff" />
      <circle cx={7.9} cy={5.4} r={0.45} fill="#ffce00" />
      <circle cx={9} cy={4.8} r={0.45} fill="#ffce00" />
      <circle cx={10.1} cy={5.4} r={0.45} fill="#ffce00" />
    </>
  ),
  IT: () => v('#009246', '#ffffff', '#ce2b37'),
  FR: () => v('#0055a4', '#ffffff', '#ef4135'),
  BE: () => v('#000000', '#fdda24', '#ef3340'),
  IE: () => v('#169b62', '#ffffff', '#ff883e'),
  RO: () => v('#002b7f', '#fcd116', '#ce1126'),
  NL: () => h('#ae1c28', '#ffffff', '#21468b'),
  LU: () => h('#ed2939', '#ffffff', '#00a1de'),
  HU: () => h('#cd2a3e', '#ffffff', '#436f4d'),
  BG: () => h('#ffffff', '#00966e', '#d62612'),
  EE: () => h('#0072ce', '#000000', '#ffffff'),
  LT: () => h('#fdb913', '#006a44', '#c1272d'),
  LV: () => (
    <>
      <rect width={W} height={H} fill="#9e3039" />
      <rect y={8} width={W} height={4} fill="#ffffff" />
    </>
  ),
  PL: () => h('#ffffff', '#dc143c'),
  RS: () => h('#c6363c', '#0c4076', '#ffffff'),
  SK: () => (
    <>
      {h('#ffffff', '#0b4ea2', '#ee1c25')}
      <path d="M7 4 H14 V11 Q14 15 10.5 16.5 Q7 15 7 11 Z" fill="#ee1c25" stroke="#ffffff" strokeWidth={0.5} />
      <path
        d="M10 6 H11 V8 H12.6 V9 H11 V10.4 H13 V11.4 H11 V14 H10 V11.4 H8 V10.4 H10 V9 H8.4 V8 H10 Z"
        fill="#ffffff"
      />
    </>
  ),
  CZ: () => (
    <>
      {h('#ffffff', '#d7141a')}
      <path d="M0 0 L15 10 L0 20 Z" fill="#11457e" />
    </>
  ),
  ES: () => (
    <>
      <rect width={W} height={H} fill="#aa151b" />
      <rect y={5} width={W} height={10} fill="#f1bf00" />
    </>
  ),
  PT: () => (
    <>
      <rect width={W} height={H} fill="#ff0000" />
      <rect width={12} height={H} fill="#006600" />
      <circle cx={12} cy={10} r={3.6} fill="#ffcc00" />
    </>
  ),
  GR: () => (
    <>
      {h('#0d5eaf', '#ffffff', '#0d5eaf', '#ffffff', '#0d5eaf', '#ffffff', '#0d5eaf', '#ffffff', '#0d5eaf')}
      <rect width={11.1} height={11.1} fill="#0d5eaf" />
      <rect x={4.44} width={2.22} height={11.1} fill="#ffffff" />
      <rect y={4.44} width={11.1} height={2.22} fill="#ffffff" />
    </>
  ),
  CH: () => (
    <>
      <rect width={W} height={H} fill="#da291c" />
      <rect x={13} y={4} width={4} height={12} fill="#ffffff" />
      <rect x={9} y={8} width={12} height={4} fill="#ffffff" />
    </>
  ),
  DK: () => nordic('#c8102e', '#ffffff'),
  SE: () => nordic('#006aa7', '#fecc00'),
  FI: () => nordic('#ffffff', '#002f6c'),
  NO: () => nordic('#ba0c2f', '#ffffff', '#00205b'),
  IS: () => nordic('#02529c', '#ffffff', '#dc1e35'),
  GB: () => (
    <>
      <rect width={W} height={H} fill="#012169" />
      <path d="M0 0 L30 20 M30 0 L0 20" stroke="#ffffff" strokeWidth={4} />
      <path d="M0 0 L30 20 M30 0 L0 20" stroke="#c8102e" strokeWidth={1.4} />
      <rect x={12} width={6} height={H} fill="#ffffff" />
      <rect y={7} width={W} height={6} fill="#ffffff" />
      <rect x={13.2} width={3.6} height={H} fill="#c8102e" />
      <rect y={8.2} width={W} height={3.6} fill="#c8102e" />
    </>
  ),
  AL: () => (
    <>
      <rect width={W} height={H} fill="#e41e20" />
      <path d="M15 5 L19 9 L17 10 L19 13 L15 15 L11 13 L13 10 L11 9 Z" fill="#000000" />
    </>
  ),
  ME: () => (
    <>
      <rect width={W} height={H} fill="#d3ae3b" />
      <rect x={1.2} y={1.2} width={W - 2.4} height={H - 2.4} fill="#c40308" />
      <path d="M11.5 6 L15 8 L18.5 6 L18 12 L15 14 L12 12 Z" fill="#d3ae3b" />
    </>
  ),
  BA: () => (
    <>
      <rect width={W} height={H} fill="#002395" />
      <path d="M9 0 H22 V13 Z" fill="#fecb00" />
    </>
  ),
  MK: () => (
    <>
      <rect width={W} height={H} fill="#d20000" />
      <path d="M0 0 L30 20 M30 0 L0 20 M15 0 V20 M0 10 H30" stroke="#ffe600" strokeWidth={2.2} />
      <circle cx={15} cy={10} r={3.4} fill="#ffe600" stroke="#d20000" strokeWidth={0.8} />
    </>
  ),
  LI: () => (
    <>
      {h('#002b7f', '#ce1126')}
      <circle cx={7} cy={5} r={1.8} fill="#ffd83d" />
    </>
  ),
  AD: () => v('#10069f', '#fedd00', '#d50032'),
};

export type FlagProps = { country: string; heightMm: number };

/** Flagge zu Ländername (Data-Repo) oder ISO-Code. */
export function Flag({ country, heightMm }: FlagProps) {
  const c = findCountry(country);
  const flagUrl = useContext(FlagUrlContext);
  if (c && flagUrl) {
    return (
      <img
        className="tvb-flag"
        src={flagUrl(c.iso.toLowerCase())}
        alt={c.de}
        style={{ height: `${heightMm}mm`, width: `${(heightMm * 4) / 3}mm`, outline: '0.1mm solid #bdb5aa' }}
      />
    );
  }
  const draw = c ? FLAGS[c.iso] : undefined;
  const label = c?.iso ?? country.slice(0, 2).toUpperCase();
  return (
    <svg
      className="tvb-flag"
      viewBox={`0 0 ${W} ${H}`}
      style={{ height: `${heightMm}mm`, width: `${(heightMm * W) / H}mm` }}
      role="img"
      aria-label={c?.de ?? country}
    >
      {draw ? (
        draw()
      ) : (
        <>
          <rect width={W} height={H} fill="#dcd6cd" />
          <text x={15} y={13.5} textAnchor="middle" fontSize={9} fontWeight={700} fill="#76706a">
            {label}
          </text>
        </>
      )}
      <rect x={0.15} y={0.15} width={W - 0.3} height={H - 0.3} fill="none" stroke="#bdb5aa" strokeWidth={0.3} />
    </svg>
  );
}
