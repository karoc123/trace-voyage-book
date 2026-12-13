// Verzeichnis aller Mockups – gemeinsam genutzt von render.ts und den Tests.

export type Mockup = { id: string; file: string; kind: 'page' | 'spread' | 'cover' | 'editor'; title: string };

export const MOCKUPS: Mockup[] = [
  { id: '01-cover', file: 'pages/01-cover.html', kind: 'cover', title: 'Cover-Bogen' },
  { id: '02-titel', file: 'pages/02-titel.html', kind: 'page', title: 'Titelseite' },
  { id: '03-reisende', file: 'pages/03-reisende.html', kind: 'page', title: 'Reisende' },
  { id: '04-karte', file: 'pages/04-karte.html', kind: 'spread', title: 'Übersichtskarte' },
  { id: '05-statistik', file: 'pages/05-statistik.html', kind: 'spread', title: 'Die Reise in Zahlen' },
  { id: '06-kapitel', file: 'pages/06-kapitel.html', kind: 'spread', title: 'Kapitelseite' },
  { id: '07-eintrag', file: 'pages/07-eintrag.html', kind: 'spread', title: 'Eintrag mit Tageskopf' },
  { id: '08-bildseiten', file: 'pages/08-bildseiten.html', kind: 'spread', title: 'Bildseiten' },
  { id: '09-panorama', file: 'pages/09-panorama.html', kind: 'spread', title: 'Panorama' },
  { id: '10-text', file: 'pages/10-text.html', kind: 'spread', title: 'Ruhige Textseite' },
  { id: '11-schluss', file: 'pages/11-schluss.html', kind: 'page', title: 'Schlussseite' },
  { id: 'e1-uebersicht', file: 'editor/e1-uebersicht.html', kind: 'editor', title: 'Editor: Buchübersicht' },
  { id: 'e2-seite-layout', file: 'editor/e2-seite-layout.html', kind: 'editor', title: 'Editor: Seite · Layout' },
  { id: 'e3-seite-bilder', file: 'editor/e3-seite-bilder.html', kind: 'editor', title: 'Editor: Seite · Bilder' },
];
