# Programme im Detail

Ausführliche Beschreibung für Nutzer: `README.md`.

## Glyph (Text) – fertig
Eigenes Dateiformat `.glyph` (ZIP mit fflate). TipTap-Editor, Suchen und Ersetzen, Bilder,
Drucken und PDF, Versionen, Autosave und Wiederherstellung. Moduswahl beim ersten Start.
Eigene Tests in `apps/glyph/test` (Speichern/Laden gegen Glyphs Editor-Schema, Modi, Tastenkürzel).
Start-Animation im schnellen Tempo (etwa 3 Sekunden).

## Pixel (Malen) – fertig
Eigenes Format `.pixel`, Export PNG/JPG. Pinsel, Radierer, Füllen, Formen, Text, Pipette,
Zuschneiden, Ebenen (Experte/Pro), mind. 50 Schritte Rückgängig, Autosave alle 30 s.
Eigene Start-Szene (`start/pixelScene.ts`) über die BootAnimation.

## Relay (Mail und Kalender) – fertig
IONOS und Gmail (App-Passwort). Passwörter nur über Electron safeStorage. HTML-Mails gesäubert
(dompurify), externe Bilder erst auf Knopfdruck, Link-Warnung, Rückfrage ab 10 Empfängern,
kein endgültiges Löschen. Kalender mit Serien und .ics-Import. Logik in `packages/mail-core`,
damit Radar später darauf aufbauen kann. Tests mit lokalem Test-Mailserver.

## Cortex (Notizen) – fertig
Notizen als `.md` im Notizordner (Standard `Dokumente\Cortex`), Bilder in `attachments`,
Papierkorb 30 Tage (`.papierkorb`). Suche, Anheften, Ordner, Schlagwörter, `[[Verknüpfungen]]`,
Schnellnotiz (Strg+Umschalt+Leertaste), Export PDF/Markdown. Erkennt Änderungen von außen.
Nutzt `packages/editor` und `packages/notes-core`.

## Radar (Akquise) – fertig
Suche über Google Places (eigener Schlüssel des Nutzers), Website-Prüfung auf Mailadressen,
Firmenliste mit Status und Notiz, Sperrliste (Adresse oder ganze Domain mit @), Versand über
den eigenen Mailserver mit Pausen (Standard 90–240 s) und Tageslimit (Standard 20). Firmen
aus fremden Branchen werden beim Suchen ausgelassen. Vorlagen: Zimmerei mit und ohne Website.
Passwörter und Schlüssel nur verschlüsselt im Schlüsselspeicher von Windows.
Antworten erkennen: Jede Mail merkt sich ihre Message-ID. „Antworten prüfen“ liest nur die Kopfzeilen
neuer Mails im Posteingang (IMAP, gleiche Anmeldung wie beim Versand) und setzt Firmen auf „Antwort da“
oder bei Rückläufern auf „Nicht zustellbar“. Von Hand gesetzte Status bleiben unberührt.
Brief-Export: ausgewählte Firmen als ein PDF, ein Brief pro Seite (DIN 5008 Form B, Fensterkuvert),
mit Absender-Anschrift aus den Einstellungen und Hinweis zur Herkunft der Anschrift.
Erst nach rechtlicher Prüfung verkaufen (UWG, DSGVO).

## Ledger (Rechnungen und Angebote) – fertig
Kunden, Angebote und Rechnungen mit Positionen, MwSt. 0/7/19 %, PDF über den Druck des Fensters.
Feste Regeln: Nur Entwürfe lassen sich ändern oder löschen. Ausstellen vergibt eine lückenlose
Nummer (RE-2026-0001, AN-2026-0001) und friert das Dokument ein. Ausgestellte Dokumente werden
nur storniert, nie gelöscht. Anschrift und Firmendaten werden beim Ausstellen gespeichert.
Kleinunternehmer (§ 19 UStG) ist eine Einstellung mit dem nötigen Hinweis.
Zahlungen: Zahlungseingänge (auch Teilzahlungen) werden neben der eingefrorenen Rechnung gespeichert;
Stand offen/teilweise/bezahlt/überfällig, Filter „Offene Posten“ mit Summe. Zahlungsziel einstellbar
(Standard 14 Tage), steht ab jetzt als „Bitte überweisen Sie … bis zum …“ auf neuen Rechnungen.
Mahnungen (Experte): Zahlungserinnerung (kostenlos), 1. und 2. Mahnung mit neuer Frist von 7 Tagen und
einstellbarer Gebühr (Standard 0 €), jeweils als PDF.
DATEV (Experte): Export „EXTF Buchungsstapel“ (Version 700) für einen Zeitraum, eine Buchung pro Rechnung
und Steuersatz (Debitor an Erlöskonto, brutto), Stornos als Gegenbuchung; SKR03/SKR04, Konten einstellbar,
Datei in Windows-1252. Die erste Datei vom Steuerberater prüfen lassen.
Vor dem Verkauf rechtlich prüfen lassen (Steuerberater).

## Prism (Folien) – fertig
Folien mit Titel und Text (Titelfolie oder Inhaltsfolie), Aufzählung mit "- ", Folien kopieren, verschieben, löschen.
Vorführen im Vollbild mit Pfeiltasten, Leertaste oder Klick. PDF: eine Folie pro Seite.
Dateien mit der Endung .prism (JSON, Version 2; Version 1 lässt sich weiter öffnen). Eine Sicherungskopie
wird während des Bearbeitens gespeichert; nach einem Absturz wird sie beim Start angeboten.
Designs für die ganze Präsentation (Dulidan Nacht, Hell, Papier, Ozean, Wald), eigene Farbe pro Folie
(Schriftfarbe automatisch mit genug Kontrast), ein Bild pro Folie (rechts oder groß, mit Bildbeschreibung,
in der Datei gespeichert, große Fotos auf 1920 px verkleinert), Übergänge Ohne/Überblenden/Schieben
(aus bei „Bewegung reduzieren“). PDF im Querformat, eine Folie pro Seite, ohne Rand.

## Grid (Tabellen) – fertig
Ordner `apps/grid`. Tabellen mit mehreren Blättern; Dateien mit der Endung .grid (JSON, Version 1).
Rechenwerk selbst geschrieben (`apps/grid/src/main/engine`): deutsche Formeln mit Semikolon
(`=RUNDEN(A1;2)`), englische Namen gehen auch. Über 40 Funktionen (SUMME, MITTELWERT, WENN, SUMMEWENN,
ZÄHLENWENN, SVERWEIS, WVERWEIS, RUNDEN, DATUM, HEUTE, VERKETTEN …), Bezüge mit $, andere Blätter
(`Tabelle2!A1`), Fehlerwerte #DIV/0!, #WERT!, #BEZUG!, #NAME?, #NV, #ZAHL!, Zirkelbezüge (#ZIRKEL!).
Eingabe erkennt Euro („12,50 €“), Prozent („19 %“) und Datum („24.12.2026“).
Zeilen/Spalten einfügen und löschen passt Formeln an; Kopieren, Ausfüllen (Strg+D) und Sortieren
verschieben relative Bezüge; Umbenennen eines Blattes ändert die Formeln mit.
Excel (.xlsx) öffnen und speichern (Werte, Formeln, Fett/Kursiv, Ausrichtung, Zahlenformate,
Hintergrund, Spaltenbreiten; keine Diagramme oder Makros), CSV öffnen und speichern (Semikolon,
UTF-8; Formeln aus fremden CSV werden als Text gelesen, Texte mit = + - @ beim Export geschützt).
PDF vom aktuellen Blatt (Hoch- oder Querformat). Sicherungskopie nach Absturz, Rückgängig (100 Schritte).
Basis: große Zellen, nur Summe, Fett, Euro, Speichern, PDF. Experte/Pro: alles.
Noch nicht: Diagramme, Zellen verbinden, Rahmenlinien, bedingte Formatierung.

## Vertex (Vektorgrafik) – fertig
Ordner `apps/vertex`. Eine Seite (Zeichenfläche) mit Formen; Dateien mit der Endung .vertex
(JSON, Version 1). Kern selbst geschrieben: `src/main/drawing.ts` (Formen, Ändern, Ausrichten,
Reihenfolge, Freihand-Linien vereinfachen, Dateiformat mit Prüfung beim Öffnen) und `src/main/svg.ts`
(eine Beschreibung für Bildschirm, SVG-Datei, PNG und PDF, damit alles gleich aussieht).
Formen: Rechteck (runde Ecken), Kreis/Ellipse, Linie (Pfeilspitze), Vieleck, Stern, Text (mehrzeilig,
vier Schriften, fett/kursiv, Ausrichtung), Stift (Freihand, geglättet), Bild (PNG/JPG/GIF/WebP, in der
Datei gespeichert, große Fotos auf 2400 px verkleinert; Bilder aus dem Internet werden beim Öffnen
abgelehnt). Füllung, Rand, Randbreite, Deckkraft, Drehen, Position/Größe als Zahl.
Auswählen, Verschieben (mit Einrasten an Seitenmitte und -rand), Größe ändern an 8 Griffen
(Umschalt: Seitenverhältnis), Linienenden ziehen, Rahmen aufziehen, Strg+A/C/X/V/D, Ebenen-Liste
(ausblenden, sperren). Volle Tastatur: Tab wählt die nächste Form, Pfeile verschieben, Buchstaben
wählen Werkzeuge.
Ausgabe: PDF in genau der Seitengröße (z. B. 85 × 55 mm), PNG (scharf, mind. 2000 px), SVG mit
eingebetteten Schriften. Sicherungskopie nach Absturz, Rückgängig (100 Schritte).
Basis: große Knöpfe mit Text, die wichtigsten Formen, Farben, PDF und PNG. Experte/Pro: alles.
Noch nicht: Pfade Punkt für Punkt bearbeiten (Bézier), Gruppen, Verläufe, Text entlang einer Linie,
SVG-Dateien öffnen.

## Später
- **April:** KI im Pro-Modus. Bisher nur Platzhalter-Seitenleiste in Glyph, Pixel, Relay, Cortex.
