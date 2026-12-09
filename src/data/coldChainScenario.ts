// Modell 2: Kühlkette unter Fernangriff (Pharma-Kühllager / Lebensmittelmarkt)
// Angriffsmuster: Kältesteuerungen mit Webserver direkt im Internet, Standard-Login,
// nachts per Fernzugriff in den Abtau-Modus geschaltet – Kühlung aus, Heizstäbe an.
import type { KritisEdge, KritisNode, Scenario, ScenarioEvent } from '../types/kritis';

const node = (n: Partial<KritisNode> & Pick<KritisNode, 'id' | 'name' | 'sector'>): KritisNode => ({
  isCoreService: false,
  status: 'online',
  bufferMinutes: 0,
  powerDrawKw: 0,
  emergencyPowerDrawKw: 0,
  manualFallbackPossible: false,
  ...n,
});

const ctrlNote = (raum: string) =>
  `Regler ${raum} am Schaltschrank auf „Lokal/Hand“, Netzwerkkabel ziehen, Abtauung beenden, Sollwert 5 °C lokal setzen. Danach Standard-Passwort ändern und Webserver vom Internet trennen.`;

const nodes: KritisNode[] = [
  // Energie
  node({ id: 'grid', name: 'Netz-Einspeisung', sector: 'energy', providesCapacityKw: 250 }),
  node({ id: 'ups', name: 'USV Netzwerk & Alarm', sector: 'energy', bufferMinutes: 60, powerDrawKw: 2, emergencyPowerDrawKw: 2, description: 'Hält Router und Temperatur-Alarmierung 60 min' }),
  // IT / OT
  node({
    id: 'router', name: 'Internet-Router (Portfreigabe)', sector: 'it_ot', powerDrawKw: 1, emergencyPowerDrawKw: 1, internetExposed: true,
    description: 'Portweiterleitung auf die Webserver der Kälteregler – „für die Fernwartung“',
  }),
  node({
    id: 'ctrl_a', name: 'Kälteregler Kühlraum A', sector: 'it_ot', powerDrawKw: 1, emergencyPowerDrawKw: 1, internetExposed: true,
    manipulationEffect: 'Abtau-Modus erzwungen – Kühlung aus, Heizstäbe an',
    manualFallbackPossible: true, manualFallbackNote: ctrlNote('A'),
    description: 'Webserver öffentlich erreichbar, Standard-Login (admin / Datum)',
  }),
  node({
    id: 'ctrl_b', name: 'Kälteregler Kühlraum B', sector: 'it_ot', powerDrawKw: 1, emergencyPowerDrawKw: 1, internetExposed: true,
    manipulationEffect: 'Abtau-Modus erzwungen – Kühlung aus, Heizstäbe an',
    manualFallbackPossible: true, manualFallbackNote: ctrlNote('B'),
    description: 'Webserver öffentlich erreichbar, Standard-Login (admin / Datum)',
  }),
  node({
    id: 'alarm', name: 'Temperatur-Alarmierung (SMS / Rufbereitschaft)', sector: 'it_ot', powerDrawKw: 0.5, emergencyPowerDrawKw: 0.5,
    description: 'Unabhängiger Fühler, meldet > 8 °C an die Rufbereitschaft',
  }),
  // Extern
  node({ id: 'service', name: 'Kälte-Servicefirma (Fernwartung)', sector: 'external' }),
  // Prozess
  node({ id: 'compressor', name: 'Verdichter-Verbund', sector: 'water', powerDrawKw: 60, emergencyPowerDrawKw: 60 }),
  node({ id: 'room_a', name: 'Kühlraum A (Arzneimittel 2–8 °C)', sector: 'water', bufferMinutes: 60, description: 'Thermische Trägheit: ca. 60 min bis > 8 °C bei aktivem Heizen' }),
  node({ id: 'room_b', name: 'Kühlraum B (Blutprodukte / Plasma)', sector: 'water', bufferMinutes: 90, description: 'Ca. 90 min bis Grenzwert – größere Masse, bessere Dämmung' }),
  // Kern
  node({ id: 'cold_chain', name: 'Kühlkette lückenlos (GDP-konform)', sector: 'core_service', isCoreService: true, description: 'Verloren, sobald ein Raum den Grenzwert reißt: Ware muss gesperrt/vernichtet werden' }),
];

let eid = 0;
const edge = (source: string, target: string, label: string, extra: Partial<KritisEdge> = {}): KritisEdge => ({
  id: `c${++eid}`, source, target, label, dependencyType: 'hard', ...extra,
});

const edges: KritisEdge[] = [
  edge('grid', 'ups', 'Strom', { kind: 'power' }),
  edge('grid', 'compressor', 'Strom', { kind: 'power' }),
  edge('grid', 'ctrl_a', 'Strom', { kind: 'power' }),
  edge('grid', 'ctrl_b', 'Strom', { kind: 'power' }),
  edge('ups', 'router', 'USV-Strom', { kind: 'power' }),
  edge('ups', 'alarm', 'USV-Strom', { kind: 'power' }),
  edge('service', 'router', 'Fernwartungszugang', { dependencyType: 'soft', kind: 'supply' }),
  edge('router', 'ctrl_a', 'Fernzugriff Webserver', { dependencyType: 'soft', kind: 'control' }),
  edge('router', 'ctrl_b', 'Fernzugriff Webserver', { dependencyType: 'soft', kind: 'control' }),
  edge('ctrl_a', 'room_a', 'Kühl-Sollwert / Betriebsart', { kind: 'control' }),
  edge('ctrl_b', 'room_b', 'Kühl-Sollwert / Betriebsart', { kind: 'control' }),
  edge('compressor', 'room_a', 'Kälteleistung', { kind: 'process' }),
  edge('compressor', 'room_b', 'Kälteleistung', { kind: 'process' }),
  edge('room_a', 'cold_chain', 'Temperatur im Grenzwert', { kind: 'process' }),
  edge('room_b', 'cold_chain', 'Temperatur im Grenzwert', { kind: 'process' }),
  edge('alarm', 'cold_chain', 'Temperatur-Nachweis', { dependencyType: 'soft', kind: 'control' }),
];

export function createColdChainScenario(): Scenario {
  return structuredClone({
    name: 'Kühlkette unter Fernangriff',
    description: 'Referenzmodell mit 11 Knoten, t+0 = 02:00 Uhr nachts. Werte sind plausible Beispielannahmen, keine Daten eines realen Betriebs.',
    nodes,
    edges,
    events: [] as ScenarioEvent[],
    horizonMinutes: 480,
    stepMinutes: 5,
  });
}
