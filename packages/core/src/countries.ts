// Länder: Zuordnung der Ländernamen aus dem Data-Repo (meist englisch, z. B. „Croatia“) zu ISO-Code
// und deutschem Namen. Die Flaggen zeichnet `packages/render` als SVG (keine Emoji, PLAN.md 7.1).

export type Country = { iso: string; de: string; names: string[] };

const LIST: Country[] = [
  { iso: 'AD', de: 'Andorra', names: ['andorra'] },
  { iso: 'AL', de: 'Albanien', names: ['albania', 'albanien'] },
  { iso: 'AT', de: 'Österreich', names: ['austria', 'österreich', 'oesterreich'] },
  { iso: 'BA', de: 'Bosnien und Herzegowina', names: ['bosnia and herzegovina', 'bosnia', 'bosnien'] },
  { iso: 'BE', de: 'Belgien', names: ['belgium', 'belgien'] },
  { iso: 'BG', de: 'Bulgarien', names: ['bulgaria', 'bulgarien'] },
  { iso: 'CH', de: 'Schweiz', names: ['switzerland', 'schweiz'] },
  { iso: 'CZ', de: 'Tschechien', names: ['czechia', 'czech republic', 'tschechien'] },
  { iso: 'DE', de: 'Deutschland', names: ['germany', 'deutschland'] },
  { iso: 'DK', de: 'Dänemark', names: ['denmark', 'dänemark'] },
  { iso: 'EE', de: 'Estland', names: ['estonia', 'estland'] },
  { iso: 'ES', de: 'Spanien', names: ['spain', 'spanien'] },
  { iso: 'FI', de: 'Finnland', names: ['finland', 'finnland'] },
  { iso: 'FR', de: 'Frankreich', names: ['france', 'frankreich'] },
  { iso: 'GB', de: 'Vereinigtes Königreich', names: ['united kingdom', 'great britain', 'uk', 'england'] },
  { iso: 'GR', de: 'Griechenland', names: ['greece', 'griechenland'] },
  { iso: 'HR', de: 'Kroatien', names: ['croatia', 'kroatien'] },
  { iso: 'HU', de: 'Ungarn', names: ['hungary', 'ungarn'] },
  { iso: 'IE', de: 'Irland', names: ['ireland', 'irland'] },
  { iso: 'IS', de: 'Island', names: ['iceland', 'island'] },
  { iso: 'IT', de: 'Italien', names: ['italy', 'italien'] },
  { iso: 'LI', de: 'Liechtenstein', names: ['liechtenstein'] },
  { iso: 'LT', de: 'Litauen', names: ['lithuania', 'litauen'] },
  { iso: 'LU', de: 'Luxemburg', names: ['luxembourg', 'luxemburg'] },
  { iso: 'LV', de: 'Lettland', names: ['latvia', 'lettland'] },
  { iso: 'ME', de: 'Montenegro', names: ['montenegro'] },
  { iso: 'MK', de: 'Nordmazedonien', names: ['north macedonia', 'macedonia', 'nordmazedonien'] },
  { iso: 'NL', de: 'Niederlande', names: ['netherlands', 'the netherlands', 'niederlande', 'holland'] },
  { iso: 'NO', de: 'Norwegen', names: ['norway', 'norwegen'] },
  { iso: 'PL', de: 'Polen', names: ['poland', 'polen'] },
  { iso: 'PT', de: 'Portugal', names: ['portugal'] },
  { iso: 'RO', de: 'Rumänien', names: ['romania', 'rumänien'] },
  { iso: 'RS', de: 'Serbien', names: ['serbia', 'serbien'] },
  { iso: 'SE', de: 'Schweden', names: ['sweden', 'schweden'] },
  { iso: 'SI', de: 'Slowenien', names: ['slovenia', 'slowenien'] },
  { iso: 'SK', de: 'Slowakei', names: ['slovakia', 'slowakei'] },
];

const BY_NAME = new Map<string, Country>();
const BY_ISO = new Map<string, Country>();
for (const c of LIST) {
  BY_ISO.set(c.iso, c);
  for (const n of c.names) BY_NAME.set(n, c);
}

/** Land zu einem Namen aus dem Data-Repo oder einem ISO-Code; `undefined`, wenn unbekannt. */
export function findCountry(nameOrIso: string | undefined): Country | undefined {
  if (!nameOrIso) return undefined;
  const key = nameOrIso.trim();
  return BY_ISO.get(key.toUpperCase()) ?? BY_NAME.get(key.toLowerCase());
}

/** Deutscher Ländername, sonst der Name aus den Daten. */
export function countryNameDe(name: string): string {
  return findCountry(name)?.de ?? name;
}

const NUMBER_WORDS = [
  'null',
  'eins',
  'zwei',
  'drei',
  'vier',
  'fünf',
  'sechs',
  'sieben',
  'acht',
  'neun',
  'zehn',
  'elf',
  'zwölf',
];

/** „fünf“ für 5; ab 13 als Ziffern. `feminine` für „eine“ statt „eins“. */
export function numberWord(n: number, feminine = false): string {
  if (n === 1) return feminine ? 'eine' : 'eins';
  return Number.isInteger(n) && n >= 0 && n < NUMBER_WORDS.length ? NUMBER_WORDS[n]! : String(n);
}
