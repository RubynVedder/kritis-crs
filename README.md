# KRITIS-CRS by Rubyn AI

🇬🇧 [English version](README.en.md)

**Cascade & Resilience Simulator**: ein lokaler Kaskaden- und Notbetriebs-Simulator für kritische Infrastrukturen. Er zeigt, wie Ausfälle bei Strom, IT/OT oder Technik sich über Abhängigkeiten fortpflanzen, wann die Kernleistung verloren geht und welche Maßnahmen sie retten. Läuft vollständig offline im Browser, ohne Cloud, Backend oder Datenbank.

![KRITIS-CRS – Blackout-Szenario mit Notbetriebs-Analyse](docs/screenshot.png)

🌐 **Direkt im Browser ausprobieren (ohne Installation):** https://rubynvedder.github.io/kritis-crs/

⬇️ **Download (fertige Version als ZIP):** https://github.com/RubynVedder/kritis-crs/releases/latest – entpacken und den Ordner auf einen beliebigen Webserver legen, z. B. `npx serve kritis-crs`

🎬 **Video (4 min):** https://youtu.be/FTMqEMX0QwE

## Welches Problem es löst

Kritische Infrastruktur fällt selten auf einen Schlag aus, sondern in Ketten. Puffer, USV und Notstrom verdecken Abhängigkeiten oft stundenlang: Ein Ausfall „nur der IT“ wird erst sichtbar, wenn der Hochbehälter leer ist. KRITIS-CRS macht diese Ketten nachvollziehbar und rechnet Notfallmaßnahmen in Minuten Zeitgewinn um.

## Funktionen

| Bereich | Inhalt |
|---|---|
| **Abhängigkeits-Graph** | Knoten nach Bereich (Energie, IT/OT, Prozess, Extern, Kernleistung), harte und weiche Abhängigkeiten, Redundanzgruppen (z. B. „1 von 2 Pumpen“). Ebenen Strom / Steuerung / Prozess einzeln ein- und ausblendbar. |
| **Zeitdiskrete Simulation** | t+0 bis 8 h (wahlweise 24 h / 72 h) in 5-Minuten-Schritten. Puffer, Toleranzzeiten, USV, Diesel mit lastabhängigem Verbrauch und Überlast-Abschaltung. Zyklen (z. B. DNS ↔ VPN) werden iterativ aufgelöst; ohne stabilen Zustand erscheint eine Warnung. |
| **Kaskaden-Chronik** | Jeder Zustandswechsel mit Zeitpunkt, direkter Ursache und Grundursache. |
| **Notbetriebs-Kern & SPOF** | Kleinster gefundener überlebensfähiger Kern (Suche begrenzt, siehe Grenzen), Single Points of Failure, empfohlener Lastabwurf und Handbetriebs-Schritte – mit Vorher/Nachher-Überlebenszeit. Ein Klick wendet die Empfehlung in der Simulation an. |
| **Reset / Rollback** | „Zurücksetzen“ stellt den Ausgangszustand vollständig wieder her (Störungen, Ereignisse, Lastabwurf, Zeit, Ansicht). |
| **Export / Import** | Szenarien als JSON speichern und laden, automatische Sicherung im Browser (`localStorage`). |
| **Editor** | Knoten, Kanten, Parameter und Zeitachsen-Ereignisse (Ausfall, Wiederkehr, Nachtanken …) live bearbeiten. |

Mitgeliefert sind zwei Beispielmodelle (oben links umschaltbar):

- **Kommunales Wasserwerk** (16 Knoten) mit drei Szenarien: schleichender IT-Ausfall, Blackout mit Notstrom-Überlast, Kombistörung Cyber + Strom.
- **Kühlkette unter Fernangriff** (11 Knoten), nach dem Muster der Angriffe auf Supermarkt- und Pharma-Kühlung im Herbst 2026: Kälteregler offen im Internet, nachts erzwungener Abtau-Modus. Szenarien: ohne Schutz (Kühlkette nach 60 min verloren), gleicher Angriff mit **lokaler Sicherheitsgrenze** (Abtau-Befehl blockiert, Kühlkette hält – schützt nicht gegen einen Angriff, der die Kühlung abschaltet), Alarm und Handbetrieb nach 40 min. Neue Bausteine: *manipulierter Fernbefehl* und *lokale Sicherheitsgrenze (Interlock)*. Den passenden kostenlosen Prüf-Check für Betriebe gibt es als [Kühl-Check](https://github.com/RubynVedder/kuehl-check).

## Installation & Start

Voraussetzung: [Node.js](https://nodejs.org) 20 oder neuer.

```bash
npm install
npm run dev      # startet unter http://localhost:5173
```

Weitere Befehle:

```bash
npm test         # Tests der Simulations-Engine (Vitest)
npm run build    # statischer Build in dist/ – läuft ohne Server-Logik
```

## Aufbau

```
src/types/kritis.ts               Datenmodell
src/data/waterworksScenario.ts    Beispiel-Wasserwerk + Szenarien, Modell-Liste
src/data/coldChainScenario.ts     Kühlkette unter Fernangriff
src/engine/cascadeEngine.ts       Simulation (unabhängig von der Oberfläche testbar)
src/engine/emergencyCoreSolver.ts Notbetriebs-Kern, Lastabwurf, SPOF, Handbetrieb
src/components/                   Graph, Knotenkarten, Analyse-Bereich
```

## Grenzen des Modells (offen benannt)

- **Deterministisch, ohne Wahrscheinlichkeiten:** Jede Komponente funktioniert oder fällt aus – kein Startversagen des Diesels, keine Ausfallraten, keine Bandbreiten. Das Ergebnis ist *ein* Ablauf unter den eingegebenen Annahmen, keine Risikoaussage.
- **Vereinfachte Physik:** Diesel-Verbrauch linear mit 30 % Leerlaufanteil, Puffer leeren sich linear, keine Hydraulik, keine Temperaturverläufe, keine Spannungs-/Frequenzeffekte. Anlaufströme werden nicht modelliert.
- **5-Minuten-Raster:** Ereignisse und Kipppunkte werden auf 5 Minuten gerundet.
- **Rückkopplungen (Zyklen):** werden pro Zeitschritt iterativ aufgelöst. Findet die Rechnung nach 20 Durchläufen keinen stabilen Zustand, zeigt die Analyse eine Warnung – das Ergebnis dieses Zeitschritts ist dann unsicher. Überlast-Abschaltungen werden erst auf dem stabilen Zustand geprüft.
- **Notbetriebs-Kern:** Der Solver sucht kleinste Knotenmengen, bricht aber bei 64 Kandidaten-Mengen ab. Bei großen Graphen ist „minimal“ deshalb nicht garantiert. Lastabwurf und Handbetrieb werden nach einfachen Regeln (kleinste Last zuerst, geringste Tiefe zuerst) vorgeschlagen, nicht optimiert.
- **Menschen und Zeit:** Reaktionszeiten, Personalverfügbarkeit, Anfahrt und Reparaturdauer stecken nur in den Ereignissen, die Sie selbst setzen.
- **Beispielwerte:** Alle Zahlen in den mitgelieferten Modellen sind plausibel gewählt, nicht gemessen.

## Hinweis / Disclaimer

KRITIS-CRS ist ein **Simulations- und Anschauungswerkzeug mit Beispielwerten**. Es ersetzt **keine Leitwarte**, keine Betriebsführung und **keine offizielle Sicherheits-, Risiko- oder Notfallprüfung** (z. B. nach KRITIS-Vorgaben oder NIS2). Ergebnisse hängen vollständig von den eingegebenen Annahmen ab und sind vor einer Verwendung fachlich zu prüfen. Das mitgelieferte Wasserwerk ist fiktiv und enthält keine Daten realer Anlagen.

## Lizenz

Frei nutzbar als Open Source unter der [MIT-Lizenz](LICENSE).

---

Ideen, Konzeptionen und Umsetzungen in Zusammenarbeit mit Richel Vedder.
