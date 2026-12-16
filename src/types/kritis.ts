// Datenmodelle für KRITIS-CRS

export type Sector = 'energy' | 'it_ot' | 'water' | 'external' | 'core_service';

/** Vom Nutzer gesetzter Basis-Zustand */
export type BaseStatus = 'online' | 'degraded' | 'offline';

/** Berechneter Zustand pro Zeitschritt */
export type SimStatus = 'online' | 'degraded' | 'buffering' | 'offline' | 'shed';

export interface KritisNode {
  id: string;
  name: string;
  sector: Sector;
  isCoreService: boolean;
  status: BaseStatus;
  /** Eigene Überbrückungszeit bei Ausfall harter Abhängigkeiten (Standard für alle harten Eingänge) */
  bufferMinutes: number;
  powerDrawKw: number;
  /** Leistungsbedarf im Notbetrieb – diese Last zählt auf dem Notstrom */
  emergencyPowerDrawKw: number;
  /** Nur Energiequellen: Kapazität. Mit fuelOrRuntimeLimitMinutes = begrenzte Notstromquelle */
  providesCapacityKw?: number;
  /** Laufzeit bei Volllast. Reale Laufzeit hängt von der Last ab (Leerlaufanteil 30 %) */
  fuelOrRuntimeLimitMinutes?: number;
  manualFallbackPossible: boolean;
  manualFallbackNote?: string;
  /** Quorum pro Gruppe am Zielknoten, z. B. { pumps: 1 } – hat Vorrang vor edge.quorumRequired */
  quorums?: Record<string, number>;
  description?: string;
  /** Steuerung/Webserver direkt aus dem Internet erreichbar (Angriffsfläche) */
  internetExposed?: boolean;
  /** Harte lokale Sicherheitsgrenze (Interlock auf Steuerungsebene): blockiert manipulierte Fernbefehle */
  localSafetyInterlock?: boolean;
  /** Was der manipulierte Befehl bewirkt, z. B. „Abtau-Modus erzwungen – Kühlung aus“ */
  manipulationEffect?: string;
}

export type EdgeKind = 'power' | 'control' | 'process' | 'supply';

export interface KritisEdge {
  id: string;
  source: string;
  target: string;
  dependencyType: 'hard' | 'soft';
  quorumGroup?: string;
  quorumRequired?: number;
  /** Optional: eigene Toleranzzeit für genau diese Abhängigkeit (überschreibt bufferMinutes des Ziels) */
  toleranceMinutes?: number;
  kind?: EdgeKind;
  label: string;
}

export type EventAction = 'fail' | 'degrade' | 'restore' | 'shed' | 'unshed' | 'manual' | 'refuel' | 'manipulate';

/** Geplantes Ereignis in der Zeitachse (Störung, Wiederkehr, Lastabwurf, Handbetrieb, Nachtanken) */
export interface ScenarioEvent {
  id: string;
  minute: number;
  nodeId: string;
  action: EventAction;
  note?: string;
}

export interface Scenario {
  name: string;
  description?: string;
  nodes: KritisNode[];
  edges: KritisEdge[];
  events: ScenarioEvent[];
  horizonMinutes: number;
  stepMinutes: number;
}

export interface NodeState {
  status: SimStatus;
  /** Restpuffer (bei erfüllten Abhängigkeiten = voller Puffer) */
  remainingBufferMinutes: number;
  reason: string;
  triggeredByNodeId: string | null;
  rootCauseIds: string[];
  manualMode: boolean;
  /** Notstromquellen: aktuelle Last, Restbrennstoff (in Volllast-Minuten), Restlaufzeit bei aktueller Last */
  loadKw?: number;
  fuelFullLoadMinutes?: number;
  runtimeLeftMinutes?: number;
}

export interface CascadeEvent {
  minute: number;
  nodeId: string;
  fromStatus: SimStatus;
  toStatus: SimStatus;
  reason: string;
  triggeredByNodeId: string | null;
  rootCauseIds: string[];
}

export interface EmergencyRange {
  start: number | null;
  end: number | null;
}

export interface SimulationResult {
  minutes: number[];
  states: Record<string, NodeState>[];
  events: CascadeEvent[];
  coreNodeId: string | null;
  /** Erste Minute, in der die Kernleistung verloren ist; null = hält bis Simulationsende */
  coreLostMinute: number | null;
  emergency: Record<string, EmergencyRange>;
  /** Hinweise auf unsichere Zeitschritte (z. B. pendelnde Rückkopplung ohne stabilen Zustand) */
  warnings: string[];
}

export interface ShedRecommendation {
  nodeId: string;
  savedKw: number;
}

export interface ManualStep {
  order: number;
  nodeId: string;
  note: string;
}

export interface EmergencyComparison {
  nodeId: string;
  before: EmergencyRange;
  after: EmergencyRange;
}

export interface SolverResult {
  active: boolean;
  minute: number;
  message: string;
  coreNodeIds: string[];
  spofNodeIds: string[];
  noAutomaticPath: boolean;
  survivalBefore: number | null;
  survivalAfter: number | null;
  shed: ShedRecommendation[];
  manualSteps: ManualStep[];
  emergency: EmergencyComparison[];
  /** Ereignisse, die „Notbetriebs-Empfehlung anwenden“ in das Szenario schreibt */
  recommendationEvents: ScenarioEvent[];
}
