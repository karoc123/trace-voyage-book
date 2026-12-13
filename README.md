# TraceVoyage Book

Fotobuch-Editor für [TraceVoyage](https://github.com/karoc123/trace-voyage)-Reisen. Aus einem
Data-Repo entsteht automatisch ein Buchvorschlag, den man am Handy anpasst und als druckfertige
PDFs für [epubli](https://www.epubli.com) exportiert.

## Features

- Automatischer Buchvorschlag: Übersichtskarte, Kapitel, Tagesseiten mit Bild-Mosaiken
- Editor fürs Handy: Layouts tauschen, Bilder und Ausschnitte wählen, Texte bearbeiten, Undo
- Formate Quadrat 20,5 × 20,5 cm und Bildband 30 × 29,4 cm (Hardcover)
- Export von Innenteil und Umschlag als getrennte PDFs, mit Druckprüfung vor dem Export
- Karten aus Natural Earth, läuft komplett lokal

## Schnellstart

Voraussetzung: Docker mit Compose und ein ausgechecktes TraceVoyage-Data-Repo.

```sh
git clone https://github.com/karoc123/trace-voyage-book.git
cd trace-voyage-book
cp .env.example .env    # TRACEVOYAGE_DATA auf den Pfad zum Data-Repo setzen
docker compose up -d --build
```

Danach läuft der Editor unter `http://<host>:8080`.

> Es gibt keinen Login und kein HTTPS. Nur im eigenen Netz betreiben.

## Konfiguration

Einstellungen in `.env`:

| Variable            | Standard | Beschreibung                                                      |
| ------------------- | -------- | ----------------------------------------------------------------- |
| `TRACEVOYAGE_DATA`  | –        | Pfad zum Data-Repo (Pflicht, wird nur gelesen)                    |
| `TVB_PORT`          | `8080`   | Port des Editors                                                  |
| `IMAGE_CONCURRENCY` | `2`      | gleichzeitige Bildjobs, bei wenig RAM `1`                         |
| `MAP_DOWNLOAD`      | `1`      | Kartendaten beim ersten Bedarf laden (ca. 50 MB), `0` für offline |

Bücher liegen in `./books`, der Bild- und Kartencache im Docker-Volume `cache`.

## Update

```sh
git pull
docker compose up -d --build
```

## Benutzung

Trip wählen, Format wählen, Buch anlegen, anpassen, exportieren und bei epubli hochladen.
Den genauen Ablauf mit Coverrechner und Upload-Checkliste beschreibt
[`docs/epubli.md`](docs/epubli.md).

## Entwicklung

Node.js ≥ 22.12 und pnpm 10:

```sh
pnpm install
pnpm fixtures   # synthetisches Data-Repo nach fixtures/data
pnpm dev
pnpm test
```

Aufbau, Skripte und API: [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

## Lizenz

WTFPL mit AI-Disclaimer, siehe [`LICENSE`](LICENSE).
