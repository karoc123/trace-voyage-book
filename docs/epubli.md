# Vom Data-Repo zum epubli-Upload

Zurück zur [README](../README.md).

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

## Checkliste für den Upload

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
