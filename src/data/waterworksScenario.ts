// Standard-Szenario: Kommunales Wasserwerk (16 Knoten) + 3 Störungs-Presets
import { createColdChainScenario } from './coldChainScenario';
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

const nodes: KritisNode[] = [
  // Energie
  node({ id: 'grid_a', name: 'Netz-Einspeisung A (20 kV)', sector: 'energy', providesCapacityKw: 630, description: 'Hauptanschluss über Ortsnetz-Trafo' }),
  node({ id: 'grid_b', name: 'Netz-Einspeisung B (Reserve)', sector: 'energy', providesCapacityKw: 400, description: 'Zweiter Abgang aus anderem Umspannwerk' }),
  node({ id: 'ups', name: 'USV Leitwarte', sector: 'energy', bufferMinutes: 45, powerDrawKw: 12, emergencyPowerDrawKw: 10, description: 'Batterie-USV für SCADA/Leitwarte, 45 min Autonomie' }),
  node({
    id: 'diesel', name: 'Notstrom-Diesel', sector: 'energy', providesCapacityKw: 120, fuelOrRuntimeLimitMinutes: 240,
    manualFallbackPossible: true, manualFallbackNote: 'Aggregat am Schaltschrank NEA lokal starten, Tankfüllstand prüfen, Nachbetankung anfordern.',
    description: '120 kW, 240 min bei Volllast, Leerlaufverbrauch ca. 30 %',
  }),
  // IT / OT
  node({ id: 'dns', name: 'Zentrales DNS & Auth', sector: 'it_ot', powerDrawKw: 4, emergencyPowerDrawKw: 3, description: 'AD/DNS, auch für Leitsystem-Anmeldung' }),
  node({ id: 'vpn', name: 'Fernwartungs-VPN', sector: 'it_ot', powerDrawKw: 2, emergencyPowerDrawKw: 2 }),
  node({ id: 'scada', name: 'SCADA / Leitsystem', sector: 'it_ot', powerDrawKw: 10, emergencyPowerDrawKw: 8, description: 'Leitwarte, Sollwertvorgabe an SPS' }),
  node({
    id: 'plc', name: 'SPS Pumpensteuerung', sector: 'it_ot', powerDrawKw: 2, emergencyPowerDrawKw: 2,
    manualFallbackPossible: true, manualFallbackNote: 'SPS auf „Hand“ schalten, Pumpe über Vor-Ort-Taster nach Füllstand Hochbehälter fahren (Personal dauerhaft vor Ort).',
  }),
  node({ id: 'office_it', name: 'Verwaltungs-IT & Abrechnung', sector: 'it_ot', powerDrawKw: 30, emergencyPowerDrawKw: 25, description: 'Server, Klima, Arbeitsplätze – historisch auf Notstromschiene' }),
  // Extern
  node({ id: 'soc', name: 'IT-Dienstleister (Managed SOC)', sector: 'external' }),
  node({ id: 'chlorine_supplier', name: 'Chlor-Lieferant', sector: 'external' }),
  // Prozess
  node({
    id: 'pump1', name: 'Rohwasserpumpe 1', sector: 'water', powerDrawKw: 45, emergencyPowerDrawKw: 45,
    manualFallbackPossible: true, manualFallbackNote: 'Pumpe 1 über Vor-Ort-Schaltung starten.',
  }),
  node({
    id: 'pump2', name: 'Rohwasserpumpe 2', sector: 'water', powerDrawKw: 45, emergencyPowerDrawKw: 45,
    manualFallbackPossible: true, manualFallbackNote: 'Pumpe 2 über Vor-Ort-Schaltung starten.',
  }),
  node({
    id: 'disinfection', name: 'Desinfektion / Chlor-Dosierung', sector: 'water', bufferMinutes: 60, powerDrawKw: 15, emergencyPowerDrawKw: 15,
    manualFallbackPossible: true, manualFallbackNote: 'Dosierpumpe auf Handbetrieb, Chlorwert stündlich manuell messen.',
  }),
  node({ id: 'reservoir', name: 'Hochbehälter / Speichertank', sector: 'water', bufferMinutes: 180, quorums: { pumps: 1 }, description: 'Reicht ca. 180 min bei Tagesverbrauch ohne Zulauf' }),
  // Kern
  node({ id: 'drinking_water', name: 'Trinkwasser-Versorgung Stadtgebiet', sector: 'core_service', isCoreService: true }),
];

let eid = 0;
const edge = (source: string, target: string, label: string, extra: Partial<KritisEdge> = {}): KritisEdge => ({
  id: `e${++eid}`, source, target, label, dependencyType: 'hard', ...extra,
});

const power = (target: string, onDiesel: boolean): KritisEdge[] => [
  edge('grid_a', target, 'Strom (Netz A)', { quorumGroup: 'power', quorumRequired: 1, kind: 'power' }),
  edge('grid_b', target, 'Strom (Netz B)', { quorumGroup: 'power', quorumRequired: 1, kind: 'power' }),
  ...(onDiesel ? [edge('diesel', target, 'Notstrom', { quorumGroup: 'power', quorumRequired: 1, kind: 'power' })] : []),
];

const edges: KritisEdge[] = [
  ...['ups', 'dns', 'vpn', 'plc', 'office_it', 'pump1', 'pump2', 'disinfection'].flatMap((t) => power(t, true)),
  edge('ups', 'scada', 'USV-gestützte Versorgung', { kind: 'power' }),
  edge('vpn', 'dns', 'Standort-Replikation (Toleranz 30 min)', { toleranceMinutes: 30, kind: 'control' }),
  edge('dns', 'vpn', 'Namensauflösung & Auth', { kind: 'control' }),
  edge('soc', 'vpn', 'Managed VPN-Betrieb', { kind: 'supply' }),
  edge('soc', 'dns', 'Monitoring durch SOC', { dependencyType: 'soft', kind: 'supply' }),
  edge('dns', 'scada', 'Anmeldung (Ticket-Cache 120 min)', { toleranceMinutes: 120, kind: 'control' }),
  edge('vpn', 'scada', 'Fernwartung', { dependencyType: 'soft', kind: 'control' }),
  edge('dns', 'office_it', 'Anmeldung', { dependencyType: 'soft', kind: 'control' }),
  edge('scada', 'plc', 'Sollwerte (autark 60 min)', { toleranceMinutes: 60, kind: 'control' }),
  edge('scada', 'disinfection', 'Dosier-Sollwert', { dependencyType: 'soft', kind: 'control' }),
  edge('chlorine_supplier', 'disinfection', 'Chlor-Nachlieferung (Lager vorhanden)', { dependencyType: 'soft', kind: 'supply' }),
  edge('plc', 'pump1', 'Steuerbefehle', { kind: 'control' }),
  edge('plc', 'pump2', 'Steuerbefehle', { kind: 'control' }),
  edge('pump1', 'reservoir', 'Min. 1/2 Pumpen', { quorumGroup: 'pumps', quorumRequired: 1, kind: 'process' }),
  edge('pump2', 'reservoir', 'Min. 1/2 Pumpen', { quorumGroup: 'pumps', quorumRequired: 1, kind: 'process' }),
  edge('reservoir', 'drinking_water', 'Netzdruck / Speicher', { kind: 'process' }),
  edge('disinfection', 'drinking_water', 'Desinfiziertes Wasser', { kind: 'process' }),
];

export function createWaterworksScenario(): Scenario {
  return structuredClone({
    name: 'Kommunales Wasserwerk',
    description: 'Referenzmodell mit 16 Knoten. Werte sind plausible Beispielannahmen, keine Daten eines realen Werks.',
    nodes,
    edges,
    events: [] as ScenarioEvent[],
    horizonMinutes: 480,
    stepMinutes: 5,
  });
}

export type ModelId = 'water' | 'cold';

export const MODELS: { id: ModelId; title: string; create: () => Scenario }[] = [
  { id: 'water', title: 'Wasserwerk', create: createWaterworksScenario },
  { id: 'cold', title: 'Kühlkette (Fernangriff)', create: createColdChainScenario },
];

export interface Preset {
  model: ModelId;
  id: string;
  title: string;
  short: string;
  description: string;
  failedNodeIds: string[];
  /** Ereignisse, die das Preset in die Zeitachse schreibt */
  events?: Omit<ScenarioEvent, 'id'>[];
  /** Knoten, die in diesem Preset eine lokale Sicherheitsgrenze haben */
  interlockNodeIds?: string[];
}

const attack = (minute: number): Omit<ScenarioEvent, 'id'>[] => [
  { minute, nodeId: 'ctrl_a', action: 'manipulate', note: 'Login admin/Datum über offenen Webserver, Abtau-Modus' },
  { minute, nodeId: 'ctrl_b', action: 'manipulate', note: 'Login admin/Datum über offenen Webserver, Abtau-Modus' },
];

export const PRESETS: Preset[] = [
  {
    model: 'water', id: 'p1', short: '1', title: 'Schleichender IT-Kaskadenausfall',
    description: 'DNS & Auth sowie der IT-Dienstleister fallen aus. Erst nach Ablauf von Ticket-Cache und SPS-Autarkie stehen die Pumpen – der Hochbehälter läuft leer.',
    failedNodeIds: ['dns', 'soc'],
  },
  {
    model: 'water', id: 'p2', short: '2', title: 'Blackout & Notstrom-Überlast',
    description: 'Beide Netz-Einspeisungen fallen aus. Der Diesel geht durch unkritische Verbraucher sofort in Überlast – bis gezielt Last abgeworfen wird.',
    failedNodeIds: ['grid_a', 'grid_b'],
  },
  {
    model: 'water', id: 'p3', short: '3', title: 'Kombistörung (Cyber + Strom)',
    description: 'Netz A, Fernwartungs-VPN und Rohwasserpumpe 1 fallen aus. Pumpe 2 wird zum Single Point of Failure.',
    failedNodeIds: ['grid_a', 'vpn', 'pump1'],
  },
  {
    model: 'cold', id: 'k1', short: '1', title: 'Nachtangriff: Abtau-Modus',
    description: '02:00 Uhr: Angreifer loggen sich mit Standard-Passwort auf beiden Kältereglern ein und erzwingen den Abtau-Modus. Niemand greift ein – erst Raum A, dann Raum B reißen den Grenzwert.',
    failedNodeIds: [], events: attack(0),
  },
  {
    model: 'cold', id: 'k2', short: '2', title: 'Gleicher Angriff + Sicherheitsgrenze',
    description: 'Derselbe Fernbefehl – aber beide Regler haben eine harte lokale Sicherheitsgrenze (Abtauung nur zeitbegrenzt, Heizen bei Kühlbetrieb gesperrt). Der Befehl läuft ins Leere, die Kühlkette hält.',
    failedNodeIds: [], events: attack(0), interlockNodeIds: ['ctrl_a', 'ctrl_b'],
  },
  {
    model: 'cold', id: 'k3', short: '3', title: 'Angriff + Alarm → Handbetrieb',
    description: 'Ohne Sicherheitsgrenze, aber der Temperaturalarm weckt die Rufbereitschaft: Nach 40 min sind beide Regler vor Ort auf Hand geschaltet und vom Netz getrennt. Knapp gerettet.',
    failedNodeIds: [],
    events: [...attack(0),
      { minute: 40, nodeId: 'ctrl_a', action: 'manual', note: 'Rufbereitschaft vor Ort: Regler lokal, Kabel gezogen' },
      { minute: 40, nodeId: 'ctrl_b', action: 'manual', note: 'Rufbereitschaft vor Ort: Regler lokal, Kabel gezogen' }],
  },
];

export function applyPreset(preset: Preset): Scenario {
  const model = MODELS.find((m) => m.id === preset.model)!;
  const sc = model.create();
  sc.name = `${model.title} – ${preset.title}`;
  for (const n of sc.nodes) {
    if (preset.failedNodeIds.includes(n.id)) n.status = 'offline';
    if (preset.interlockNodeIds?.includes(n.id)) n.localSafetyInterlock = true;
  }
  sc.events = (preset.events ?? []).map((e, i) => ({ ...e, id: `${preset.id}-ev${i + 1}` }));
  return sc;
}
