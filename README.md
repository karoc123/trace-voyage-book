# TraceVoyage Book

Mobiler Fotobuch-Editor, der aus einem TraceVoyage-Data-Repo einen Buchvorschlag erzeugt, ihn am
Handy anpassbar macht und druckfertige PDFs für epubli liefert. Plan, Entscheidungen und Phasen:
[`PLAN.md`](PLAN.md). Arbeitsregeln für Agents: [`CLAUDE.md`](CLAUDE.md).

**Stand: Phase 0 (Gerüst).** Der Server liefert eine leere SPA und `GET /api/health` aus.

## Aufbau

```
packages/core     Typen, Format-Presets, Layout-Logik (reines TS, kein DOM)
packages/render   React-Seitenkomponenten in echten mm (Editor und Druck)
apps/web          Editor-SPA (React + Vite)
apps/server       Fastify: SPA ausliefern, später Data-Repo, Medien, Bücher, Export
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

| Befehl           | Zweck                                                        |
| ---------------- | ------------------------------------------------------------ |
| `pnpm lint`      | ESLint (0 Warnungen) und Prettier-Prüfung                    |
| `pnpm format`    | Prettier schreibt                                            |
| `pnpm typecheck` | `tsc` (strict) in allen Paketen                              |
| `pnpm test`      | vitest (alle Pakete)                                         |
| `pnpm build`     | SPA (`apps/web/dist`) und Server-Bundle (`apps/server/dist`) |
| `pnpm start`     | gebauten Server starten                                      |
| `pnpm fixtures`  | synthetisches Data-Repo erzeugen (`pnpm fixtures <ziel>`)    |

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
  (amd64/arm64, ohne Push).
