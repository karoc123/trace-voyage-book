# TraceVoyage Book

Mobiler Fotobuch-Editor, der aus einem TraceVoyage-Data-Repo druckfertige PDFs für epubli erzeugt.
Maßgeblich ist `PLAN.md`: Entscheidungen, Architektur, Phasen und Abnahmekriterien stehen dort.

## Arbeitsweise

- Vor jeder Arbeit die betreffende Phase in `PLAN.md` lesen. Entscheidungen aus Abschnitt 1 nicht
  eigenmächtig ändern, sondern nachfragen.
- Commits direkt auf `main`, mindestens einer je Phase, nur mit grünem Lint, Typcheck und Tests.
  Kein Force-Push.
- Nach Änderungen an Layout-Algorithmus oder Seitenkomponenten den Kontaktbogen rendern und
  ansehen; nach Druckänderungen `pnpm --filter @tvb/server check-edges <pdf>` laufen lassen.

## Leitplanken

- Keine Secrets in Code, Commits, Logs oder Ausgaben.
- Tests und Fixtures nur mit synthetischen Daten. Keine echten Reisefotos oder -texte im Repo.
- Neue Abhängigkeit: Lizenz und Herkunft in der Commit-Nachricht nennen, Tabelle in `PLAN.md`
  Abschnitt 9 ergänzen.
- Das Data-Repo wird nur gelesen, nie verändert.
- Druck-CSS ohne Transparenz (`PLAN.md` Abschnitt 3.2).
- Die App läuft ohne HTTPS: kein Service Worker, kein `crypto.randomUUID()`, keine Clipboard-API.
