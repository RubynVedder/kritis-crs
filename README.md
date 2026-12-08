# KRITIS-CRS – Cascade & Resilience Simulator

Offline-Web-App (React + TypeScript + Vite + Tailwind + React Flow), die KRITIS-Abhängigkeiten über Zeit simuliert, Kaskadenausfälle berechnet und den minimalen Notbetriebs-Kern samt Lastabwurf, Single Points of Failure (SPOF) und Handbetriebs-Schritten ermittelt. Keine Cloud, kein Backend.

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # Engine-Tests (Vitest)
npm run build    # statischer Build in dist/
```

## Aufbau
- `src/types/kritis.ts` – Datenmodell
- `src/data/waterworksScenario.ts` – Wasserwerk (16 Knoten) + 3 Presets
- `src/engine/cascadeEngine.ts` – zeitdiskrete Simulation (5-min-Schritte, 8/24/72 h)
- `src/engine/emergencyCoreSolver.ts` – Notbetriebs-Kern, Lastabwurf, SPOF, Handbetrieb
- `src/components/` – Graph, Knotenkarten, Analyse-Panel (Chronik / Kern / Editor)

## Modellannahmen (Abweichungen von der Ursprungs-Spezifikation)
- **Zwei Zustandsebenen:** Basisstatus (vom Nutzer) und berechneter Status inkl. `buffering` und `shed` (abgeworfen).
- **Toleranz pro Abhängigkeit:** `toleranceMinutes` an der Kante überschreibt den Knoten-Puffer (z. B. SCADA fällt bei USV-Verlust sofort, bei DNS-Ausfall erst nach 120 min Ticket-Cache).
- **Quorum am Zielknoten** (`quorums`) hat Vorrang vor `quorumRequired` an der Kante.
- **Notstrom-Schiene explizit:** Nur Verbraucher mit Kante vom Diesel belasten ihn, gezählt wird `emergencyPowerDrawKw`.
- **Diesel-Verbrauch mit Leerlaufanteil 30 %:** Laufzeit = Volllast-Laufzeit / (0,3 + 0,7 · Last/Kapazität). Die lineare Formel der Spezifikation wäre physikalisch zu optimistisch.
- **Überlast ist verriegelt:** Ein überlastetes Aggregat bleibt aus (kein Hin-und-Her-Kippen) – bis zu einem Bedieneingriff (Lastabwurf/Handbetrieb) oder Nachtanken.
- **Zyklen** (DNS ↔ VPN) werden per Fixpunkt-Iteration (max. 20) ab dem Vorschritt-Zustand aufgelöst. Ein komplett ausgefallener Ring startet nicht von selbst neu (Schwarzstart-Problem).
- **Zeitachsen-Ereignisse:** Ausfall, Wiederherstellung, Lastabwurf, Handbetrieb, Nachtanken zu beliebiger Minute.
- **Handbetrieb:** Ein Knoten im Handbetrieb ignoriert IT/OT- und externe Abhängigkeiten, Strom und Prozess bleiben Pflicht.
- **Solver:** Kern-Varianten (Quorum-Kombinationen) werden per Vorwärts-Simulation bewertet. Lastabwurf wird gierig auf das Nötige reduziert, empfohlen wird nur bei ≥ 15 min Gewinn.
- Puffer füllen sich bei Rückkehr der Versorgung sofort wieder auf (Vereinfachung).

Trainings- und Analysewerkzeug mit Beispielwerten – keine zertifizierte Risikoanalyse.

Ideen, Konzeptionen und Umsetzungen in Zusammenarbeit mit Richel Vedder.
