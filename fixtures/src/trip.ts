// Synthetischer Beispiel-Trip. Alle Orte, Personen und Texte sind frei erfunden.
// Länder und Koordinaten sind real, damit Karten und Länder-Silhouetten später etwas zeigen.

/** p = 810×1440 (hoch), l = 1440×810 (quer), t = 1080×1440 (hoch, 3:4) – wie in echten Imports. */
export type Orientation = 'p' | 'l' | 't';

export const RESOLUTIONS: Record<Orientation, { width: number; height: number }> = {
  p: { width: 810, height: 1440 },
  l: { width: 1440, height: 810 },
  t: { width: 1080, height: 1440 },
};

export type FixtureEntry = {
  slug: string;
  title: string;
  date: string;
  endDate?: string;
  country: string;
  weather: string;
  temperatureC: number;
  coords?: { lat: number; lon: number };
  /** Anzahl Bilder; Ausrichtungen rotieren nach `orientationPattern`. */
  images: number;
  /** Zusätzliche Markdown-Abschnitte (Sonderfälle für den Parser). */
  extraMd?: string;
  /** Anzahl generierter Absätze Fließtext. */
  paragraphs: number;
  draft?: boolean;
  /** Ein Video wird in media.json an dieser Position eingefügt (muss vom Reader übersprungen werden). */
  videoAt?: number;
  /** Bildformate abweichend von jpg (Index → Format). */
  formats?: Record<number, 'png' | 'webp'>;
};

export const TRIP = {
  id: '2025-alpen-adria-fiktiv',
  title: 'Alpen-Adria-Runde (fiktiv)',
  odometerKm: 1873,
  travelers: ['Mara Beispiel', 'Jonas Testmann'],
  description:
    'Eine erfundene Reise für Tests: drei Wochen mit Auto, Bahn und Fähre von Bayern über ' +
    'Österreich und Slowenien bis an die kroatische Küste. Alle Orte und Erlebnisse sind ausgedacht.',
};

export const ORIENTATION_PATTERN: Orientation[] = ['l', 'p', 'l', 't', 'p', 'l', 'l', 'p'];

export const TRANSPORTS = ['car', 'car', 'train', 'car', 'bus', 'ferry', 'walking', 'car', 'ferry', 'car', 'car'];

export const ENTRIES: FixtureEntry[] = [
  {
    slug: 'aufbruch-in-lindenbach',
    title: 'Aufbruch in Lindenbach',
    date: '2025-06-02',
    country: 'Germany',
    weather: '⛅ 18 °C',
    temperatureC: 18,
    coords: { lat: 47.857, lon: 12.118 },
    images: 4,
    paragraphs: 2,
    extraMd: 'Die Route haben wir vorher auf der [Wanderkarte](https://example.org/karte) grob geplant.',
  },
  {
    slug: 'ruhetag',
    title: 'Ruhetag',
    date: '2025-06-03',
    country: 'Germany',
    weather: '🌧 12 °C',
    temperatureC: 12,
    coords: { lat: 47.861, lon: 12.125 },
    images: 0,
    paragraphs: 1,
  },
  {
    slug: 'ueber-den-felsenpass',
    title: 'Über den Felsenpass',
    date: '2025-06-04',
    country: 'Austria',
    weather: '☀️ 21 °C',
    temperatureC: 21,
    coords: { lat: 47.268, lon: 12.42 },
    images: 7,
    paragraphs: 2,
    extraMd: [
      '## Was wir eingepackt hatten',
      '',
      '- *zwei* Thermoskannen',
      '- eine **viel zu schwere** Kamera',
      '- Proviant für drei Tage',
    ].join('\n'),
  },
  {
    slug: 'am-gruensee',
    title: 'Am Grünsee',
    date: '2025-06-05',
    country: 'Austria',
    weather: '☀️ 24 °C',
    temperatureC: 24,
    coords: { lat: 46.83, lon: 12.77 },
    images: 1,
    paragraphs: 1,
    extraMd: [
      '![Bild im Text](media/gibt-es-nicht.jpg)',
      '',
      '<div class="hinweis">HTML im Markdown, das verworfen werden muss.</div>',
    ].join('\n'),
  },
  {
    slug: 'drei-tage-im-tal-der-muehlen',
    title: 'Drei Tage im Tal der Mühlen',
    date: '2025-06-06',
    endDate: '2025-06-08',
    country: 'Austria',
    weather: '⛅ 19 °C',
    temperatureC: 19,
    coords: { lat: 46.62, lon: 13.85 },
    images: 25,
    paragraphs: 3,
  },
  {
    slug: 'grenzdorf-kalnik',
    title: 'Grenzdorf Kalnik',
    date: '2025-06-09',
    country: 'Slovenia',
    weather: '🌦 16 °C',
    temperatureC: 16,
    coords: { lat: 46.37, lon: 14.11 },
    images: 3,
    paragraphs: 2,
    videoAt: 1,
  },
  {
    slug: 'ein-langer-tag-in-vrbje',
    title: 'Ein langer Tag in Vrbje',
    date: '2025-06-10',
    country: 'Slovenia',
    weather: '☀️ 27 °C',
    temperatureC: 27,
    coords: { lat: 46.05, lon: 14.5 },
    images: 12,
    paragraphs: 14,
  },
  {
    slug: 'hoehlen-von-sotor',
    title: 'Höhlen von Sotor',
    date: '2025-06-11',
    country: 'Slovenia',
    weather: '☁️ 14 °C',
    temperatureC: 14,
    coords: { lat: 45.78, lon: 14.2 },
    images: 2,
    paragraphs: 1,
  },
  {
    slug: 'warten-auf-die-faehre',
    title: 'Warten auf die Fähre',
    date: '2025-06-12',
    country: 'Croatia',
    weather: '☀️ 29 °C',
    temperatureC: 29,
    images: 0,
    paragraphs: 1,
  },
  {
    slug: 'insel-bralovac',
    title: 'Insel Bralovac',
    date: '2025-06-13',
    country: 'Croatia',
    weather: '☀️ 30 °C',
    temperatureC: 30,
    coords: { lat: 44.95, lon: 14.6 },
    images: 6,
    paragraphs: 2,
    formats: { 2: 'png', 4: 'webp' },
  },
  {
    slug: 'segeltoern-nach-pelin',
    title: 'Segeltörn nach Pelin',
    date: '2025-06-14',
    country: 'Croatia',
    weather: '🌬 26 °C',
    temperatureC: 26,
    coords: { lat: 44.6, lon: 14.9 },
    images: 15,
    paragraphs: 3,
  },
  {
    slug: 'abschied-in-stara-luka',
    title: 'Abschied in Stara Luka',
    date: '2025-06-16',
    country: 'Croatia',
    weather: '⛅ 25 °C',
    temperatureC: 25,
    coords: { lat: 44.12, lon: 15.23 },
    images: 9,
    paragraphs: 2,
  },
  {
    slug: 'notizen-entwurf',
    title: 'Notizen (Entwurf)',
    date: '2025-06-15',
    country: 'Croatia',
    weather: '☀️ 28 °C',
    temperatureC: 28,
    coords: { lat: 44.4, lon: 15.05 },
    images: 2,
    paragraphs: 1,
    draft: true,
  },
];

/** Satzbaukasten für Fließtext. Bewusst generisch und erfunden. */
export const SENTENCES = [
  'Der Morgen begann früh, und der Kaffee war stärker als nötig.',
  'Hinter jeder Kurve tauchte ein neues Tal auf, eines grüner als das andere.',
  'Am Straßenrand verkaufte jemand Kirschen aus einer Holzkiste.',
  'Wir haben uns zweimal verfahren und einmal davon war es die schönere Strecke.',
  'Gegen Mittag zogen Wolken auf, doch der Regen blieb aus.',
  'Die Pension hatte knarrende Dielen und eine Wirtin, die alles über das Wetter wusste.',
  'Abends saßen wir am Wasser und zählten die Boote im Hafen.',
  'Ein alter Mann erklärte uns mit Händen und Füßen den Weg zum Aussichtspunkt.',
  'Das Brot vom Markt war noch warm, der Käse dafür umso kräftiger.',
  'Auf dem Rückweg begegneten wir einer Herde Ziegen, die keinerlei Eile hatte.',
  'Die Luft roch nach Salz, Kiefern und ein wenig nach Diesel.',
  'Später am Abend wurde es überraschend kühl, und wir holten die Jacken heraus.',
  'Niemand von uns konnte den Namen des Gerichts aussprechen, aber alle bestellten es nach.',
  'Der Pfad war schmal, steil und am Ende jede Mühe wert.',
  'Im Ort feierte man gerade ein Fest, dessen Anlass wir nie herausgefunden haben.',
  'Wir beschlossen, morgen einfach etwas länger zu schlafen.',
];
