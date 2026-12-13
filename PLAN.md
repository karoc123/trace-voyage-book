# TraceVoyage Book – Umsetzungsplan

Ein mobiler Fotobuch-Editor, der aus einem TraceVoyage-Data-Repo automatisch einen Buchvorschlag
erzeugt, ihn am Handy anpassbar macht und druckfertige PDFs für epubli (Innenteil + Cover) liefert.

Stand: 2026-12-13. Dieser Plan ist die Arbeitsgrundlage für Agents. Jede Phase ist einzeln
umsetzbar und hat eigene Abnahmekriterien.

---

## 1. Entscheidungen (fix)

| Thema | Entscheidung |
|---|---|
| Umfang | Ein Buch = ein Trip. 150+ Seiten müssen funktionieren. |
| Vorbild | FindPenguins-Buch (Text oben, Bildmosaik darunter, Tageskopf, Karte, Statistik). Das ist das Minimum, der Editor soll mehr können. |
| Format | Standard **epubli „Quadrat“ 205×205 mm**, Hardcover. Zweites Preset **„Bildband“ 300×294 mm**. |
| Editor-Modell | Slot-Layouts aus einer Bibliothek, kein Freiform-Canvas. |
| Mobile | Konsequent mobile first. Alles bis zum PDF-Download muss am Handy gehen. Desktop ist Bonus. |
| Vorschlag | Regelbasiert, kein LLM. |
| Bilder | Standardmäßig alle Bilder eines Eintrags im Buch. Entfernen ist ein Tipp. |
| Eintrags-Fokus | Pro Eintrag wählbar: Hauptbild und Gewicht (kompakt / normal / großzügig). |
| Text | Im Editor überschreibbar (selten genutzt). Data-Repo wird nie verändert. |
| Videos | Werden ignoriert. Keine QR-Codes. |
| Persistenz | `books/<bookId>/` im Editor-Repo (als Volume). |
| Datenänderung | „Neu generieren“ verwirft alle Anpassungen. Kein Merge. |
| Nutzer | Ein Nutzer, kein Login, kein SSL, nur internes Netz. Letzter Speicherstand gewinnt. |
| Undo | Undo/Redo in der Sitzung plus Autosave. Keine benannten Versionen. |
| PDF-Weg | HTML/CSS → PDF mit Headless Chromium (Playwright). Editor und Druck nutzen dieselben Seiten-Komponenten. |
| Cover | Wird im Editor gebaut und als eigene PDF exportiert. |
| Stack | TypeScript durchgängig: React + Vite (SPA), Fastify, Playwright, sharp. |
| Kopplung | Einziger Vertrag zu TraceVoyage ist das Verzeichnisformat des Data-Repos. Kein Code-Import. |
| Betrieb | Docker Compose, Zielgerät Raspberry Pi 5 (arm64), auch x86. |
| Originalbilder | Tausch gegen hochauflösende Originale ist ein späteres, eigenes Projekt. Vorgabe dafür: Dateien im Data-Repo unter gleichem Namen ersetzen. Der Editor liest Pixelmaße bei jedem Laden neu, bestehende Bücher profitieren dann automatisch. |
| Einträge | Standard: alle Einträge des Trips im Buch. Einzelne Einträge lassen sich pro Buch ausschließen. |
| Papier | Wählbare Option je Buch (z. B. 170 g, 250 g). Beeinflusst Maximalumfang und den Hinweis zur Cover-Berechnung. |
| Sicherung | Automatische Kopie von `book.json` vor „Neu generieren“ und bei jedem Export. |
| Probedruck | Es gibt keinen Testdruck. Die dpi-Schwellen sind Annahmen und bleiben konfigurierbar. |
| Design | Schlüsselseiten werden vor dem Auto-Layout als HTML-Mockups entworfen und vom Nutzer abgenommen (Phase 2b). |
| Arbeitsweise | GitHub-Repo, Phasen als Commits direkt auf `main`, keine PRs. |

### Nicht in v1

Freiform-Layout, mehrere Themes, LLM-Funktionen, Mehrbenutzer, Offline-Betrieb, Originalbild-Abgleich,
Video-Standbilder, Merge bei Datenänderung.

---

## 2. Randbedingungen

### 2.1 epubli (recherchiert am 2026-12-13)

| Punkt | Wert | Quelle |
|---|---|---|
| Quadrat, beschnitten | 205×205 mm | epubli.com/buch/quadrat |
| Bildband, beschnitten | 300×294 mm (B×H), nur Hardcover, 250 g, 36–444 Seiten | epubli.com/buch/bildband-drucken |
| Beschnitt Innenteil | 3 mm rundum → PDF-Seite 211×211 mm bzw. 306×300 mm | epubli.com/buch/hardcover |
| Schnittmarken | keine (würden mitgedruckt) | epubli.com/buch/pdf-drucken-lassen |
| Seiten | Einzelseiten in einer PDF | Whitepaper „Buch drucken“ |
| Seitenzahl Hardcover | mindestens 36, durch 4 teilbar, sonst füllt epubli mit Leerseiten | Whitepaper „Buch gestalten“ |
| Farbe | sRGB wird akzeptiert | epubli.com/buch/farbdruck |
| Transparenz | nicht erlaubt, muss reduziert sein | Whitepaper „Buch drucken“ |
| Schriften | eingebettet | ebd. |
| Dateigröße | maximal 250 MB | epubli.com/buch/pdf-drucken-lassen |
| Barcode innen | unten rechts auf der letzten Innenseite, Fläche freihalten | Whitepaper „Buch gestalten“ |
| Barcode Cover | unten links auf der Rückseite, Fläche freihalten | ebd. |
| Cover | eigene Datei: Rückseite + Rücken + Vorderseite auf einem Bogen | Whitepaper „Buch drucken“ |
| Cover-Maße | nur über den Coverrechner auf epubli.de/preise (abhängig von Format, Papier, Seitenzahl) | epubli.de/preise |
| Papier | 80–90 g, 140–150 g, 170 g, 250 g, alle matt | epubli.com/buch/papiersorten |

**Nicht bestätigt, daher konfigurierbar und nicht hart verdrahtet:** Größe der Barcode-Zonen,
Bundsteg-Empfehlung, Einschlag und Rückenformel des Hardcover-Covers, maximale Seitenzahl je Papier
fürs Quadrat, ob 250 g fürs Quadrat angeboten wird. Das epubli-Hilfecenter (epubli.zendesk.com) war
bei der Recherche nicht abrufbar. Vor dem ersten echten Druckauftrag manuell prüfen.

Alle Werte liegen in `packages/core/src/formats.ts` als `FormatPreset`:

```ts
type FormatPreset = {
  id: 'epubli-quadrat-205' | 'epubli-bildband-300x294';
  trimMm: { w: number; h: number };
  bleedMm: number;                       // 3
  safeMm: { outer: number; inner: number; top: number; bottom: number }; // Start: 12 / 18 / 12 / 14
  minPages: number;                      // 36
  pageMultiple: number;                  // 4
  maxPages: number;
  barcodeZoneInteriorMm: { w: number; h: number }; // Startwert 40×25, zu prüfen
  barcodeZoneCoverMm: { w: number; h: number };    // Startwert 50×35, zu prüfen
  dpiWarn: number;                       // 150
  dpiBad: number;                        // 100
  papers: { id: string; label: string; maxPages: number }[];  // Werte aus dem epubli-Rechner übernehmen
};
```

### 2.2 Bilddaten

Die importierten Bilder sind überwiegend 810×1440 px (hoch) und 1440×810 px (quer), dazu einige
1080×1440. Das begrenzt die Bildgröße:

| Einsatz | Quadrat 205 | Bildband 300×294 |
|---|---|---|
| Querformat randabfallend (volle Breite) | ca. 173 dpi | ca. 120 dpi |
| Hochformat randabfallend (volle Breite) | ca. 97 dpi | ca. 67 dpi |
| Hochformat auf halber Seitenbreite | ca. 195 dpi | ca. 134 dpi |

Folgen: Die Layout-Auswahl rechnet mit effektiven dpi und meidet Slots unter `dpiWarn`. Der Editor
zeigt pro Bildrahmen ein dpi-Signal (ok / gelb / rot). Hochformate bekommen im Normalfall höchstens
die halbe Seitenbreite.

### 2.3 Betrieb ohne HTTPS

Die App läuft über `http://<host>:<port>` im LAN, also in keinem „secure context“. Deshalb:

- Kein Service Worker, kein Offline-Modus. Ein Web-App-Manifest für „Zum Startbildschirm“ genügt.
- `crypto.randomUUID()` und die Clipboard-API sind nicht verfügbar. IDs kommen von `nanoid`.

### 2.4 Leitplanken für Agents

- Keine Secrets in Code, Commits oder Logs.
- Tests und Fixtures nur mit synthetischen Daten: erfundene Reise, mit `sharp` erzeugte Testbilder
  (Farbflächen mit Nummer) in den realen Auflösungen. Keine echten Reisefotos oder -texte im Repo.
- Bei jeder neuen Abhängigkeit Lizenz und Herkunft in der Commit-Nachricht nennen und die Tabelle in
  Abschnitt 9 ergänzen.
- Commits direkt auf `main`, mindestens ein Commit je Phase, nur mit grünem Lint, Typcheck und Tests.
  Kein Force-Push.

---

## 3. Architektur

```
trace-voyage-book/
  packages/
    core/        Typen (zod), Format-Presets, Layout-Bibliothek, Auto-Layout, dpi-Rechnung. Reines TS, kein DOM.
    render/      React-Komponenten, die eine Seite in echten Millimetern zeichnen. Theme-Tokens, Schriften.
  apps/
    web/         Editor-SPA (React, Vite). Enthält auch die Druck-Route /print/...
    server/      Fastify: Data-Repo lesen, Bildderivate, Buch-Persistenz, Karten rendern, PDF-Export.
  fixtures/      Synthetischer Beispiel-Trip + Generator-Skript.
  books/         Buchprojekte (Volume).
  compose.yaml
  Dockerfile
```

pnpm-Workspace. Ein Container enthält Server, gebaute SPA und Chromium.

### 3.1 Der zentrale Kniff: eine Render-Komponente

`<BookPage page book format mode />` aus `packages/render` zeichnet eine Seite als DOM mit
CSS-Maßen in `mm`, inklusive Beschnitt.

- Im Editor wird sie per `transform: scale()` auf die Bildschirmbreite gebracht (`mode="screen"`,
  Beschnitt abgedunkelt, Sicherheitsränder und Sperrzonen einblendbar).
- Für den Druck lädt Playwright `/print/<bookId>?from=&to=`, das alle Seiten untereinander mit
  `@page { size: 211mm 211mm; margin: 0 }` rendert (`mode="print"`, Originalbilder), und ruft
  `page.pdf({ preferCSSPageSize: true, printBackground: true })` auf.

So sind Vorschau und Druck garantiert identisch.

### 3.2 Regeln für Druck-CSS (keine Transparenz)

In `packages/render` verboten: `opacity`, `rgba()`/Alpha-Farben, `box-shadow`, `filter`,
`mix-blend-mode`, Verläufe mit Alpha, PNG mit Alphakanal. Text auf Bildern bekommt keinen
halbtransparenten Schleier. Stattdessen rechnet der Server die Abdunklung mit `sharp` ins Bild ein
(`/api/media/...?overlay=bottom-dark`). Ein ESLint/Stylelint-Check und ein PDF-Test (Abschnitt 8)
sichern das ab.

### 3.3 Server

| Bereich | Endpunkte |
|---|---|
| Trips | `GET /api/trips`, `GET /api/trips/:tripId` (geparst: Metadaten, Einträge, Medien mit Pixelmaßen, Route) |
| Medien | `GET /api/media/:tripId/:entryId/:name?w=<px>&overlay=` – Derivate per `sharp`, Platten-Cache. Ohne `w`: Original. |
| Bücher | `GET/POST /api/books`, `GET/PUT/DELETE /api/books/:id` (ganzes `book.json`), `POST /api/books/:id/assets` (Upload, z. B. Profilbild) |
| Karten | `POST /api/books/:id/maps` – rendert eine Karte als PNG in `books/<id>/assets/` |
| Export | `POST /api/books/:id/export` → Job, `GET /api/jobs/:id` (Fortschritt), `GET /api/books/:id/exports/:file` |

Umgebungsvariablen: `DATA_DIR` (read-only gemountet), `BOOKS_DIR`, `CACHE_DIR`, `PORT`.

Data-Repo-Vertrag (wird in TS neu gelesen, `smol-toml` für das `+++`-Frontmatter):

```
trips/<tripId>/description.md      Frontmatter: title, odometer_km, travelers, …
trips/<tripId>/route.geojson       optional
trips/<tripId>/cover.jpg           optional
trips/<tripId>/entries/<entryId>/text.md      Frontmatter: date, end_date, country, weather, temperature_c, lat, lon, title, draft
trips/<tripId>/entries/<entryId>/media.json   { media: [{ name, description }] } – legt die Reihenfolge fest
trips/<tripId>/entries/<entryId>/media/*      Bilder (jpg, png, webp); Videos werden übersprungen
```

Textaufbereitung beim Lesen:

- Eine führende `#`-Überschrift, die den Titel wiederholt, wird entfernt.
- Links werden als reiner Text gesetzt (Linktext ohne URL).
- Unterstützt werden Absätze, Hervorhebungen, Listen und Zwischenüberschriften. Bilder und HTML im
  Markdown werden verworfen.

Einträge mit `draft = true` werden übersprungen. Der Server ermittelt Pixelmaße je Bild und einen
automatischen Fokuspunkt (`sharp`-Attention-Strategie) und cacht beides.

### 3.4 Export

1. Preflight (Abschnitt 6.6).
2. Playwright rendert den Innenteil in Blöcken von ca. 20 Seiten, damit der Pi 5 nicht am RAM scheitert.
3. `pdf-lib` fügt die Blöcke zu `innenteil.pdf` zusammen und setzt Titel/Autor.
4. Cover wird als eigene Seite gerendert → `cover.pdf`.
5. Automatische Prüfung der Ergebnisse (Seitenmaß, Seitenzahl, Schriften eingebettet, Dateigröße).

Der Export läuft als Hintergrundjob mit Fortschritt (Seite x von y). Immer nur ein Job gleichzeitig.

### 3.5 Compose

```yaml
services:
  book:
    build: .
    ports: ["8080:8080"]
    environment:
      DATA_DIR: /data
      BOOKS_DIR: /books
      CACHE_DIR: /cache
    volumes:
      - ${TRACEVOYAGE_DATA:?Pfad zum Data-Repo}:/data:ro
      - ./books:/books
      - cache:/cache
    restart: unless-stopped
volumes:
  cache:
```

Basis-Image: offizielles Playwright-Image (arm64 und amd64). Internet braucht der Container nur
beim Karten-Rendern.

---

## 4. Datenmodell (`books/<bookId>/book.json`)

```ts
type Book = {
  schemaVersion: 1;
  id: string;
  tripId: string;
  formatId: FormatPreset['id'];
  paper: string;                                // z. B. '170g' | '250g', Auswahl je Format-Preset
  title: string; subtitle: string;
  theme: { accent: string };                    // Hex, deckend
  options: {
    overviewMap: boolean; entryLocator: boolean; statsPage: boolean;
    chapters: 'none' | 'country' | 'week';
    entryHeader: { date: boolean; place: boolean; weather: boolean };
    travelersPage: boolean; pageNumbers: boolean;
  };
  travelers: { name: string; avatarAsset?: string }[];
  entries: Record<string, EntryState>;          // je entryId
  media: Record<string, MediaState>;            // Schlüssel "<entryId>/<name>"
  pages: Page[];                                // Reihenfolge = Buchreihenfolge, Index 0 = Seite 1 (rechts)
  cover: Cover;
  generated: { at: string; dataHash: string };  // zum Erkennen geänderter Quelldaten
};

type EntryState = {
  included: boolean;                            // Standard true
  reviewed: boolean;                            // Haken im Durchsicht-Modus, Standard false
  weight: 'compact' | 'normal' | 'generous';
  heroMedia?: string;
  excludedMedia: string[];
  titleOverride?: string;
  textOverrideMd?: string;
};

type MediaState = { focal?: { x: number; y: number }; caption?: string };  // 0..1

type Page = {
  id: string;
  kind: 'title' | 'travelers' | 'map' | 'stats' | 'chapter' | 'entry' | 'blank' | 'closing';
  entryId?: string;
  layoutId: string;
  slots: Record<string, Slot>;
  manual: boolean;        // true, sobald der Nutzer diese Seite direkt angefasst hat
};

type Slot =
  | { type: 'image'; media: string; zoom: number; offset: { x: number; y: number } }
  | { type: 'entryHeader' }
  | { type: 'text'; part: number }      // Textabschnitt n des Eintrags
  | { type: 'map'; asset: string }
  | { type: 'empty' };

type Cover = {
  frontMedia?: string; thumbStrip: boolean;
  spineText: string;
  back: { kind: 'map' | 'image' | 'plain'; media?: string; text: string };
  dims?: { totalWmm: number; totalHmm: number; spineMm: number; bleedMm: number };  // aus dem epubli-Coverrechner
};
```

Regeln:

- Gespeichert wird immer das ganze Dokument (`PUT`), entprellt ca. 1 s nach der letzten Änderung.
- Jede Nutzeraktion ist ein Command, der `Book → Book` abbildet. Undo/Redo über Immer-Patches im Client.
- `schemaVersion` ab dem ersten Tag, mit Migrationsfunktion beim Laden.
- Sicherungen: Vor „Neu generieren“ und bei jedem Export legt der Server eine Kopie unter
  `books/<bookId>/backups/book-<Zeitstempel>.json` ab und behält die letzten zehn. Wiederherstellen
  geht über eine Liste in den Bucheinstellungen.
- Ausgeschlossene Einträge (`included: false`) erzeugen keine Seiten, bleiben aber in der Übersicht
  als eingeklappte Zeile sichtbar und lassen sich dort wieder einschließen. Statistik und Karte
  zeigen weiterhin die ganze Reise.

---

## 5. Auto-Layout (regelbasiert)

Liegt in `packages/core`, läuft im Browser. Texthöhen kommen über eine injizierte Funktion
`measure(blocks, widthMm, style) → heightMm`. Im Browser misst sie mit einem unsichtbaren DOM-Knoten
aus `packages/render`, in Unit-Tests wird sie durch eine einfache Zeichenzahl-Schätzung ersetzt.

### 5.1 Raster und Layout-Bibliothek

- Jede Seite hat ein 12×12-Raster innerhalb des Beschnittrahmens, Steg 2 mm.
- Ein `LayoutTemplate` ist eine Liste von Slots mit Rasterkoordinaten und Eigenschaften:
  `bleed` (darf an den Rand), `role` (`hero` | `normal`), bevorzugte Ausrichtung.
- Bibliothek für v1: je 3–6 Varianten für 1 bis 6 Bilder, jeweils für die volle Seite und für die
  Restfläche unter einem Textblock (hoch 1/3, 1/2, 2/3). Dazu Spezial-Layouts: Doppelseiten-Panorama
  (zwei verknüpfte Seiten), reine Textseite (zweispaltig), Kapitel, Karte, Statistik, Titel, Reisende.
- Spiegelung für linke/rechte Seiten wird automatisch abgeleitet (großes Bild nach außen).

### 5.2 Ablauf

1. **Buchgerüst:** (Titel) → (Reisende) → (Übersichtskarte, Doppelseite) → (Statistik) → Einträge,
   optional mit Kapitelseiten → Schlussseite. Die Barcode-Sperrzone der letzten Innenseite bleibt leer.
   Titel- und Schlussseite sind abschaltbar (`titlePage`, `closingPage`); die Schlussseite bleibt dann
   als leere letzte Seite stehen (nur Barcode-Zone), ihr Bild ist nicht mehr reserviert. Beiseitegelegte
   Seiten stehen in `book.parked` und kommen beim Wiedereinschalten zurück (das Schlussbild nur, wenn
   es nicht inzwischen auf einer Eintragsseite steht; sonst ein neues aus den freien Bildern).
2. **Pro Eintrag:**
   - Bilder = alle aus `media.json` minus `excludedMedia`. Hauptbild = `heroMedia` oder das erste Bild.
   - Erste Seite: Tageskopf + Text (gemessene Höhe, auf Rasterzeilen gerundet) + Mosaik auf der Restfläche.
   - Passt der Text nicht auf zwei Drittel der Seite, läuft er zweispaltig auf einer Textseite weiter.
   - Restliche Bilder werden nach Gewicht auf Folgeseiten verteilt
     (Richtwert Bilder je Seite: kompakt 5–6, normal 3–4, großzügig 1–2). Die Reihenfolge bleibt chronologisch.
   - Ein Eintrag ohne Bilder teilt sich die Seite mit dem nächsten Eintrag, wenn beide kompakt sind.
3. **Template-Wahl je Seite** über eine Bewertungsfunktion (niedriger ist besser):
   - Beschnittverlust: Abweichung Seitenverhältnis Slot ↔ Bild, gewichtet danach, ob der Fokuspunkt im Bild bleibt.
   - dpi-Strafe: stark, wenn ein Slot unter `dpiWarn` fällt, Ausschluss unter `dpiBad`.
   - Das Hauptbild muss im größten Slot liegen.
   - Abwechslung: Strafe, wenn dasselbe Template auf der vorigen Seite oder Doppelseite steht.
   - Doppelseite: Gegenüberliegende Seiten sollen nicht beide randabfallend zum Bund hin sein.
4. **Doppelseiten-Panorama** nur für Querformate, wenn Gewicht „großzügig“ und der Fokuspunkt nicht
   im Bundbereich (mittlere 10 %) liegt.
5. **Auffüllen:** Am Ende wird auf mindestens `minPages` und ein Vielfaches von `pageMultiple`
   aufgefüllt, bevorzugt durch eine Bildseite „Momente“ aus Hauptbildern, sonst Leerseiten.

Die Funktion liefert pro Seite die **Rangliste** der besten Templates. Platz 1 wird verwendet, die
übrigen sind die „Alternativen“ im Editor.

### 5.3 Neuberechnung nach Änderungen

- Änderungen am Eintrag (Gewicht, Hauptbild, Bild entfernt/zurückgeholt, Text) berechnen **nur die
  Seiten dieses Eintrags** neu. Seiten anderer Einträge bleiben unverändert.
- Hat der Eintrag manuell bearbeitete Seiten (`manual: true`), fragt der Editor einmal nach, bevor er sie ersetzt.
- Layoutwechsel, Bildtausch und Ausschnitt auf einer Seite ändern nur diese Seite.
- „Neu generieren“ für das ganze Buch verwirft alles (mit Bestätigung).

---

## 6. Editor-UX (mobile first, Referenz-Viewport 390×844)

Grundsätze: einhändig bedienbar, primäre Aktionen in einem Bottom Sheet, Tippen statt Ziehen als
Hauptweg (Ziehen ist Zusatz), Trefferflächen mindestens 44 px, jede Aktion sofort sichtbar und per
Undo rücknehmbar.

### 6.1 Start

Liste der Bücher und „Neues Buch“: Trip wählen → Format → Optionen (Karte, Statistik, Kapitel,
Tageskopf-Felder, Akzentfarbe) → Vorschlag wird erzeugt und geöffnet.

### 6.2 Buchübersicht

Vertikal scrollende Doppelseiten-Miniaturen, gruppiert nach Eintrag, mit mitlaufender
Eintragsüberschrift. Kopfzeile: Seitenzahl, Warnzähler (dpi, Sperrzonen), Undo/Redo, Export.
Jede Eintragsüberschrift hat einen Haken „geprüft“ und einen Schalter zum Ausschließen des Eintrags.
Ein Fortschrittsbalken zeigt „x von y Einträgen geprüft“, ein Knopf springt zum nächsten
ungeprüften Eintrag. Wird ein geprüfter Eintrag neu berechnet, fällt der Haken weg.
Tipp auf eine Seite öffnet den Seiteneditor. Ein Hinweisbanner erscheint, wenn sich das Data-Repo
seit dem Erzeugen geändert hat (`dataHash`).

### 6.3 Seiteneditor

Die Seite füllt die Breite, links/rechts wischen blättert. Umschalter Einzelseite ↔ Doppelseite
(Doppelseite ist im Querformat Standard). Bottom Sheet mit vier Reitern:

- **Layout:** Karussell der Alternativen als Miniaturen. Tipp wendet an.
- **Bilder:** Alle Bilder des Eintrags als Leiste, markiert als „auf dieser Seite“, „auf anderer
  Seite“, „entfernt“. Tipp auf ein Bild, dann auf einen Slot: tauschen oder einsetzen. Entfernen und
  Zurückholen per Tipp.
- **Eintrag:** Gewicht (dreistufiger Schalter), Hauptbild wählen, Titel und Text überschreiben.
- **Seite:** Seite einfügen (Bildseite, Leerseite), löschen, verschieben innerhalb des Eintrags.

### 6.4 Bildausschnitt

Tipp auf ein Bild im Layout öffnet den Ausschnittmodus: verschieben und zoomen per Geste im Rahmen,
dpi-Anzeige live, „Fokus hier setzen“ merkt den Fokuspunkt für künftige Layouts, optional Bildunterschrift.

### 6.5 Cover

Eigener Bereich: Vorschau des aufgeklappten Bogens (Rückseite | Rücken | Vorderseite). Titelbild,
Titel/Untertitel, Miniaturstreifen an/aus, Rückentext (nur ab konfigurierter Mindest-Rückenbreite),
Rückseite als Karte, Bild oder Fläche. Vier Eingabefelder für die Werte aus dem epubli-Coverrechner,
mit Kurzanleitung und Link. Ohne diese Werte zeigt die Vorschau Schätzwerte, der Cover-Export ist gesperrt.

### 6.6 Export

Preflight-Liste mit Ampel und Sprung zur betroffenen Seite:

- Seitenzahl ≥ Minimum und Vielfaches von 4
- Bilder unter `dpiBad` (blockiert nicht, muss aber bestätigt werden)
- Text oder wichtige Inhalte in Sperrzonen bzw. außerhalb der Sicherheitsränder
- Cover-Maße eingetragen, Rückenbreite passt zur aktuellen Seitenzahl (Hinweis: bei geänderter Seitenzahl neu berechnen)
- leere Slots

Dann „PDF erzeugen“ → Fortschritt → Download von `innenteil.pdf` und `cover.pdf`.

---

## 7. Gestaltung

### 7.1 Grunddesign v1

- Ein Design, komplett über Tokens gesteuert (Farben, Schrift, Abstände, Kopfstil), damit weitere
  Themes später nur neue Token-Sätze sind.
- Wählbare Akzentfarbe. Weißer Seitengrund.
- Schrift: eine freie geometrische Grotesk (z. B. Figtree, OFL), lokal eingebunden, kein CDN.
  Emoji über Noto Color Emoji. Flaggen als SVG, nicht als Emoji.
- Tageskopf: Fortschrittslinie über die Reise mit Tagesmarke, Titel, Flagge + Datum + Ort, Wetter,
  Länder-Silhouette mit Standortpunkt (Natural Earth).
- Typografie: deutsche Silbentrennung, keine Schusterjungen/Hurenkinder, zweispaltig bei langen Texten,
  Seitenzahlen außen unten.

### 7.2 Karten

Gerendert mit MapLibre GL JS im selben Headless-Chromium, einmalig, als PNG im Buchprojekt abgelegt.

- **Stil „Papier“ (Standard):** eigener, reduzierter Stil auf OSM-Vektorkacheln: warmes Off-White
  für Land, gedecktes Blaugrau für Wasser, Geländeschummerung, wenige Beschriftungen. Route in
  Akzentfarbe mit weißer Kontur, Verkehrsmittel als Linienart, nummerierte Etappenpunkte, optional
  runde Foto-Marker wie im Vorbild.
- **Stil „Satellit“ (optional):** nur mit einer Quelle, deren Lizenz den Druck erlaubt.
- Kartentypen: Übersichtskarte als Doppelseite, Kapitelkarte (Routenabschnitt), Cover-Rückseite.
- Auflösung: Zielmaß × 300 dpi. Doppelseiten werden als zwei Hälften gerendert (Texturgrenze von WebGL).
- Keine Quellenangabe im Impressum: Natural Earth ist gemeinfrei (keine Pflicht zur Nennung); die
  Übersichtskarte nennt die Quelle nur in ihrer Legende („Karte: Natural Earth“).

### 7.3 Was den Wow-Effekt bringt

In v1 (Phase 5 und 6):

1. **Doppelseiten-Panorama** über den Bund, mit Fokuspunkt-Schutz.
2. **Kapitelseiten** je Land oder Woche: randabfallendes Hauptbild, große Typo, Flagge, Silhouette, Kennzahlen des Abschnitts.
3. **Übersichtskarte als Doppelseite** mit Relief und Route.
4. **„Die Reise in Zahlen“:** Kilometer je Tag als Balken, Verkehrsmittel-Anteile, Länder, Tage, Temperaturverlauf.
5. **Fortschrittslinie** im Tageskopf: man sieht auf jeder Seite, wo auf der Reise man ist.
6. **Automatischer Fokuspunkt**, damit Köpfe und Motive beim Beschnitt im Bild bleiben.
7. **Bildunterschriften** aus `media.json`, dezent gesetzt.

Später (Abschnitt 11): Zitat-Hervorhebung aus dem Text, Kapitel-Farbton aus dem Hauptbild,
Bildindex am Buchende, weitere Themes.

---

## 8. Tests und Abnahme

- **Unit (vitest):** Data-Repo-Parser gegen die synthetischen Fixtures, dpi-Rechnung, Template-Wahl,
  Seitenaufteilung (inkl. 0 Bilder, 25 Bilder, sehr langer Text), Auffüllen auf Vielfache von 4,
  Command/Undo.
- **Render-Snapshots:** je Layout-Template ein Bildvergleich bei fester Schrift.
- **E2E (Playwright, mobiler Viewport):** Buch anlegen → Layout wechseln → Bild entfernen →
  Ausschnitt ändern → Undo → Export → Download.
- **PDF-Prüfung (automatisch nach jedem Export und im CI):**
  - Seitenmaß exakt Format + Beschnitt (Quadrat: 598,11 pt)
  - Seitenzahl ≥ 36 und durch 4 teilbar
  - alle Schriften eingebettet
  - keine Transparenz (kein `SMask`, keine Alpha-Werte unter 1 in `ExtGState`)
  - Bilder nicht unnötig neu komprimiert, Dateigröße unter 250 MB
- **Kontaktbogen:** `pnpm contact-sheet <bookId>` rendert das ganze Buch als ein Übersichtsbild
  (Doppelseiten nebeneinander) nach `books/<bookId>/exports/kontaktbogen.png`. Agents sehen sich
  den Bogen nach jeder Änderung am Layout-Algorithmus oder an Seitenkomponenten selbst an und
  vergleichen ihn mit den Mockups aus Phase 2b.
- **Lasttest:** synthetischer Trip mit 60 Einträgen und 600 Bildern → Export auf dem Pi 5 läuft durch.

---

## 9. Abhängigkeiten (Lizenz und Herkunft)

| Paket | Zweck | Lizenz |
|---|---|---|
| react, react-dom | UI | MIT |
| vite | Build | MIT |
| fastify | Server | MIT |
| zod | Schemas | MIT |
| zustand 5.1 (npm, github.com/pmndrs/zustand), immer 11.2 (npm, github.com/immerjs/immer) | State, Undo-Patches | MIT |
| @use-gesture/react 10.3 (npm, github.com/pmndrs/use-gesture) | Touch-Gesten | MIT |
| nanoid | IDs | MIT |
| sharp (libvips) | Bildderivate, Fokuspunkt | Apache-2.0 (libvips LGPL-3.0, dynamisch gelinkt) |
| playwright 1.66.0 (exakt, passend zum Docker-Image; Chromium per `playwright install chromium`) | PDF, Kontaktbogen, später Karten und Tests | Apache-2.0 (Chromium BSD) |
| pdf-lib 1.17 | PDFs zusammenfügen, Seitenboxen setzen und prüfen | MIT |
| @fontsource/figtree (npm, Fontsource) | Figtree lokal eingebettet (WOFF2), kein CDN | OFL-1.1 (Paket MIT) |
| Noto Color Emoji (Systemschrift, Debian/Ubuntu-Paket `fonts-noto-color-emoji`, im Playwright-Image enthalten) | Emoji, serverseitig per sharp als deckende PNG gerendert | OFL-1.1 |
| smol-toml | Frontmatter | BSD-3-Clause |
| markdown-it | Markdown | MIT |
| maplibre-gl | Karten | BSD-3-Clause |
| flag-icons 7.8 (npm, github.com/lipis/flag-icons, © Panayiotis Lipiridis) | Flaggen-SVG (Kapitel, Statistik, Titel), serverseitig als deckendes SVG/PNG ausgeliefert | MIT |
| Natural Earth | Länderumrisse, Flüsse, Seen, Orte (Vektoren, zur Laufzeit geladen) | gemeinfrei |
| Natural Earth „Shaded Relief, High Res“ (`SR_HR.zip`, naciscdn.org, ≈ 44 MB) | Schummerung der Karte „Papier“; zur Laufzeit geladen und unter `CACHE_DIR/natural-earth/` gecacht, nie im Repo; `MAP_DOWNLOAD=0` schaltet ab | gemeinfrei |
| OSM-Vektorkacheln (z. B. OpenFreeMap) | Kartendaten (nicht verwendet, siehe Notizen aus Phase 5) | ODbL, Namensnennung nötig |
| @fastify/static | SPA ausliefern | MIT |
| typescript (6.0, wegen typescript-eslint) | Typcheck | Apache-2.0 |
| eslint, @eslint/js, typescript-eslint, eslint-plugin-react-hooks, eslint-config-prettier, globals | Lint (dev) | MIT |
| prettier | Formatierung (dev) | MIT |
| vitest | Tests (dev) | MIT |
| @vitejs/plugin-react | React in Vite (dev) | MIT |
| esbuild | Server-Bundle (dev) | MIT |
| tsx | TS-Ausführung für Dev-Server und Fixture-Generator (dev) | MIT |
| @types/node, @types/react, @types/react-dom | Typdefinitionen (dev) | MIT |
| Playwright-Docker-Image `mcr.microsoft.com/playwright` | Basis-Image (amd64/arm64) | Apache-2.0 (Ubuntu-Basis, enthaltene Pakete mit eigenen Lizenzen) |

Alles von npm bzw. den offiziellen Projektseiten. Abweichungen in der Commit-Nachricht begründen.

---

## 10. Phasen

Phase 0, 1, 2 und 2b sind strikt nacheinander. Danach können 3, 4, 5 und 6 parallel laufen, weil
sie nur über `packages/core` (Typen) und `packages/render` (Seitenkomponente) zusammenhängen.
Phase 7 kommt zuletzt. Jede Phase endet mit mindestens einem Commit auf `main`.

### Phase 0 – Gerüst
- pnpm-Workspace, TypeScript strict, ESLint, Prettier, vitest, CI (Lint, Typen, Tests).
- `Dockerfile`, `compose.yaml`, `.env.example`, README mit Startanleitung.
- Fixture-Generator: synthetischer Trip (12 Einträge, gemischte Bildzahlen 0–25, realistische Auflösungen, Route, mehrere Länder).
- **Fertig, wenn:** `docker compose up` eine leere Seite ausliefert und CI grün ist.

### Phase 1 – Daten und Medien
- Data-Repo-Reader, `GET /api/trips…`, Medien-Endpunkt mit Derivaten, Pixelmaßen und Fokuspunkt, Cache.
- **Fertig, wenn:** Die SPA listet Trips und zeigt Einträge mit Miniaturen. Parser-Tests grün. Videos und Entwürfe werden übersprungen.

### Phase 2 – Durchstich Druck (höchstes Risiko zuerst)
- `core`: Typen, Format-Presets. `render`: `<BookPage>`, Tokens, Schriften, zwei feste Layouts.
- Druck-Route, Export-Job mit Blockrendering und Zusammenfügen, PDF-Prüfung, Kontaktbogen-Skript.
- Offene technische Fragen aus Abschnitt 12 klären und Ergebnis im README festhalten.
- **Fertig, wenn:** Ein hart kodiertes 40-Seiten-Buch aus den Fixtures als PDF entsteht, alle PDF-Prüfungen bestanden sind und der Export auf einem Pi 5 durchläuft.

### Phase 2b – Design-Mockups (mit Abnahme durch den Nutzer)
- Acht bis zehn Schlüsselseiten als statisches HTML in Originalgröße unter `design/mockups/`, mit
  synthetischen Bildern und Texten: Titel, Reisende, Übersichtskarte (Doppelseite), Statistik,
  Kapitelseite, Eintragsseite mit Tageskopf, zwei Bildseiten, Doppelseiten-Panorama, Cover-Bogen.
- Daraus die endgültigen Theme-Tokens (Schrift, Größen, Abstände, Farben, Kopfstil) ableiten.
- Die Mockups halten die Druck-CSS-Regeln aus Abschnitt 3.2 ein und sind am Handy ansehbar.
- **Fertig, wenn:** Der Nutzer die Mockups abgenommen hat. Sie sind danach verbindliche Vorlage für
  Phase 3, 5 und 6. Ohne Abnahme startet keine dieser Phasen.

### Phase 3 – Auto-Layout
- Layout-Bibliothek, Bewertungsfunktion, Seitenaufteilung, Textmessung, Buchgerüst, Auffüllen, Teil-Neuberechnung je Eintrag.
- **Fertig, wenn:** „Neues Buch“ für den Fixture-Trip und für einen echten Trip ohne manuelle Eingriffe ein vollständiges, druckbares Buch ergibt, kein Bild unter `dpiBad` liegt und die Unit-Tests aus Abschnitt 8 grün sind.

### Phase 4 – Editor
- Buchliste, Anlegen, Übersicht, Seiteneditor mit vier Reitern, Ausschnittmodus, Commands mit Undo/Redo, Autosave.
- Einträge ein-/ausschließen, Durchsicht-Modus mit „geprüft“-Haken, Sicherungen wiederherstellen.
- **Fertig, wenn:** Der E2E-Ablauf aus Abschnitt 8 auf 390×844 ohne horizontales Scrollen und ohne Desktop-Eingaben durchläuft.

### Phase 5 – Karten, Statistik, Kapitel
- Kartenrendering mit Stil „Papier“, Übersichtskarte, Kapitelkarten, Länder-Silhouetten, Statistikseite, Kapitelseiten, Reisende-Seite mit optionalem Profilbild-Upload, Doppelseiten-Panorama.
- **Fertig, wenn:** Alle Optionen aus `Book.options` schaltbar sind und im PDF korrekt erscheinen, inklusive Quellenangabe.

### Phase 6 – Cover
- Cover-Modell, Editor-Bereich, Bogen-Rendering nach eingegebenen Maßen, Sperrzone Barcode, `cover.pdf`.
- **Fertig, wenn:** Das Cover-PDF exakt die eingegebenen Maße hat und Rücken, Beschnitt und Sperrzone in der Vorschau sichtbar sind.

### Phase 7 – Preflight, Bildband, Feinschliff
- Preflight-Ansicht, Preset Bildband 300×294 (Layouts prüfen, dpi-Schwellen), Papierwahl, Lasttest, Fehlermeldungen, Ladezustände, README für den Betrieb.
- **Fertig, wenn:** Ein echter Trip mit 150+ Seiten am Handy bis zum Download beider PDFs durchläuft und eine Checkliste für den epubli-Upload im README steht.

---

## 11. Später

- Originalbilder zuordnen und austauschen (eigenes Projekt, Abgleich über Aufnahmezeit/Bildähnlichkeit).
- Weitere Themes, Zitat-Hervorhebung, Kapitel-Farbton aus dem Hauptbild, Bildindex.
- Erkennung sehr ähnlicher Bilder als Entfern-Vorschlag.
- Weitere Druckereien als Format-Presets.
- Satellitenkarte aus freien Daten (z. B. Sentinel-2 cloudless, CC BY 4.0) statt Natural-Earth-Flächen.
  In Phase 5 bewusst weggelassen: Kacheln für Druckauflösung (≈ 300 dpi über ganze Doppelseiten)
  wären groß, Lizenz und Namensnennung je Quelle müssten geklärt und der Download auf dem Pi gecacht
  werden; die Relief-Karte „Papier“ deckt den Wow-Effekt vorerst ab.
- Doppelseiten-Panorama (aus Phase 5 verschoben).

## 12. Offene Punkte (in Phase 2 klären)

1. Bettet Chromium die JPEGs unverändert ein oder komprimiert es neu? Mit `pdfimages -list` prüfen. Falls neu komprimiert wird: Qualität und Dateigröße bewerten.
2. Funktioniert `hyphens: auto` mit `lang="de"` im Headless-Chromium des Playwright-Images? Falls nicht: Trennstellen serverseitig als weiche Trennzeichen einfügen.
3. Erzeugt irgendein verwendetes CSS-Merkmal Transparenz im PDF? Der PDF-Test aus Abschnitt 8 muss das belegen. Notlösung wäre eine Nachbearbeitung mit Ghostscript (AGPL, nur als externes Werkzeug, vorher abstimmen).
4. Kachelquelle und Lizenz für Karten festlegen (Vektorkacheln, Schummerung, optional Satellit) und Nutzungsbedingungen für Druck prüfen.
5. epubli-Angaben aus Abschnitt 2.1 „nicht bestätigt“ im Hilfecenter nachlesen und Presets anpassen.
6. Speicherbedarf und Dauer des Exports auf dem Pi 5 messen, Blockgröße festlegen.

### Notizen aus Phase 0

- Der synthetische Trip wird nicht eingecheckt, sondern mit `pnpm fixtures` reproduzierbar nach
  `fixtures/data/` erzeugt (gitignored). Zusätzlich zu den 12 Einträgen gibt es einen Entwurf
  (`draft = true`) für den Überspringen-Test in Phase 1.
- TypeScript bleibt auf 6.0.x, weil typescript-eslint TypeScript 7 noch nicht unterstützt.
- Das Playwright-Image (v1.66.0) bringt Node 26 mit; die npm-Version von `playwright` muss in Phase 2
  zur Image-Version passen (`ARG PLAYWRIGHT_VERSION` im `Dockerfile`).
- Der arm64-Build wurde lokal nicht geprüft (kein QEMU auf dem Entwicklungsrechner); die CI baut das
  Image für amd64 und arm64.

### Notizen aus Phase 1

- **Data-Repo-Vertrag erweitert (nur lesend, optional):** `title_image` im Trip-Frontmatter benennt
  das Titelbild (sonst `title.*`, dann `cover.*`); eine optionale Trip-`meta.json` liefert Start-/
  Enddatum und Distanzen (`distance_km`, `distance_by_day_km`, `distance_by_transport_km`). Titel
  eines Eintrags: `title` → erste `#`-Überschrift → `point_name` → Ordnername. `end_date` gleich oder
  vor `date` wird verworfen. `media.json` darf auch eine Liste oder `items` enthalten.
- **Medien:** Dateien in `media/`, die `media.json` nicht nennt, werden hinten alphabetisch angehängt
  (Warnung `media-unlisted`); Videos werden still übersprungen, andere Typen mit Warnung. Warnungen
  liefert `GET /api/trips/:tripId` im Feld `warnings` (Code und Pfad).
- **Zusätzlicher Medien-Endpunkt** `GET /api/media/:tripId/:name` für Bilder auf Trip-Ebene
  (Titelbild). Entwurfs-Trips (`draft = true` in `description.md`) werden gelistet, aber markiert.
- **Derivate:** feste Breitenstufen 160/320/640/1280/1920/2560 px (angefragte Breite wird
  aufgerundet), immer JPEG q82 ohne Alphakanal. Ist die Stufe nicht kleiner als das Original und
  kein Overlay gefragt, wird das Original geliefert. `overlay=bottom-dark` rechnet einen
  Verlauf deckend ins Bild ein (keine Transparenz im Druck). Veraltete Derivate werden nicht
  aufgeräumt (Cache kann gelöscht werden).
- **Fokuspunkt:** Die von `sharp` gemeldeten `attentionX/Y` hängen vom Shrink-on-Load ab und waren
  unzuverlässig. Stattdessen: Bild auf ≤ 256 px verkleinern, dann je ein 4 px schmaler Attention-
  Zuschnitt in x und y; die Lage des Ausschnitts ergibt den Fokuspunkt (0–1).
- **Cache:** Maße und Fokuspunkt je Trip in `CACHE_DIR/meta/<tripId>.json` (Schlüssel: Pfad, Größe,
  mtime), Derivate unter `CACHE_DIR/derivatives/`. `IMAGE_CONCURRENCY` (Standard 2) begrenzt die
  gleichzeitigen sharp-Jobs; gleiche Anfragen laufen nur einmal.
- **`dataHash`** umfasst Metadaten, Texte und Medienlisten, nicht den Bildinhalt.
- **Bücher:** `POST /api/books` legt ein Buch mit leeren `pages` an (Auto-Layout folgt in Phase 3).
  `formatId` ist vorerst eine Aufzählung der zwei Preset-IDs, das Papier ein Platzhalter-Standard;
  die Presets selbst kommen in Phase 2. `DELETE` verschiebt nach `books/.trash/`. Zusätzlich
  `GET/POST /api/books/:id/backups` und `POST /api/books/:id/backups/:file/restore` (letzte zehn).
  `book.json` trägt `schemaVersion: 1`; Migrationen laufen beim Lesen.
- **Robustheitslauf** gegen ein echtes Data-Repo (lesend, nur Zahlen): 17 Trips, 329 Einträge,
  2103 Bilder, 1 Warnung (`media-unsupported`), keine Lesefehler; kalt ca. 37 s Analyse und 20 s für
  320-px-Derivate auf einem x86-Rechner mit Parallelität 2, warm 0,2 s. Auf dem Pi 5 nicht gemessen.
  Werkzeug: `pnpm --filter @tvb/server scan-data <DATA_DIR> [CACHE_DIR] [--derivatives]`.

### Notizen aus Phase 2

- **Ergebnis Punkt 1 (JPEG):** Chromium bettet JPEGs unverändert ein (DCTDecode). Im Demo-Buch sind
  82 von 85 JPEG-Strömen md5-gleich mit den Originalen; die übrigen drei sind das Titelbild mit
  eingerechnetem Verlauf und die PNG-/WebP-Fixtures. Damit das klappt, lädt die Druckseite Bilder
  mit `?print=1`: JPEG-Originale gehen unverändert durch, andere Formate werden zu einem JPEG in voller
  Breite (q82, ohne Alpha). Nicht geprüft: EXIF-Orientierung und CMYK-JPEGs (fehlen in den Fixtures).
- **Ergebnis Punkt 2 (Silbentrennung):** `hyphens: auto` mit `lang="de"` trennt im Headless-Chromium
  (lokal Chromium 160 Headless Shell und im Playwright-Image v1.66.0 identisch, z. B. „knar-rende“,
  „Aus-sichtspunkt“). Kein serverseitiges Einfügen weicher Trennzeichen nötig.
- **Ergebnis Punkt 3 (Transparenz):** Normale Seiten mit den Druck-CSS-Regeln sind frei von
  Transparenz. Farbige Emoji (CBDT) schreibt Chromium aber als Type3-Schrift mit SMask, also mit
  Transparenz. Lösung ohne Ghostscript: Emoji werden serverseitig mit sharp/Pango aus der
  Systemschrift „Noto Color Emoji“ als deckendes PNG (128 px, Hintergrundfarbe eingerechnet)
  gerendert (`GET /api/emoji/<hex>.png?bg=`) und als Bild gesetzt. Ghostscript (AGPL) wird nicht
  verwendet und bleibt nur Option. Das npm-Paket `@fontsource/noto-color-emoji` rendert in Chromium
  nicht und wurde verworfen. Die ESLint-Regel `tvb/no-print-transparency` verbietet transparente
  Werte in `packages/render` und `apps/web/src/print`.
- **Ergebnis Punkt 6 (Dauer/RAM), Teil:** 40-Seiten-Demo-Buch Quadrat, Blockgröße 20, x86-Rechner:
  Export ca. 1 s (Rendern 0,85 s, Zusammenfügen 0,08 s, Prüfung 0,02 s), CLI gesamt ca. 3 s; Spitze
  Node allein ca. 290–385 MB RSS, Node und Chromium zusammen ca. 1,2 GB RSS (Summe über
  Prozesse, gemeinsamer Speicher doppelt gezählt). Im Container über die API: Job 2,7 s, `docker
  stats` zeigte höchstens ca. 300 MiB (Abtastung etwa 1 s, Spitze kann fehlen). **Auf dem Pi 5 nicht
  gemessen**; Blockgröße vorläufig 20 (`DEFAULT_BLOCK_SIZE`), dort zu bestätigen.
- **Seitengröße:** Chromium liefert 598,08 statt 598,11 pt (Rundung auf CSS-Pixel). Beim
  Zusammenfügen skaliert pdf-lib jede Seite exakt auf 211 mm und setzt Media-/Crop-/BleedBox auf die
  ganze Seite, TrimBox 3 mm eingerückt.
- **PDF-Prüfung** (`apps/server/src/export/pdfCheck.ts`, pdf-lib statt poppler): Seitengröße,
  Seitenzahl (≥ 36, durch 4 teilbar), TrimBox, alle Schriften eingebettet, keine Transparenz
  (SMask, CA/ca < 1, Blend-Modi, Transparenzgruppen), Dateigröße < 250 MB. Ergebnis liegt neben dem
  PDF als `innenteil.pruefung.json`.
- **Demo-Buch:** `pnpm demo-book [tripId] [bookId]` legt `durchstich40` mit fester Seitenfolge an
  (`buildDemoBook` in core; Titel, Panorama-Doppelseite, Mosaike, Textseiten, Leerseiten, Schluss).
  Das ist kein Auto-Layout (Phase 3). Ländernamen kommen unverändert aus den Daten (Fixtures:
  englisch).
- **Export-Job:** In-Memory-Warteschlange, ein Export nach dem anderen, vorher automatische Sicherung.
  Text, der nicht in seinen Rahmen passt, meldet die Druckseite (`data-print-overflow`); der Export
  gibt die Seiten in `textOverflowPages` zurück, bricht aber nicht ab.
- Docker: `docker compose build` und ein Export im Container (Fixtures, amd64) liefen durch, gleiche
  Prüfwerte wie lokal. arm64 nicht gebaut.

### Notizen aus Phase 2b

- **Mockups** liegen unter `design/mockups/` (Übersicht `index.html`, Begründungen in
  `design/mockups/README.md`): elf Buchseiten (Cover-Bogen, Titel, Reisende, Übersichtskarte,
  Statistik, Kapitel, Eintrag mit Tageskopf, Bildseiten, Panorama, Textseite, Schluss) und drei
  Editor-Ansichten (Übersicht, Seite mit Layout-Sheet, Seite mit Bildleiste). Alles synthetisch:
  prozedurale Bilder, erfundene Karte als SVG. **Vom Nutzer abgenommen** (vor Phase 3).
- **Theme-Tokens v1** in `packages/render/src/tokens.ts` (`THEME_TOKENS`, `ACCENT_PRESETS`,
  `tokensToCss()`); `design/mockups/tokens.css` wird daraus erzeugt (`pnpm mockups:tokens`), ein Test
  hält beide gleich. Die Druckkomponenten aus Phase 2 nutzen die Tokens noch nicht; das gehört zu
  Phase 3/5.
- **Transparenz:** Die ESLint-Regel exportiert ihre Muster (`CSS_PATTERNS`); `mockups.test.ts`
  prüft damit die Druckdateien der Mockups (HTML, CSS, SVG).
- **Auflösung:** Mit Originalen von 1440 px Kantenlänge (wie im Data-Repo) erreicht ein Panorama über
  die Doppelseite nur ca. 88 dpi, eine quadratische Vollseite ca. 97 dpi, ein randabfallendes
  Querformat auf einer Seite ca. 170 dpi. Auto-Layout (Phase 3) muss Panorama und Vollseite an die
  dpi-Schwellen binden.
- **Cover-Maße** im Mockup sind geschätzt (Rücken 14 mm, Einschlag 18 mm); verbindlich erst mit den
  epubli-Angaben in Phase 6.
- Werkzeuge: `pnpm mockups:assets`, `pnpm mockups:tokens`, `pnpm mockups:render [-- --guides
  --accent petrol --pdf --only 07 --out <dir>]`; Ausgabe nach `design/mockups/out/` (gitignored).

### Notizen zur dichten Überarbeitung (Auto-Layout-Vorstufe)

- **Anlass:** Die Mockups aus Phase 2b waren zu bildarm (meist Querformat, viel Weißraum). Vergleich
  mit einem kommerziellen Beispielbuch derselben Reise: dort 6–9 Bilder je Doppelseite, viel
  randabfallend. Ziel jetzt: Bilddichte des Beispiels, dabei unsere Stärken behalten (Typografie,
  Tageskopf, Statistik, Schluss, keine Leerseiten).
- **Auto-Layout v0** (`packages/core/src/autoBook.ts`, `mosaic.ts`): regelbasiert, deterministisch.
  Je Eintrag ein Tageskopf mit Text und Mosaik darunter, dann Bildseiten. Mosaike sind
  Guillotine-Aufteilungen (Zeilen/Spalten, rekursiv), bewertet nach Beschnitt (Fokuspunkt), dpi und
  Bildzahl, so dass Hochformate in Spalten statt in flache Streifen fallen. Einzelbilder gehen randabfallend
  auf eine Seite, solange dpi ≥ `dpiBad` und der Beschnitt ≤ 30 % ist, sonst eingerückt. Die
  Seitenzahl wird über alle Einträge auf ≥ 36 und ein Vielfaches von 4 verteilt (mehr Bildseiten
  statt Füllseiten). Seitenfolge: Titel, Karte (Doppelseite), Reise in Zahlen, Einträge, Schluss.
  Seiten tragen ihre Rahmen selbst (`Page.frames`, Layouts `auto-*`).
- **CLI:** `pnpm auto-book <tripId> [bookId] [--no-map]` legt das Buch an (vorhandenes wird gesichert)
  und meldet Seiten, Bilder, Layouts und dpi-Stufen; danach `pnpm export <bookId>` mit PDF-Prüfung.
- **Karte:** Übersicht als Doppelseite und 24-mm-Ortsmarke je Tag, Vektor-SVG aus **Natural Earth**
  (gemeinfrei; Länder, Seen, Flüsse, Orte, Meeresnamen), beim ersten Lauf nach
  `CACHE_DIR/natural-earth/` geladen, keine npm-Abhängigkeit. Schrift als eingebettete woff2
  (Figtree, OFL), damit sie im PDF als Text erhalten bleibt. Die Legende wächst mit dem freien Platz
  (steht die Route auf einer Seite, trägt die Legende die andere). Dateien unter
  `books/<id>/assets/`, ausgeliefert über `GET /api/books/:id/assets/:file`.
- **Satellitenbilder: bewusst nicht.** Gängige Kacheldienste (z. B. Esri World Imagery, Mapbox,
  Google) erlauben Druck/Weitergabe nicht eindeutig oder nur mit eigener Lizenz; Sentinel-2-Mosaike
  wären frei (CC BY 4.0, Namensnennung), aber das Aufbereiten (Wolken, Farbausgleich, Kacheln) ist
  ein eigenes Vorhaben. Später prüfen (§11).
- **dpi:** Handyfotos 1081 × 1440 als randabfallende Vollseite ≈ 130 dpi (Warnstufe, über `dpiBad`).
  Das nehmen wir für einzelne Hochformat-Vollseiten in Kauf; Panoramen über den Bund meidet das
  Auto-Layout.
- **Mockups:** `pnpm mockups:auto` setzt eine erfundene Reise mit synthetischen Bildern (Ausschnitte
  im Handyformat 3:4/4:3) durch das echte Auto-Layout und die Druckkomponenten und schreibt
  `design/mockups/pages/aNN.html`; die elf Phase-2b-Seiten bleiben als Gestaltungsreferenz.
- **Für Phase 3 offen:** Bildauswahl (Dubletten, Serien, Qualität), Gesichtserkennung statt nur
  Fokuspunkt, Bildunterschriften, Kapitel je Land, Panorama-/Doppelseiten-Layouts mit dpi-Grenze,
  Layout-Alternativen im Editor, Cover.

### Notizen aus Phase 3

- **Aufbau:** `packages/core/src/autoBook.ts` (Buchgerüst, Seitenbudget, Editor-Funktionen),
  `mosaic.ts` (Slot-Layouts als Guillotine-Bäume auf dem 12×12-Raster, Bewertung, Rangliste),
  `textMeasure.ts` (Textmessung über injiziertes `measure()`), `tripFacts.ts` (`entrySpan`). Der
  Server erzeugt den Vorschlag in `apps/server/src/books/generate.ts` (`BookGenerator`); `POST
  /api/books`, `POST …/regenerate` und `pnpm auto-book` nutzen ihn gemeinsam.
- **Bewertung** (`scoreFrames`): Beschnittverlust, dpi (Warn-/Sperrstufe), Fokuspunkt zu nah am
  Rand (Gesichter), Mindestfläche je Bild, keine Streifen (Seitenverhältnis > 2,2), Hauptbild im
  größten Rahmen, Abwechslung (Signaturen der zwei Vorseiten meiden). Doppelseitenregel: Fällt die
  linke Seite bis in den Bund, wird die rechte gegen einen eingerückten Bereich (12 mm vom Bund)
  mitbewertet.
- **Raster, Abweichung:** Rahmenkanten werden auf das 12er-Raster der jeweiligen Fläche gerundet
  (nicht des ganzen Satzspiegels), weil Mosaike unter Text in Teilflächen stehen. Unter kurzem
  Tagestext beginnt das Mosaik auf einer halben Rasterzeile, damit kein Weißraum bleibt.
- **Textmessung:** Core bekommt `measure()` injiziert (Standard: Schätzung über mittlere
  Zeichenbreite). Der Server misst mit den echten Laufweiten aus den Figtree-woff-Dateien
  (`apps/server/src/text/fontMetrics.ts`, eigener WOFF/cmap/hmtx-Leser, keine neue Abhängigkeit).
  Lange Texte werden weiterhin nach einem Zeichenbudget auf Textseiten verteilt; das Budget leitet
  sich aus der gemessenen Zeichendichte ab.
- **Seitenbudget:** Rucksack über alle Einträge (Optionen je Eintrag: Seitenzahl und Kosten), Ziel
  ≥ `minPages` und Vielfaches von 4. Füllseiten kosten 2,5 je Seite; Abweichung von der Bilddichte
  des Gewichts kostet je Bildseite 0,8 (zu dicht) bzw. 0,3 (zu luftig). Gewichte (`WEIGHT_RULES`):
  kompakt 5–6, normal 3–4, großzügig 1–2 Bilder je Seite. Erste Füllseite ist „Momente“ (bis zu
  sechs Hauptbilder), weitere sind leer.
- **EntryState:** `included`, `weight`, `heroMedia`, `excludedMedia` (Name oder `entry/name`) und
  Textüberschreibungen wirken; Fokuspunkte aus `book.media`. „Neu generieren“ setzt Einträge,
  Medien und Seiten zurück, behält Titel, Format, Theme, Optionen und Reisende.
- **Datumsbereich:** Ein Eintrag reicht bis zum Tag vor dem nächsten Eintrag, wenn der 1–2 Tage
  später liegt („Tag 1–2“, „27.–28. März 2026“), wie im Beispielbuch.
- **Reisende-Seite, Erweiterung des Data-Repos:** Profilbilder werden unter
  `trips/<id>/travelers/<name-kürzel>.{jpg,jpeg,png}` gesucht (Kürzel: Kleinbuchstaben,
  Umlaute umschrieben, sonst `-`) und als `reisende-<kürzel>.<ext>` in die Buch-Assets kopiert. Die
  Seite erscheint nur, wenn mindestens ein Profilbild da ist. Seitenfolge dann: Titel, Reisende,
  Reise in Zahlen, Karte (Doppelseite beginnt links), sonst Titel, Karte, Zahlen.
- **Schluss:** Bild oben (Hauptbild eines Eintrags, nicht das Titelbild, dpi ≥ Warnstufe),
  darunter Routensignatur links, Text und Zahlenzeile (Tage, km, Länder, Fotos) rechts.
- **`MAP_DOWNLOAD=0`:** Server lädt Natural Earth nicht nach (Tests, Offline-Betrieb); fehlt der
  Cache, entfällt die Karte.
- **Vergleich mit dem Beispielbuch (echte Kroatien-Reise, nur lokal):** 36 Seiten, 75 Bilder, kein
  Bild unter `dpiBad`, zwei in der Warnstufe (≈ 130 dpi). Bilddichte ähnlich; die Vorlage wirkt
  durch Satellitenkarte und größere Hero-Bilder hochwertiger.
- **Offen für Phase 4/5/7:** Einträge ohne Bilder belegen eine Textseite mit viel Weißraum (könnten
  sich eine Seite teilen); niedrig aufgelöste Einzelbilder stehen eingerückt und klein auf eigener
  Seite; das Schlussbild kann ein Bild aus dem Innenteil wiederholen; Bildauswahl (Dubletten,
  Serien), Gesichtserkennung statt Fokuspunkt, Panorama-Doppelseiten, Kapitel je Land.

### Notizen aus Phase 4

- **Neusatz im Browser:** `GET /api/books/:id/layout-context` liefert Assets und Textmaße;
  `layoutOptionsFromContext` baut daraus die Optionen für `relayoutEntry`/`pageAlternatives` im
  Client. Kein Server-Rundweg je Änderung, Undo bleibt rein lokal.
- **Speichern:** ganzes `book.json` per `PUT` mit `If-Match` (ETag), Autosave 800 ms nach der
  letzten Änderung, beim Verlassen und beim Wechsel in den Hintergrund sofort. Konflikt (409) zeigt
  ein Banner mit „Neu laden“ / „Meine behalten“. Schreibzugriffe je Buch über einen Mutex.
- **Undo:** immer-Patches je Befehl; Gesten (Ausschnitt ziehen/zoomen) werden zu einem Schritt
  zusammengefasst (`group` + `endGesture`). Toast mit „Rückgängig“ nach jedem Befehl.
- **Seitenfolge:** `settlePages` und `pageOps` (`insertPage`, `removePage`, `movePage`) in
  `@tvb/core`; Titel- und Schlussseite bleiben fest. Füllseiten vor dem Schluss gleichen die
  Seitenzahl wieder auf `minPages`/Vielfaches von 4 aus; `isFillerPage` ignoriert manuell
  eingefügte Seiten. Verschieben kann eine Karten-Doppelseite trennen – das meldet erst der
  Preflight (Phase 7).
- **Abweichung vom Mockup:** Das Bottom Sheet steht im Fluss unter der Bühne statt als Overlay;
  so füllt die Seite immer den verbleibenden Platz und nichts wird verdeckt. Die Alternativen
  heißen nach ihren Rahmen („Groß links · 3“, „Raster · 4“), weil das Auto-Layout keine
  Vorlagennamen kennt. Der Speicherstatus steht als Haken in der Kopfzeile.
- **Leistung:** Die Übersicht rendert `<BookPage>` nur für Doppelseiten nahe am Viewport
  (IntersectionObserver, 900 px Vorlauf) und hält feste Kartengrößen; Seiten sind per `memo` an
  ihre Objektidentität gebunden. Bilder kommen als Derivate in der zur Anzeige passenden Breite
  (dpr-abhängig, gerastet). 160 Seiten: Übersicht in ≈ 0,3 s bedienbar, 13 von 81 Doppelseiten
  gerendert (E2E).
- **Routing:** eigener kleiner History-Router (`apps/web/src/router.tsx`) statt einer neuen
  Abhängigkeit: `/`, `/new?trip=`, `/trips/:id`, `/books/:id[/pages/:pageId|/export|/cover|/backups]`.
- **Offen:** Cover-Ansicht (Phase 6, erledigt), Preflight-Liste (Phase 7), Karten im Editor (Phase 5);
  Textüberlauf zeigt der Export nur als Seitenliste; Bilder lassen sich nicht per Ziehen tauschen
  (Tippen: erst Bild, dann Platz).

### Notizen aus Phase 5

- **Karten:** reine Vektor-SVGs (Natural Earth), serverseitig in `apps/server/src/maps/` erzeugt und
  unter `books/<id>/assets/` abgelegt: Übersicht als Doppelseite (`karte-links/-rechts.svg`),
  Kapitelkarten (`kapitel-<key>.svg`), Ortsmarken (`ort-NNN.svg`). Route je Verkehrsmittel gestrichelt
  bzw. durchgezogen, Fotopins als runde Bildausschnitte, alles deckend. Stil „Papier“ mit Schummerung
  aus Natural Earth SR_HR (gemeinfrei), auf den Kartenausschnitt zugeschnitten und deckend mit dem
  Papierton verrechnet; „Flach“ ohne Schummerung. Keine OSM-Kacheln, keine Satellitenbilder (§11).
- **Quellenangabe:** „Karte: Natural Earth“ auf jeder Kartenseite; sie steht auch dann, wenn der
  Relief-Download fehlschlug (die Vektoren stammen ebenfalls von Natural Earth).
- **Optionen:** `applyBookOptions` setzt Vorspann und Kapitelseiten neu, ohne Eintragsseiten anzufassen;
  reine Darstellungsoptionen (`pageNumbers`, `dayHeader`, `mapPhotos`, `mapStyle`) ändern keine Seiten.
  Der Editor ruft vorher `POST /api/books/:id/maps` (Karten passend zu den Optionen) und hält in
  `mapsFor` fest, für welche Optionen die Karten gezeichnet sind; nach Undo/Redo werden sie
  nachgezogen. Der Export zeichnet die Karten vor dem Rendern immer neu. Kapitelkarten des jeweils
  anderen Kapitelmodus bleiben liegen, damit Undo sie wiederfindet.
- **Kapitel und Statistik als Einzelseiten:** Die Mockups 05/06 zeigen Doppelseiten; umgesetzt sind
  je eine rechte Seite mit randabfallendem Bild oben und dunklem Feld (Kapitel) bzw. eine
  Statistikseite. So bleibt die Seitenfolge der Einträge ungestört. Das Kapitelbild meidet das
  Hauptbild der folgenden Eintragsseite, kann aber weiter hinten als kleines Bild erneut auftauchen.
- **Statistik:** km je Tag aus `trip.stats.distanceByDayKm`; fehlt das (z. B. ohne `meta.json`),
  wird aus der Route geschätzt (Linienstücke dem nächstgelegenen Eintrag zugeordnet, sonst Luftlinie).
  Verkehrsmittel-Anteile nur, wenn die Route Verkehrsmittel kennt.
- **Flaggen:** `flag-icons` über `GET /api/flags/:code`; die handgezeichneten Flaggen bleiben als
  Rückfall für den Druck ohne Server.
- **Reisende:** Profilbild-Upload `POST /api/books/:id/assets?traveler=` (JPEG/PNG/WebP, ≤ 15 MB,
  Inhalt geprüft, als JPEG neu kodiert, EXIF entfernt). Ohne Bild zeigt die Seite Initialen.
- **Nicht umgesetzt:** Doppelseiten-Panorama (nach §11 verschoben), Satellitenkarte (§11).

### Notizen aus Phase 6

- **Maße:** `cover.dims` = Werte aus dem epubli-Coverrechner (Gesamtbreite, Gesamthöhe, Rücken,
  Beschnitt/Einschlag). Ohne sie rechnet `effectiveCoverDims` eine **Schätzung**: Einschlag 18 mm,
  Rücken = Seiten/2 × Blattstärke (90 g 0,10 / 150 g 0,16 / 170 g 0,18 / 250 g 0,27 mm) + 6 mm
  Pappe, gerundet auf 0,5 mm; Breite = 2 × Endformat + Rücken + 2 × Einschlag. Das sind
  Annahmen, nicht von epubli bestätigt. Die Vorschau zeigt sie mit Warnhinweis und „(Schätzung)“ in
  den Hilfslinien; der Cover-Export ist ohne eingetragene Werte gesperrt (UI und API 409).
- **Geometrie:** Rücken mittig in der Gesamtbreite, Rück- und Vorderseite je
  (Breite − Rücken − 2 × Einschlag)/2. Sicherheitsabstand `COVER_SAFE_MM` zu Falz/Kante.
  Barcode-Feld 50 × 35 mm (`barcodeZoneCoverMm` im Format-Preset) unten links in der Rückseite,
  um den Sicherheitsabstand eingerückt – **Annahme**, bitte mit der epubli-Vorlage abgleichen. Die Prüfung meldet jeden Text- und Bildinhalt in diesem Feld.
- **Vorschlag:** Vorderseite Titelbild (Trip-Titelbild, sonst erstes Querformat), Titel, Kicker
  mit Zeitraum, Reisende, optional fünf Miniaturen; Rücken mit Titel und Jahr ab `spineMinMm`
  (Standard 6 mm); Rückseite Karte (`cover-karte.svg`, Natural Earth wie Phase 5) oder Bild oder
  Fläche, darunter Kurztext und drei Kennzahlen rechts vom Barcode-Feld.
- **Export:** eigener Job `part: 'cover'`; Druckansicht `/print/<id>?view=cover` meldet in
  `data-print-cover` Barcode-Treffer, dpi des Titelbilds, Schätzung und Rückenüberlauf;
  `checkCoverPdf` ergänzt `checkPdf` (exakte Maße statt Format, genau eine Seite). dpi unter
  `dpiBad` ist ein Fehler, unter `dpiWarn` eine Warnung.
- **Abweichung:** Titel und Untertitel des Covers sind dieselben Felder wie auf der Titelseite
  (eine Quelle); der Rückentext folgt dem Titel, solange er nicht eigens geändert wurde.
- **Offen:** Rückenbreite gegen geänderte Seitenzahl prüfen (Preflight, Phase 7); echte
  epubli-Vorlage für Barcode-Lage; Kurztext ist leer, wenn der Trip keine Beschreibung hat.

### Notizen aus Phase 7

- **Druckprüfung:** `preflight()` (`packages/core/src/preflight.ts`) mit drei Stufen: Fehler
  (sperrt), Bestätigen (sperrt, bis einzeln als „in Ordnung“ markiert – Bild unter `dpiBad`,
  Textüberlauf, Titelbild unter `dpiBad`), Hinweis (sperrt nie). Befunde gelten je Teil (Innenteil
  bzw. Umschlag). Bestätigungen gelten nur für die Sitzung im Editor, nicht im `book.json`.
  Textüberlauf wird im Editor vorab gemessen (unsichtbar gesetzte Druckseiten). Tabelle im README.
- **Cover-Maße mit Bezug:** `cover.dims` merkt sich `pages` und `paper` beim Eintragen; weichen sie
  ab, ist das ein Fehler (UI und API 409). Ohne gemerkte Werte (alte Bücher) nur ein Hinweis.
- **Cover-Gestaltung (Feedback):** Vorderseite wie die Vorlage: Foto oben (62 % der Höhe),
  geschlossener Streifen aus zehn Miniaturen, darunter ein Band mit Titel und Reisenden. Das Band
  ist eine serverseitig gerechnete, gespiegelte, stark verwischte und abgedunkelte Fortsetzung des
  Titelfotos (`?overlay=blur-band`, sharp) – kein CSS-Filter, keine Transparenz. Kicker „Ein
  Reisebuch“ entfernt. Die Barcode-Zone ist im Druck nicht mehr weiß, sondern nur Sperrfläche; im
  Editor eine beschriftete Hilfslinie. Die Prüfung „Zone frei“ bleibt.
- **Titelbild-Vorschlag:** `rankFrontImages` bewertet Querformat/Beschnitt, dpi im Rahmen, Lage des
  Fokuspunkts und Helligkeit/Kontrast (vom Server gemessen, `luma`/`contrast` in den Bildmetadaten,
  Meta-Cache-Version 2). Das Trip-Titelbild hat einen Bonus und gewinnt bei der Kroatien-Reise.
  Streifenbilder: je Eintrag das geeignetste Bild (keine sehr dunklen/flauen), aufgefüllt auf zehn.
- **Behobene Mängel:** Kapitel nur ab drei Einträgen (`MIN_CHAPTER_ENTRIES`, kleinere Gruppen werden
  mit der Nachbargruppe zusammengelegt); Kapitel- und Schlussbild werden vorab reserviert und
  kommen im Innenteil nicht noch einmal vor, das Schlussbild stammt aus einem Eintrag mit mehreren
  Bildern; eingerückte kleine Einzelbilder werden im Auto-Layout bestraft; Undo-Toast im
  Seiteneditor oben statt über dem Seitenrand; mehrtägige Einträge „Mo 2. – Di 3. Juni 2025“;
  ohne Reisebeschreibung zeigt die Rückseite die Länder statt eines leeren Kurztexts; dpi-Warnung
  im Export nicht mehr doppelt; Hilfslinien-Beschriftungen im Cover überlappen nicht.
- **Lasttest:** synthetisch 60 Einträge/600 Bilder (`pnpm fixtures <dir> --entries=60
  --images=10`), 196 Seiten, Export kalt 15,5 s, Node + Chromium max. 1,86 GB (x86). Pi 5 nicht
  gemessen. Werte im README.
- **Abweichung „Fertig, wenn“:** 150+ Seiten wurden synthetisch (196 Seiten) per CLI und mit
  160 Seiten im Handy-E2E (Übersicht, Blättern) geprüft; ein echter Trip mit 150+ Seiten lag nicht
  vor (Kroatien: 36 Seiten, bis zum Download beider PDFs durchgespielt).
- **CI:** durchgesehen, nicht geändert. Vorschlag: `MAP_DOWNLOAD=0` im Testlauf, E2E nach dem
  Build mit installiertem Chromium (heute übersprungen).
- **Offen:** Einträge ohne Bilder teilen sich noch keine Seite (bräuchte eine Seite mit mehreren
  Einträgen im Schema und im Editor); schaltet man Kapitel nachträglich ein
  (`applyBookOptions`), bleiben Eintragsseiten stehen und das Kapitelbild kann dort noch einmal
  vorkommen (Neu generieren behebt es); Barcode-Lage weiter Annahme (epubli-Vorlage); Coverrechner-
  Werte der Kroatien-Probe sind die aus Phase 6, nicht neu bei epubli abgefragt; Pi-5-Messung.

### Notizen nach Phase 7 (Druckränder, Aufräumen für den Pi)
- **Weiße Ränder im Innenteil:** Der Steg von 12 mm am Bund rechter Seiten (wenn die linke Seite
  schon in den Bund lief) ist entfallen; Bildseiten laufen auf beiden Seiten in den Bund. Der
  Haarstrich rechts/unten kam aus Chromium (Seitenfläche auf ganze CSS-px gerastet, Clip aufs
  exakte mm-Maß); der Merger skaliert jetzt auf die tatsächlich bemalte Fläche. Prüfung:
  `pnpm --filter @tvb/server check-edges <pdf>` (braucht `pdftoppm`).
- **Cover:** Akzentlinie über Rückseite und Rücken entfernt. Bildstreifen wie in der Vorlage nur
  auf der sichtbaren Vorderseite (Falz bis Beschnittkante): zehn gleich große Quadrate auf weißem
  Grund, links und rechts je 3 mm Rand, dazwischen 1 mm Fuge (bei 205 mm Deckelbreite, Bildband
  skaliert mit); der weiße Grund endet an der Beschnittkante, im Einschlag läuft das Band hoch. Im Editor zeigen die gestrichelten
  Beschnitt- und Falzlinien samt Beschriftung „Einschlag“ links und rechts, was sichtbar bleibt.
- **Mockups entfernt:** `design/mockups/` (Phase 2b, samt `pnpm mockups:*` und Paket
  `@tvb/mockups`) ist aus dem Repo genommen; die Seitenkomponenten sind längst die Referenz.
  Der Stand bleibt in der Git-Historie (bis Commit `f1ad3aa`).
