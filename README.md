# OT30 Basaltemperatur – Version 1

Private Mobile-Web-App für das Beurer OT30. Entwickelt für iPhone + Web-Bluetooth-Browser (z. B. Bluefy).

## Was Version 1 kann

- versucht beim Start ein bereits freigegebenes OT30 automatisch wiederzuverbinden
- einmaliger Fallback-Button `OT30 verbinden` für die erste Gerätefreigabe
- hört auf BLE-Service `FFF0`, Characteristic `FFF1` (Indicate)
- dekodiert 13-Byte-OT30-Messpakete inkl. Temperatur und Zeitstempel
- übernimmt alle eintreffenden gespeicherten Messungen und ignoriert Dubletten
- speichert alle Daten lokal im Browser
- Zyklustag: Zyklusstart manuell setzen, danach automatische Fortzählung
- Monatsdiagramm mit engem, einstellbarem Temperaturbereich
- Detailanzeige beim Antippen eines Datenpunkts
- Messungen manuell hinzufügen, bearbeiten und löschen
- vollständiges JSON-Backup + Import
- CSV-Export + Import
- hellgrünes iPhone-optimiertes Layout

## Bekannte BLE-Struktur

- Service: `0000fff0-0000-1000-8000-00805f9b34fb`
- Messdaten: `0000fff1-0000-1000-8000-00805f9b34fb`
- FFF1 Property: `INDICATE`

Beispielpaket:

`06-32-0E-00-FE-EA-07-09-09-05-16-32-06`

wird dekodiert zu:

- 36,34 °C
- 09.09.2026
- 05:22:50

## Auf GitHub Pages veröffentlichen

1. Kostenlosen GitHub-Account öffnen.
2. Neues **öffentliches** Repository erstellen, z. B. `ot30-app`.
3. Alle Dateien aus diesem Ordner in das Repository hochladen.
4. Repository → `Settings` → `Pages`.
5. `Deploy from a branch` wählen.
6. Branch `main`, Ordner `/ (root)` auswählen und speichern.
7. Nach kurzer Zeit zeigt GitHub die HTTPS-Adresse der Seite.
8. Diese Adresse auf dem iPhone in Bluefy öffnen.

## Erster Test auf dem iPhone

1. OT30 einschalten.
2. Website in Bluefy öffnen.
3. Beim ersten Mal `OT30 verbinden` antippen und das OT30 auswählen.
4. Sobald `OT30 verbunden` angezeigt wird, am Thermometer den normalen Speicher-/Uploadvorgang auslösen.
5. Die Messwerte sollten automatisch eintreffen.

## Falls keine Messwerte eintreffen

Dann fehlt sehr wahrscheinlich noch der genaue Trigger, mit dem Ovy den Datendump auslöst. In diesem Fall muss noch ermittelt werden, ob neben `FFF1 startNotifications()` ein Write auf `FFF3` oder `FFF4` nötig ist. Die restliche App kann unverändert bleiben.

## Datenschutz

Die Messdaten werden ausschließlich in `localStorage` des verwendeten Browsers gespeichert. Es gibt in Version 1 keinen Server-Upload von Temperatur- oder Zyklusdaten.
