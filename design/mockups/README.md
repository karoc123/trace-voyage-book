# Design-Mockups (Phase 2b)

Statische HTML-Seiten als Design-Referenz für Phase 3 (Auto-Layout), 5 (Karten, Statistik, Kapitel)
und 6 (Cover). Sie gelten erst nach Abnahme durch den Nutzer als verbindlich (PLAN.md §10).

Alle Inhalte sind synthetisch: Die Reise „Alpen-Adria-Runde“ (2.–16. Juni 2025, 1.873 km, Mara
Beispiel und Jonas Testmann) ist erfunden. Die Bilder werden prozedural erzeugt (`tools/scenes.ts`),
die Karte ist eine erfundene Küste als statisches SVG (`tools/map.ts`). Es gibt keine echten Fotos,
keine Kacheln und keine Netzwerkzugriffe.

## Überarbeitung: dichtes Auto-Layout

Die erste Fassung war nicht abgenommen: zu wenige Bilder je Seite, überwiegend Querformat-Layouts,
obwohl Handyfotos meist Hochformat sind. Der Abschnitt **Auto-Layout (dicht)** oben in `index.html`
zeigt deshalb ein ganzes Buch, das die Regel-Engine `buildAutoBook` (`packages/core/src/autoBook.ts`)
aus einer synthetischen Reise erzeugt und `BookPage` aus `packages/render` rendert – also genau der
Druckpfad, nicht handgesetztes HTML. Die Seiten 01–11 bleiben als Gestaltungsreferenz für Typografie,
Farben, Kapitel, Statistik und Cover.

Begründung der Änderungen:

- **Bilddichte.** Alle Bilder eines Eintrags kommen ins Buch; Mosaike aus 2–6 Bildern füllen die
  Seite randabfallend mit 2 mm Fuge. Keine einzelnen Bilder auf viel Weiß: Die Seiten bis zur
  Mindestseitenzahl (Vielfaches von 4) werden auf die bildreichsten Tage verteilt, statt Leerseiten
  anzuhängen.
- **Hochformate.** Die Mosaik-Engine (`packages/core/src/mosaic.ts`) zählt Guillotine-Aufteilungen
  auf und wählt die mit dem geringsten Beschnitt für die echten Seitenverhältnisse: Hochformate
  bekommen schmale, hohe Rahmen statt quer beschnitten zu werden. Rahmen unter `dpiBad` sind
  ausgeschlossen, unter `dpiWarn` bestraft.
- **Kompakter Tageskopf.** Tagesnummer, Datum, Ort, Wetter und Kennzahlen in einem Band; der Text
  läuft in Spalten daneben bzw. darunter, Bilder schließen auf derselben Seite an.
- **Karte als Doppelseite.** Aus Natural Earth (gemeinfrei) gezeichnet, Legende mit Etappen links,
  Route rechts. Satellitenbilder bewusst nicht: Die Lizenzen gängiger Kacheldienste erlauben den Druck
  nicht eindeutig (PLAN.md §11). Die Karte entsteht im Server (`apps/server/src/maps`) und ist nicht
  Teil der Auto-Mockups.
- Die Akzent-Umschaltung (`?accent=`) wirkt nur auf die Seiten 01–11; die Auto-Seiten nutzen das
  Standard-Theme.

## Ansehen

`index.html` im Browser öffnen (auch per `file://`). Sie zeigt alle Seiten als Miniaturen.

- `?accent=petrol` (oder `safran`, `tanne`, `beere`, Hex ohne `#`) wechselt die Akzentfarbe.
- `?guides=1` blendet Beschnitt (3 mm), Sicherheitszone, Bund, dpi-Plaketten und die Barcode-Sperrzone
  ein.

Beide Parameter funktionieren auch auf jeder Einzelseite.

| Nr. | Seite                  | Idee                                                                   |
| --- | ---------------------- | ---------------------------------------------------------------------- |
| 01  | Cover-Bogen            | Rückseite mit Karte, Rücken, Vorderseite mit Bild und tiefem Titelband |
| 02  | Titelseite             | Großer Titel, die Route als Signatur, Länder und Eckdaten              |
| 03  | Reisende               | Avatare im Akzentring, Rollen und kleine Fakten je Person              |
| 04  | Übersichtskarte        | Randabfallende Karte mit Route nach Verkehrsmittel und Foto-Pins       |
| 05  | Die Reise in Zahlen    | Eine Heldenzahl, Kennzahlen und drei ruhige Diagramme                  |
| 06  | Kapitelseite           | Tiefe Fläche mit Kapitelnummer und Länderform, rechts Inhalt und Karte |
| 07  | Eintrag mit Tageskopf  | Fortschrittslinie, Tagesmarke, Wetter und Text mit Initiale            |
| 08  | Bildseiten             | Diptychon aus Hochformaten und ein Raster mit Bildunterschriften       |
| 09  | Panorama               | Ein Bild über den Bund, Text auf eingerechneter Abdunklung             |
| 10  | Ruhige Textseite       | Zwei Spalten, Zitat und eine Notiz-Spalte neben einem Hochformat       |
| 11  | Schlussseite           | Die Route als Schlusszeichen, ein Satz und das Impressum               |
| E1  | Editor: Buchübersicht  | Doppelseiten je Eintrag, Prüf-Haken, Warnungen, Export                 |
| E2  | Editor: Seite · Layout | Seite in voller Breite, Bottom Sheet mit Layout-Alternativen           |
| E3  | Editor: Seite · Bilder | Bildleiste mit Status, Tausch per Tipp auf Bild und Slot               |

## Befehle

```sh
pnpm mockups:assets                     # Bilder, Avatare, Karten-SVG neu erzeugen (deterministisch)
pnpm mockups:tokens                     # tokens.css aus packages/render/src/tokens.ts schreiben
pnpm mockups:render                     # PNGs nach design/mockups/out/ (gitignored)
pnpm mockups:render -- --out /pfad      # anderer Zielordner
pnpm mockups:render -- --guides         # mit Hilfslinien
pnpm mockups:render -- --accent petrol  # andere Akzentfarbe
pnpm mockups:render -- --pdf            # zusätzlich mockups.pdf
pnpm mockups:render -- --only 07        # nur Mockups, deren ID den Text enthält
pnpm mockups:auto                       # Auto-Layout-Seiten pages/aNN.html neu erzeugen
```

`pnpm mockups:auto` schneidet aus den synthetischen Szenen Hoch- und Querformate in Handy-Auflösung
(`assets/img/auto/`), baut daraus die Reise, ruft `buildAutoBook` auf und schreibt je Doppelseite
`pages/aNN.html` sowie `auto.json` (Bericht) und `auto.js` (Liste für `index.html`).

Buchseiten werden mit ca. 1200 px Kantenlänge je Seite gerendert, der Editor mit 390 × 844 @2x,
dazu `uebersicht.png`.

## Aufbau

- `tokens.css`: erzeugt aus `packages/render/src/tokens.ts`, nicht von Hand ändern. Ein Test prüft,
  dass beide übereinstimmen.
- `book.css`: Druck-Bausteine (Bogen, Seite, Raster, Typo-Klassen, Bild-Rahmen, Tageskopf,
  Fortschrittslinie, Kennzahlen, Diagramme, Folio, Hilfslinien). Seiten setzen Elemente absolut in mm
  über `--x`, `--y`, `--w`, `--h`.
- `mockup.js`: Bildschirm-Laufzeit (Akzent, Hilfslinien, Icons, Karten, Länder-Silhouetten,
  dpi-Plaketten). Nicht Teil des Druckpfads.
- `pages/`: die elf Buchseiten und die erzeugten Auto-Doppelseiten `aNN.html`. `editor/`: drei Editor-Ansichten mit eigener `editor.css`.
- `assets/`: Figtree (OFL), erzeugte Bilder, Flaggen-SVG, `map/karten.js` (erzeugt).
- `tools/`: Generatoren (`auto.ts` für das Auto-Layout), Render-Skript und `mockups.test.ts`.

## Designentscheidungen

**Format und Raster.** Quadrat 205 × 205 mm Endformat, Bogen 211 × 211 mm mit 3 mm Beschnitt.
Sicherheitszone außen 12 mm, innen (Bund) 18 mm, oben 12 mm, unten 14 mm. Doppelseiten werden als ein
Bogen von 416 × 211 mm gedacht; Bilder über den Bund liegen auf beiden Seiten. Grundabstände kommen
aus den Tokens (`space`: Gutter 2 mm zwischen Bildern, Spaltenabstand 6 mm, Blockabstände 2/4/8/14 mm).
Das Folio (Seitenzahl) steht außen unten, 8 mm über dem Endformat, mit Kapitel- bzw. Ortsangabe.

**Typografie.** Eine Schrift, Figtree in 400/600/700/800, lokal eingebunden. Skala in pt: Display 58
(Titel, Kapitel), Display-S 40, Titel 21 (Eintragstitel, Zitat), Titel-S 15, Lead 11, Fließtext 9,5
bei 1,45 Zeilenabstand, Meta 7,5, Bildunterschrift 7, Kicker 6,8 in Versalien mit 0,16 em Sperrung.
Große Grade bekommen leicht negatives Tracking. Fließtext deutsch getrennt (`hyphens: auto`),
lange Texte zweispaltig, Initiale am Eintragsbeginn.

**Farben.** Weißes Papier, Tinte `#1d1c1a` (kein reines Schwarz), warme Tönung `#f6f1ea` für
Kennzahlen-Flächen, tiefes Petrol-Schwarz `#14262d` für Kapitel und Cover-Band. Eine Akzentfarbe
(Standard Zinnober `#e0502b`) markiert Route, Tagesmarke, Kicker und Zahlen; vier weitere Presets
(Petrol, Safran, Tanne, Beere) sind geprüft. Verkehrsmittel haben feste Farben und zusätzlich eine
Linienart, damit sie nicht nur über Farbe unterscheidbar sind. Kartenstil „Papier“: warmes Off-White,
gedecktes Blaugrau, Relief in zwei Stufen.

**Tageskopf.** Fortschrittslinie über die ganze Reise mit Akzent-Marke für den Tag, links groß die
Tagesnummer („11 / Tag von 15“), darunter als Kicker Datum, Flagge, Land und Ort, dann Titel und eine
Zeile Kennzahlen mit Strich-Icons (Wetter, Kilometer, Überfahrt, Fotos). Rechts die
Länder-Silhouette mit den Stationen und dem aktuellen Standort.

**Text auf Bildern.** Nie über eine transparente Fläche: Die Abdunklung wird in das Bild eingerechnet
(`*-dunkel.jpg`, wie `overlay=bottom-dark` aus Phase 1).

**Druckregeln (PLAN.md §3.2).** Keine Transparenz: kein `opacity`, `rgba`/`hsla`, `transparent`,
`box-shadow`, `filter`, Blend-Modi, keine SVG-Deckkraft. `mockups.test.ts` prüft `book.css`,
`tokens.css`, `mockup.js`, die Seiten, die Karte und die Flaggen mit denselben Mustern wie die
ESLint-Regel `tvb/no-print-transparency`. Die Editor-Mockups sind Bildschirm-UI und dürfen Schatten
nutzen.

**Editor (PLAN.md §6).** Mobile first auf 390 × 844, Trefferflächen mindestens 44 px. Die Übersicht
ordnet Doppelseiten nach Einträgen mit Prüf-Haken und Ein/Aus-Schalter; Warnungen (dpi, Sperrzone)
stehen als Chips oben und als Plakette an der betroffenen Doppelseite. Die Seitenansicht zeigt die
Seite in voller Breite, darunter ein Bottom Sheet mit den vier Reitern Layout, Bilder, Eintrag, Seite.
Bilder tauschen: erst Bild in der Leiste, dann Slot antippen; Bilder zeigen, ob sie hier, auf einer
anderen Seite oder entfernt sind. Jede Änderung meldet ein Toast mit „Rückgängig“.

## Erkenntnisse

- **Auflösung.** Die synthetischen Bilder haben das Format des echten Data-Repos (1440 × 810 bzw.
  810 × 1440 px). Daraus ergeben sich: Querformat randabfallend auf einer Seite ca. 170 dpi,
  quadratische Vollseite aus dem Querformat ca. 97 dpi, Panorama über die Doppelseite nur 88 dpi,
  Cover-Vorderseite ca. 146 dpi, Diptychon-Hochformate 173–200 dpi, kleinere Rasterbilder 277–575 dpi.
  Panoramen und Vollseiten brauchen also größere Originale oder müssen vom Auto-Layout gemieden
  werden (dpi-Plaketten mit `?guides=1`).
- **Bund.** Ein Bild über den Bund braucht deckenden Hintergrund ohne Saum: Beide Seitenhälften
  liegen auf einem Bogen, die linke Hälfte überlappt 0,5 mm.
- **Cover-Maße** sind geschätzt (Hardcover: Einschlag 18, Rückseite 205, Rücken 14, Vorderseite 205,
  Einschlag 18 mm, Höhe 241 mm). Die echten Werte kommen in Phase 6 aus den epubli-Angaben.
