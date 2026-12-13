# TraceVoyage Book

Fotobuch-Editor fürs Handy: Aus einem TraceVoyage-Data-Repo entsteht ein fertiger Buchvorschlag,
den man am Handy durchsieht und anpasst. Am Ende stehen zwei druckfertige PDFs für epubli –
Innenteil und Umschlag – im Format Quadrat 20,5 × 20,5 cm oder Bildband 30 × 29,4 cm (Hardcover).

Die Anwendung läuft als ein Docker-Container im eigenen Netz, gedacht für einen Raspberry Pi 5.
Sie hat **keinen Login** und läuft ohne HTTPS: nur im eigenen LAN betreiben, nie ins Internet
freigeben.

## Hardware

| Teil     | Empfehlung                                                                                               |
| -------- | -------------------------------------------------------------------------------------------------------- |
| Rechner  | Raspberry Pi 5 mit **8 GB** RAM (4 GB geht, dann `IMAGE_CONCURRENCY=1`); andere arm64/x86-Rechner ebenso |
| Speicher | SSD (USB oder NVMe) oder gute microSD, **mind. 32 GB**, besser 64 GB                                     |
| Netzteil | offizielles 27-W-Netzteil, Kühlung (aktiver Kühler) – der PDF-Export lastet alle Kerne aus               |
| Netz     | LAN oder WLAN; Internet nur für Installation, Updates und den einmaligen Karten-Download                 |

Platzbedarf: Docker-Image ca. 4 GB (Chromium für den PDF-Export ist enthalten), beim Bauen
zusätzlich einige GB Build-Cache. Dazu das Data-Repo (die Fotos), der Bild-Cache (wächst mit
den Büchern, typisch einige hundert MB je Reise) und je Buch die exportierten PDFs (20–300 MB).

Speicher im Betrieb: Der Export eines Buchs braucht kurzzeitig bis ca. 2 GB (Node + Chromium),
im Leerlauf ca. 150 MB.

## Betriebssystem und Docker

1. **Raspberry Pi OS Lite (64-bit)** mit dem Raspberry Pi Imager aufspielen. Im Imager Hostname
   (z. B. `fotobuch`), Benutzer und SSH einrichten. 64-bit ist Pflicht (Image nur für arm64/amd64).
2. Per SSH anmelden und das System aktualisieren:

   ```sh
   sudo apt update && sudo apt full-upgrade -y && sudo apt install -y git
   ```

3. **Docker mit Compose-Plugin** nach der offiziellen Anleitung installieren
   (<https://docs.docker.com/engine/install/debian/>) und den eigenen Benutzer in die Gruppe
   `docker` aufnehmen, danach neu anmelden:

   ```sh
   sudo usermod -aG docker $USER
   docker compose version   # prüft, ob das Compose-Plugin da ist
   ```

## Data-Repo bereitstellen

Das Buch liest die Reisen aus einem TraceVoyage-Data-Repo (Ordner `trips/<trip-id>/` mit Einträgen
und Fotos). Das Repo wird nur gelesen, nie verändert. Es muss auf dem Pi liegen, z. B.:

```sh
git clone <url-des-data-repos> /home/pi/TraceVoyage-data
```

Neue Reisen kommen per `git pull` im Data-Repo dazu; der Container sieht Änderungen sofort.

## Installation

```sh
git clone <url-dieses-repos> /home/pi/trace-voyage-book
cd /home/pi/trace-voyage-book
cp .env.example .env
nano .env                       # TRACEVOYAGE_DATA auf den absoluten Pfad des Data-Repos setzen
docker compose up -d --build    # baut das Image auf dem Pi (arm64), beim ersten Mal ca. 10–20 min
docker compose logs -f book     # warten bis „Server listening“, dann Strg+C
curl http://localhost:8080/api/health
```

`/api/health` antwortet mit `"status":"ok"`, wenn das Data-Repo lesbar und der Bücher-Ordner
beschreibbar ist.

### Einstellungen in `.env`

| Variable            | Standard    | Bedeutung                                                                         |
| ------------------- | ----------- | --------------------------------------------------------------------------------- |
| `TRACEVOYAGE_DATA`  | – (Pflicht) | absoluter Pfad zum Data-Repo auf dem Host, wird read-only nach `/data` gemountet  |
| `TVB_PORT`          | `8080`      | Port auf dem Host                                                                 |
| `IMAGE_CONCURRENCY` | `2`         | gleichzeitige Bildjobs; bei 4 GB RAM `1`                                          |
| `MAP_DOWNLOAD`      | `1`         | Kartendaten (Natural Earth) beim ersten Bedarf herunterladen; `0` = nie (offline) |

Weitere Variablen (`PORT`, `DATA_DIR`, `BOOKS_DIR`, `CACHE_DIR`) gelten nur für den Betrieb ohne
Docker; im Container sind sie fest gesetzt.

## Aufruf

Am Handy im selben Netz: **`http://<hostname>:8080`**, z. B. `http://fotobuch.local:8080` (oder
die IP-Adresse des Pi). Der Editor ist für das Handy gebaut, funktioniert aber auch am Rechner.
Tipp: im Handy-Browser „Zum Startbildschirm hinzufügen“.

## Updates

```sh
cd /home/pi/trace-voyage-book
git pull
docker compose up -d --build
docker image prune -f           # alte Images aufräumen
```

Bücher und Cache bleiben dabei erhalten.

## Bücher und Sicherung

- Jedes Buch ist ein Ordner unter `./books/<buch-id>/` im Repo-Verzeichnis: `book.json` (alle
  Anpassungen), `assets/` (Karten, Profilbilder), `backups/` (die letzten zehn Stände, im Editor
  unter „Sicherungen“) und `exports/` (PDFs, Prüfberichte, Kontaktbogen).
- **Sichern:** den Ordner `./books` regelmäßig kopieren, z. B.
  `rsync -a /home/pi/trace-voyage-book/books/ <ziel>/books/`. Mehr ist nicht nötig: Fotos liegen im
  Data-Repo, der Cache lässt sich jederzeit neu erzeugen.
- Gelöschte Bücher landen in `./books/.trash/`.
- Die Dateien in `./books` gehören `root` (der Container läuft als root); zum Löschen oder
  Verschieben `sudo` verwenden.
- Der Cache (verkleinerte Bilder, Kartendaten) liegt im Docker-Volume `cache`.
  `docker compose down -v` löscht ihn; er wird bei Bedarf neu aufgebaut (Karten brauchen dann
  wieder Netz).

## Logs und Status

```sh
docker compose ps               # läuft der Container, ist er „healthy“?
docker compose logs -f book     # Logs live
docker compose restart book     # Neustart
docker compose down             # stoppen (Bücher und Cache bleiben)
```

Der Container startet nach einem Neustart des Pi von selbst (`restart: unless-stopped`).

## Karten

Übersichtskarte, Tageskarten und die Karte auf der Rückseite zeichnet der Server aus Natural Earth
(gemeinfrei). Beim ersten Kartenlauf lädt er die Daten einmalig in den Cache: Vektoren (wenige MB)
und die Schummerung (ca. 44 MB). Dafür braucht der Pi einmal Internet. Ohne Netz
`MAP_DOWNLOAD=0` setzen: Ohne Schummerung zeichnet die Karte nur Flächen, ohne Vektoren entfallen
die Karten.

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

**Wichtig:** Die Coverrechner-Werte erst eintragen, wenn die Seitenzahl feststeht, und erst dann
das Cover exportieren. Ändert sich danach die Seitenzahl oder das Papier, neue Werte holen.

## Checkliste für den epubli-Upload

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

## Fehlerbehebung

- **`/api/health` meldet Data-Repo nicht lesbar:** `TRACEVOYAGE_DATA` in `.env` prüfen (absoluter
  Pfad, Ordner `trips/` darin), dann `docker compose up -d`.
- **Export bricht ab oder dauert sehr lange:** `docker compose logs book` ansehen; bei 4 GB RAM
  `IMAGE_CONCURRENCY=1` setzen und andere Dienste auf dem Pi stoppen.
- **Keine Karten:** Der Pi hatte beim ersten Kartenlauf kein Netz oder `MAP_DOWNLOAD=0` ist
  gesetzt. Netz herstellen, `MAP_DOWNLOAD` entfernen, im Editor Karten neu zeichnen.
- **Handy erreicht den Editor nicht:** gleicher Netz-/WLAN-Bereich? Firewall auf dem Pi? Mit der
  IP-Adresse statt des Hostnamens versuchen.

## Entwicklung

Lokal ohne Docker (Node.js ≥ 22.12, pnpm 10):

```sh
pnpm install
pnpm fixtures   # synthetisches Data-Repo nach fixtures/data
pnpm dev        # Server auf Port 8080 + Vite-Dev-Server
```

Aufbau, Befehle, API, Tests und technische Notizen: [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).
Plan und Entscheidungen: [`PLAN.md`](PLAN.md), Arbeitsregeln für Agents: [`CLAUDE.md`](CLAUDE.md).
