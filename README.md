# TraceVoyage Book

Mobiler Fotobuch-Editor, der aus einem TraceVoyage-Data-Repo einen Buchvorschlag erzeugt, ihn am
Handy anpassbar macht und druckfertige PDFs für epubli liefert. Plan, Entscheidungen und Phasen:
[`PLAN.md`](PLAN.md). Arbeitsregeln für Agents: [`CLAUDE.md`](CLAUDE.md).

**Stand: Phase 7 (Preflight, Bildband, Feinschliff) – alle Phasen aus PLAN.md umgesetzt.** Der
Server liest das Data-Repo, liefert Bildderivate und speichert Buchprojekte. `POST /api/books`
erzeugt einen vollständigen Buchvorschlag (Titel, Reisende, Reise in Zahlen, Karte, Tagesseiten mit
Bildmosaiken, Schluss). Der Editor unter `/` ist für das Handy gebaut (390 × 844, Touch): Buch
anlegen, Übersicht mit Durchsicht, Seiteneditor mit Layout-Alternativen, Bildtausch und Ausschnitt,
Undo/Redo, Autosave, Karten, Statistik und Kapitel, Cover-Editor, Druckprüfung (Preflight) und
Export bis zum Download von Innenteil- und Umschlag-PDF – im Quadrat 20,5 cm wie im Bildband
30 × 29,4 cm. Export über die Druck-Route `/print/<bookId>` mit Playwright/Chromium, zusammengefügt
mit pdf-lib und automatisch geprüft. Die Design-Mockups aus Phase 2b liegen unter
[`design/mockups/`](design/mockups/README.md).

## Vom Data-Repo zum epubli-Upload

1. **Daten aktualisieren:** Im TraceVoyage-Data-Repo den Trip importieren bzw. `git pull`. Der
   Container liest das Repo nur (`/data:ro`). Ändern sich Einträge nach dem Anlegen des Buchs,
   meldet die Druckprüfung „Reisedaten geändert“; unter „Sicherungen“ lässt sich neu generieren.
2. **Buch anlegen:** Editor öffnen (`http://<pi>:8080`), Trip wählen, Format (Quadrat oder
   Bildband) und Papier wählen, „Buch anlegen“. Der Vorschlag ist sofort druckbar.
3. **Durchsehen:** In der Übersicht Eintrag für Eintrag prüfen (Haken „geprüft“), Layouts, Bilder,
   Ausschnitte und Texte anpassen.
4. **Seitenzahl festlegen:** Die Seitenzahl des Innenteils muss feststehen (≥ 36, durch 4 teilbar),
   bevor die Umschlagmaße geholt werden – der Rücken hängt davon ab.
5. **Coverrechner:** Im [epubli-Coverrechner](https://www.epubli.com/buch-veroeffentlichen/cover-rechner)
   Format, Bindung (Hardcover), Papier und genau diese Seitenzahl wählen. Gesamtbreite,
   Gesamthöhe, Rücken und Beschnitt/Einschlag im Editor unter „Cover → Maße aus dem
   Coverrechner“ eintragen. Der Editor merkt sich Seitenzahl und Papier dazu; ändern die sich
   später, sperrt die Druckprüfung den Cover-Export, bis neue Werte eingetragen sind.
6. **Cover gestalten:** Titelbild (beste Vorschläge zuerst), Ausschnitt, Bildstreifen, Rückseite.
   Die Barcode-Zone ist im Editor als Hilfslinie markiert und muss frei von Text und Bildern sein.
7. **Druckprüfung:** Unter „Export“ listet die Druckprüfung alle Befunde mit „Ansehen“-Sprung.
   Fehler sperren den Export, „Bestätigen“-Befunde (z. B. Bild unter der dpi-Schwelle,
   Textüberlauf) lassen sich einzeln als „in Ordnung“ markieren, Hinweise sperren nie.
8. **Exportieren:** „PDF erzeugen“ (Innenteil) und „Cover-PDF erzeugen“; beide herunterladen.
   Die automatische PDF-Prüfung muss grün sein.
9. **Hochladen:** bei epubli Innenteil und Umschlag als getrennte Dateien hochladen, siehe
   Checkliste.

### Checkliste für den epubli-Upload

- [ ] Innenteil: Seitenzahl ≥ 36 und durch 4 teilbar; Seitengröße 211 × 211 mm (Quadrat) bzw.
      306 × 300 mm (Bildband), also Endformat + 3 mm Beschnitt rundum.
- [ ] Umschlag: genau die Maße aus dem Coverrechner – für **diese** Seitenzahl und **dieses** Papier
      (der Editor zeigt „Maße aus dem Coverrechner“ ohne Warnung).
- [ ] PDF-Prüfung beider Dateien grün (`innenteil.pruefung.json`, `cover.pruefung.json`): Schriften
      eingebettet, keine Transparenz, Größe < 250 MB.
- [ ] Druckprüfung ohne Fehler; alle „Bestätigen“-Befunde bewusst angesehen (dpi, Textüberlauf).
- [ ] Doppelseiten (Karte, Panorama) liegen links/rechts zusammen, nichts Wichtiges im Bundsteg.
- [ ] Barcode-Feld auf der Rückseite frei (wird von epubli bedruckt).
- [ ] Kontaktbogen (`kontaktbogen.png`) einmal komplett angesehen: Reihenfolge, Leerseiten, Bildwahl.
- [ ] Rückentext lesbar (erst ab ca. 6 mm Rücken gesetzt).
- [ ] Bei epubli: Format, Hardcover, Papier und Farbe passend zu Buch und Coverrechner gewählt; die
      Vorschau von epubli auf Warnungen geprüft.

## Aufbau

```
packages/core     Typen, Format-Presets, Layout-Logik (reines TS, kein DOM)
packages/render   React-Seitenkomponenten in echten mm (Editor und Druck)
apps/web          Editor-SPA (React + Vite)
apps/server       Fastify: SPA, Data-Repo, Medien, Bücher, Emoji, PDF-Export
fixtures          Generator für synthetische Data-Repos (Ausgabe nach fixtures/data, nicht im Git)
books             Buchprojekte (Volume, nicht im Git)
```

Interne Pakete (`@tvb/*`) exportieren direkt ihre TypeScript-Quellen. Vite und vitest übersetzen sie
mit, der Server wird mit esbuild zu `apps/server/dist/main.js` gebündelt (npm-Abhängigkeiten bleiben
extern).

## Voraussetzungen

- Node.js ≥ 22.12 (entwickelt mit 24), pnpm 10 (`corepack enable` oder `npm i -g pnpm@10`)
- Für den Betrieb: Docker mit Compose

## Entwicklung

```sh
pnpm install
pnpm fixtures          # synthetischen Trip nach fixtures/data erzeugen
pnpm dev               # Server (Port 8080, tsx watch) + Vite-Dev-Server mit /api-Proxy
```

Ohne gesetzte Variablen nutzt der Server `fixtures/data` als Data-Repo, `books/` für Bücher und
`.cache/` als Cache (siehe `.env.example`).

| Befehl               | Zweck                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------- |
| `pnpm lint`          | ESLint (0 Warnungen) und Prettier-Prüfung                                                     |
| `pnpm format`        | Prettier schreibt                                                                             |
| `pnpm typecheck`     | `tsc` (strict) in allen Paketen                                                               |
| `pnpm test`          | vitest (alle Pakete)                                                                          |
| `pnpm build`         | SPA (`apps/web/dist`) und Server-Bundle (`apps/server/dist`)                                  |
| `pnpm start`         | gebauten Server starten                                                                       |
| `pnpm fixtures`      | synthetisches Data-Repo erzeugen (`pnpm fixtures <ziel>`)                                     |
| `pnpm demo-book`     | Demo-Buch `durchstich40` anlegen (`[tripId] [bookId]`)                                        |
| `pnpm auto-book`     | Auto-Layout-Buch anlegen (`<tripId> [bookId] [--no-map] [--chapters=country\|week] [--flat]`) |
| `pnpm export`        | Innenteil-PDF und Kontaktbogen (`<bookId> [--no-contact-sheet]`); `--cover`: nur Umschlag     |
| `pnpm contact-sheet` | nur Kontaktbogen `books/<bookId>/exports/kontaktbogen.png`                                    |

`export` und `contact-sheet` brauchen einen Build der SPA (`pnpm build`) und Chromium:
`pnpm --filter @tvb/server exec playwright install chromium` (landet im Nutzer-Cache). Sie starten
intern einen Server auf `127.0.0.1` mit zufälligem Port. Durchstich:

```sh
pnpm fixtures && pnpm build && pnpm demo-book && pnpm export durchstich40
# -> books/durchstich40/exports/innenteil.pdf, innenteil.pruefung.json, kontaktbogen.png
```

Robustheitsprüfung gegen ein beliebiges Data-Repo (nur lesend, gibt nur Zahlen und Warnungsarten
aus): `pnpm --filter @tvb/server scan-data <DATA_DIR> [CACHE_DIR] [--derivatives]`.

## API

| Endpunkt                                               | Zweck                                                                                              |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `GET /api/health`                                      | Status, Data-Repo lesbar, `BOOKS_DIR` beschreibbar                                                 |
| `GET /api/trips`                                       | Trips (neueste zuerst) mit Zeitraum, Zahlen, Titelbild                                             |
| `GET /api/trips/:tripId`                               | Trip mit Einträgen, Textblöcken, Medien, Route, Warnungen                                          |
| `GET /api/media/:tripId/:entryId/:name?w=&overlay=`    | Bild eines Eintrags; ohne `w` das Original                                                         |
| `GET /api/media/:tripId/:name?w=&overlay=`             | Bild auf Trip-Ebene (Titelbild)                                                                    |
| `GET/POST /api/books`                                  | Bücher listen / aus `{ tripId, formatId? … }` mit Vorschlag anlegen                                |
| `POST /api/books/:id/regenerate`                       | neu generieren (sichert vorher, verwirft alle Anpassungen)                                         |
| `POST /api/books/:id/entries/:entryId/layout`          | EntryState-Änderung anwenden und nur diesen Eintrag neu setzen                                     |
| `GET /api/books/:id/pages/:pageId/alternatives`        | Rangliste alternativer Mosaike einer Bildseite                                                     |
| `POST /api/books/:id/pages/:pageId/alternatives/:rank` | Alternative übernehmen (Seite wird `manual`)                                                       |
| `GET /api/books/:id/assets/:file`                      | Buch-Assets (Karten-SVG, Profilbilder)                                                             |
| `POST /api/books/:id/assets?traveler=`                 | Profilbild hochladen (JPEG/PNG/WebP, ≤ 15 MB), liefert `{ file }`                                  |
| `POST /api/books/:id/maps`                             | Karten für `{ options }` neu zeichnen, liefert den Layout-Kontext                                  |
| `GET /api/flags/:code`                                 | Landesflagge (ISO-3166-1 alpha-2) aus flag-icons                                                   |
| `GET/PUT/DELETE /api/books/:id`                        | ganzes `book.json`; DELETE verschiebt nach `.trash/`                                               |
| `GET /api/books/:id/layout-context`                    | Layout-Optionen (Assets, Textmaße) für Neusatz im Browser                                          |
| `GET/POST /api/books/:id/backups`                      | Sicherungen listen / anlegen (die letzten zehn)                                                    |
| `POST /api/books/:id/backups/:file/restore`            | Sicherung wiederherstellen                                                                         |
| `GET /api/emoji/:hex.png?bg=`                          | Emoji als deckendes PNG (z. B. `2600-fe0f.png`)                                                    |
| `POST /api/books/:id/export`                           | Export-Job (`{ part?: 'interior'\|'cover', contactSheet? }`), 202                                  |
| `GET /api/jobs/:id`                                    | Job-Status, Fortschritt, Ergebnis der PDF-Prüfung                                                  |
| `GET /api/books/:id/exports/:file`                     | `innenteil.pdf`, `innenteil.pruefung.json`, `kontaktbogen.png`, `cover.pdf`, `cover.pruefung.json` |
| `GET /print/:bookId?from=&to=[&view=sheet\|cover]`     | Druckansicht (SPA) in echten mm; `sheet` Kontaktbogen, `cover` Bogen                               |

Derivate werden auf feste Breiten (160–2560 px) aufgerundet, als JPEG unter `CACHE_DIR/derivatives/`
abgelegt und mit ETag ausgeliefert. `IMAGE_CONCURRENCY` (Standard 2) begrenzt gleichzeitige
Bildjobs. `?print=1` liefert für den Druck JPEG-Originale unverändert und andere Formate als JPEG
in voller Breite. Einzelheiten und Entscheidungen: PLAN.md, Abschnitt 12, „Notizen aus Phase 1“
und „Notizen aus Phase 2“.

`GET /api/books/:id` liefert ein `ETag`; `PUT` mit `If-Match` antwortet bei einer fremden
Zwischenänderung mit `409 { code: 'conflict', etag }`, mit `Prefer: return=minimal` sonst mit 204.
Schreibzugriffe je Buch laufen nacheinander.

### Editor (Phase 4)

`apps/web/src/editor/`: Zustand in einem zustand-Store mit immer-Patches als Undo-Verlauf
(`store.ts`, `history.ts`), alle Änderungen als Befehle (`commands.ts`), Autosave mit
Konfliktschutz (`autosave.ts`), Ansichten `StartView`, `Overview`, `PageEditor`, `ExportView`,
`BackupsView`. Seiten werden mit derselben `<BookPage>` wie im Druck gezeigt und per
`transform: scale()` verkleinert (`PageView.tsx`). Einträge werden nach Änderungen im Browser neu
gesetzt (`relayoutEntry`, etwa 1 ms je Eintrag).

E2E am Handy-Viewport: `pnpm test` führt `apps/server/src/e2e/editor.e2e.test.ts` mit aus
(braucht `pnpm build` und Chromium, sonst übersprungen). Mit
`TVB_SCREENSHOTS=<ordner> pnpm exec vitest run apps/server/src/e2e` entstehen Screenshots der
Ansichten.

### Auto-Layout und Editor-Schnittstelle (Phase 3)

Der Vorschlag ist deterministisch und entsteht in `@tvb/core` (PLAN.md §5, Notizen in §12). Der
Editor (Phase 4) arbeitet entweder über die Endpunkte oben oder direkt mit den Core-Funktionen:

- `layoutBook(book, trip, { assets, measure })` – ganzes Buch setzen; `regenerateBook(…)` setzt
  vorher Einträge, Medien und Seiten zurück.
- `relayoutEntry(book, trip, entryId, opts)` – nach Änderung an `book.entries[entryId]`
  (`included`, `weight`, `heroMedia`, `excludedMedia`, Texte) nur diesen Eintrag neu setzen;
  Füllseiten werden angepasst, andere Seiten behalten ihre IDs.
- `pageAlternatives(book, trip, pageId, { limit })` → `PageAlternative[]` (`rank`, `score`,
  `frames`, `worstDpi`); `applyAlternative(book, pageId, alt)` übernimmt eine davon.
- Body von `…/entries/:entryId/layout` ist ein Teil-`EntryState`, z. B.
  `{ "weight": "generous", "heroMedia": "IMG_1.jpg", "excludedMedia": ["IMG_7.jpg"] }`.

Profilbilder für die Reisende-Seite: `trips/<id>/travelers/<name-kürzel>.jpg` im Data-Repo.
`MAP_DOWNLOAD=0` verhindert das Laden von Natural Earth (dann ohne Karte, falls nicht im Cache).

## Cover (Phase 6)

Der Umschlag ist ein Bogen Rückseite | Rücken | Vorderseite mit Einschlag rundum
(`packages/core/src/cover.ts`, `packages/render/src/CoverSheet.tsx`, Editor `CoverView.tsx`).
Maßgeblich sind die vier Werte aus dem
[epubli-Coverrechner](https://www.epubli.com/buch-veroeffentlichen/cover-rechner) (Gesamtbreite,
Gesamthöhe, Rücken, Beschnitt/Einschlag), einzutragen unter „Cover“. Bis dahin zeigt die Vorschau
eine deutlich als **Schätzung** markierte Annahme (Einschlag 18 mm, Rücken = Blattzahl ×
Blattstärke + 6 mm) und der Cover-Export ist gesperrt (API 409). `pnpm export <bookId> --cover`
bzw. `POST /api/books/:id/export { part: 'cover' }` schreibt `cover.pdf` (eine Seite, exakt die
eingetragenen Maße, TrimBox = Bogen ohne Einschlag) und `cover.pruefung.json` (Maße, Seitenzahl,
Transparenz, Schriften, Barcode-Feld frei, dpi des Titelbilds). Die Rückseitenkarte liegt als
`books/<id>/assets/cover-karte.svg`.

## Druckprüfung (Phase 7)

`preflight()` in `packages/core/src/preflight.ts` sammelt die Befunde, der Editor zeigt sie unter
„Export“ mit Sprung zur Stelle (Seite + Bildrahmen, Cover, Übersicht, Sicherungen).

| Stufe      | Wirkung                               | Befunde                                                                                                                                                                                                                                                           |
| ---------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fehler     | sperrt den Export                     | Seitenzahl < 36 oder nicht durch 4 teilbar · Bild fehlt in den Reisedaten · unbekanntes Layout · Karten-/Panorama-Doppelseite auseinandergerissen · Umschlagmaße nur geschätzt · Umschlagmaße passen nicht mehr zu Seitenzahl/Papier · Inhalt in der Barcode-Zone |
| Bestätigen | sperrt, bis als „in Ordnung“ markiert | Bild unter `dpiBad` · Textüberlauf (vorab gemessen) · Titelbild unter `dpiBad`                                                                                                                                                                                    |
| Hinweis    | sperrt nie                            | Bild unter `dpiWarn` · Titelbild unter `dpiWarn` · kein Titelbild · Maße ohne gemerkte Seitenzahl · ungeprüfte Einträge · Reisedaten geändert (`dataHash`)                                                                                                        |

Fehler am Umschlag sperren nur den Cover-Export, Fehler im Innenteil nur den Innenteil. Der
Textüberlauf wird im Editor gemessen, indem die Seiten unsichtbar mit Druck-CSS gesetzt werden
(Bilder als Platzhalter). Die API sperrt den Cover-Export zusätzlich (409), wenn die Maße zu einer
anderen Seitenzahl oder einem anderen Papier gehören.

## Bildband (Phase 7)

Bildband 300 × 294 mm (PDF-Seite 306 × 300 mm), nur 250 g, 36–444 Seiten. Auto-Layout, Editor,
Druckprüfung, Export und Cover laufen wie beim Quadrat (E2E-Test „spielt den Bildband durch“).
Folge fürs Bildmaterial: Bei 30 cm Seitenbreite braucht ein randabfallendes Bild ca. 1 800 px Breite
für 150 dpi (`dpiWarn`) und 1 200 px für 100 dpi (`dpiBad`); Handyfotos (4 000 px) reichen,
Exporte aus FindPenguins (1 440 px) liegen randabfallend bei ca. 120 dpi. Das Auto-Layout setzt
Einzelbilder nur randabfallend, solange die Auflösung reicht; sonst kleinere Rahmen. Was
darunter bleibt, meldet die Druckprüfung als Hinweis bzw. zum Bestätigen.

## Lasttest (Phase 7)

Synthetisch, 60 Einträge mit je 10 Bildern (600 Bilder, 810–1 440 px, 19 MB):

```sh
pnpm fixtures /tmp/last --entries=60 --images=10
cd apps/server
DATA_DIR=/tmp/last BOOKS_DIR=/tmp/last-books CACHE_DIR=/tmp/last-cache MAP_DOWNLOAD=0 \
  pnpm auto-book 2025-alpen-adria-fiktiv lasttest
DATA_DIR=/tmp/last BOOKS_DIR=/tmp/last-books CACHE_DIR=/tmp/last-cache pnpm export lasttest
```

Gemessen auf x86 (12 Kerne, 30 GB, Linux), Quadrat, 196 Seiten, PDF 19,6 MB:

| Schritt                                        | Dauer                          | Speicher                                   |
| ---------------------------------------------- | ------------------------------ | ------------------------------------------ |
| Auto-Layout (`auto-book`, inkl. Bildmetadaten) | 18 s                           | 0,38 GB RSS                                |
| Export, Cache kalt                             | 15,5 s (22 s mit Prozessstart) | Node 0,49 GB, Node + Chromium max. 1,86 GB |
| Export, Cache warm                             | 5,8 s                          | Node 0,39 GB, Node + Chromium max. 1,7 GB  |

**Raspberry Pi 5: nicht gemessen.** Erwartung: deutlich langsamer (Faktor 3–5), Speicherspitze
ähnlich – auf dem Pi 5 mit 4 GB knapp, mit 8 GB unkritisch. Echte Fotos (3–6 MB je Bild) machen
vor allem das erste Erzeugen der Derivate teurer; die Testbilder sind klein.

## Druck und Export (Phase 2)

- **Formate** (`packages/core/src/formats.ts`): Quadrat 205×205 mm (PDF-Seite 211×211 mm,
  598,11 pt) und Bildband 300×294 mm (PDF-Seite 306×300 mm), je 3 mm Beschnitt.
- **Render:** `<BookPage page book format mode />` in `packages/render`, alle Maße in mm. Die
  Druck-Route setzt `@page { size: …mm; margin: 0 }`. Figtree kommt lokal aus `@fontsource/figtree`
  (kein CDN).
- **Export:** Blöcke zu 20 Seiten mit `page.pdf({ preferCSSPageSize: true, printBackground: true })`,
  Zusammenfügen mit pdf-lib (Seitengröße exakt, TrimBox gesetzt), danach automatische Prüfung
  (Seitengröße, Seitenzahl ≥ 36 und durch 4 teilbar, Schriften eingebettet, keine Transparenz,
  < 250 MB). Der Innenteil ist eine eigene Datei, der Umschlag ebenfalls (siehe unten).
- **Emoji** werden serverseitig mit sharp aus der Systemschrift „Noto Color Emoji“ als deckendes
  PNG gerendert, weil Chromium Farb-Emoji mit Transparenz ins PDF schreibt. Die Schrift ist im
  Playwright-Image enthalten; lokal das Paket `fonts-noto-color-emoji` installieren oder
  `EMOJI_FONT_FILE` auf eine Schriftdatei setzen.
- **Lint:** Die ESLint-Regel `tvb/no-print-transparency` (`packages/render/eslint/`) verbietet
  `opacity`, `rgba()`, `transparent`, Schatten, Filter, Blend-Modi und Masken im Druck-Code.
- **Messwerte** (40 Seiten, x86): Export ca. 1 s, Node und Chromium zusammen ca. 1,2 GB RSS. Auf
  dem Raspberry Pi 5 noch nicht gemessen.

## Betrieb mit Docker Compose

```sh
cp .env.example .env   # TRACEVOYAGE_DATA auf den absoluten Pfad des Data-Repos setzen
docker compose up -d --build
curl http://localhost:8080/api/health
```

Zum Ausprobieren ohne echte Daten:

```sh
pnpm fixtures
TRACEVOYAGE_DATA=./fixtures/data docker compose up -d --build
```

- Das Data-Repo wird read-only nach `/data` gemountet, `./books` nach `/books`, der Cache liegt im
  Volume `cache`.
- Basis-Image ist das offizielle Playwright-Image (`mcr.microsoft.com/playwright:v<version>-noble`,
  amd64 und arm64), damit Chromium für den PDF-Export bereitsteht. Für den Raspberry Pi 5 direkt auf
  dem Pi bauen oder per `docker buildx build --platform linux/arm64` (braucht QEMU/binfmt).
- Der Container läuft als root (Standard des Playwright-Images). Dateien in `./books` gehören daher
  root. Für den LAN-Betrieb ohne Login (PLAN.md Abschnitt 1) ausreichend.
- `/api/health` meldet, ob das Data-Repo lesbar und `BOOKS_DIR` beschreibbar ist.

### Raspberry Pi 5

```sh
# auf dem Pi (64-bit Raspberry Pi OS, Docker mit Compose-Plugin)
git clone <repo> trace-voyage-book && cd trace-voyage-book
cp .env.example .env            # TRACEVOYAGE_DATA=/home/pi/TraceVoyage-data (absolut)
docker compose up -d --build    # baut nativ arm64, beim ersten Mal ca. 10–20 min
docker compose logs -f book     # bis "Server listening"
curl http://localhost:8080/api/health
```

- Aufruf im LAN: `http://<pi-hostname>:8080` am Handy. Kein Login – nur im eigenen Netz betreiben.
- Updates: `git pull && docker compose up -d --build`. Bücher liegen in `./books` (sichern!),
  der Cache im Volume `cache` kann jederzeit weg (`docker compose down -v` löscht ihn).
- `IMAGE_CONCURRENCY` (Standard 2) begrenzt parallele Bildjobs; bei 4 GB RAM auf 1 setzen.
- Daten aktualisieren: im Data-Repo `git pull`; der Container sieht Änderungen sofort.
- Karten: Natural Earth wird beim ersten Kartenlauf in den Cache geladen (braucht Netz); ohne Netz
  `MAP_DOWNLOAD=0` setzen, dann entfallen die Karten.

## Synthetische Fixtures

`fixtures/src/trip.ts` beschreibt eine frei erfundene Reise (Orte, Personen, Texte erfunden; Länder
und Koordinaten real): 12 Einträge mit 0–25 Bildern in Deutschland, Österreich, Slowenien und
Kroatien, dazu ein Entwurf (`draft = true`), ein mehrtägiger Eintrag, ein Eintrag ohne Koordinaten,
ein Video-Platzhalter in `media.json`, PNG/WebP-Bilder, Markdown-Sonderfälle (Link, Liste,
Zwischenüberschrift, Bild und HTML im Text) und ein sehr langer Text. Bilder sind Farbflächen mit
Nummer `EE-BB` (Eintrag-Bild) und einem Kreis als „Motiv“, in 810×1440, 1440×810 und 1080×1440 px,
ohne Alphakanal. Der Generator ist deterministisch und überschreibt nur Verzeichnisse mit der
Markierung `.tvb-fixture`.

## Entscheidungen in Phase 0

- **Fixture-Daten nicht im Git:** Der Plan nennt unter `fixtures/` „Beispiel-Trip + Generator“. Um
  Binärdateien im Repo zu vermeiden, wird nur der Generator versioniert; `pnpm fixtures` erzeugt den
  Trip reproduzierbar. Tests erzeugen ihn in ein temporäres Verzeichnis.
- **Zusätzlicher Entwurfs-Eintrag:** Neben den 12 geforderten Einträgen gibt es einen 13. mit
  `draft = true`, damit Phase 1 das Überspringen testen kann.
- **TypeScript 6.0 statt 7:** typescript-eslint unterstützt derzeit nur TypeScript < 6.1.
- **Server-Bundle mit esbuild, Dev mit tsx:** Workspace-Pakete liefern TS-Quellen; in Produktion
  läuft reines JavaScript.
- **CI** (`.github/workflows/ci.yml`): Lint, Typen, Tests, Build sowie ein Multi-Arch-Image-Build
  (amd64/arm64, ohne Push). Durchgesehen in Phase 7, unverändert. Vorschlag für später (nicht
  umgesetzt): `MAP_DOWNLOAD=0` für `pnpm test` setzen, nach `pnpm build` Chromium installieren
  (`pnpm exec playwright install --with-deps chromium`) und die E2E-Tests laufen lassen – heute
  werden sie in CI übersprungen, weil die SPA beim Testlauf noch nicht gebaut ist.
