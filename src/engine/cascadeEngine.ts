// Zeitdiskrete Kaskaden-Simulation – deterministisch, ohne UI-Abhängigkeiten
import type {
  BaseStatus,
  CascadeEvent,
  EmergencyRange,
  KritisEdge,
  KritisNode,
  NodeState,
  Scenario,
  ScenarioEvent,
  SimStatus,
  SimulationResult,
} from '../types/kritis';

export const MAX_FIXPOINT_ITERATIONS = 20;
/** Diesel verbraucht auch im Leerlauf ca. 30 % des Volllast-Verbrauchs */
export const DIESEL_IDLE_FACTOR = 0.3;
const CONTROL_SECTORS = new Set(['it_ot', 'external']);

export const isFunctional = (s: SimStatus | undefined) =>
  s === 'online' || s === 'degraded' || s === 'buffering';

export const isFuelSource = (n: KritisNode) =>
  (n.providesCapacityKw ?? 0) > 0 && (n.fuelOrRuntimeLimitMinutes ?? 0) > 0;

export function fuelFactor(loadKw: number, capKw: number): number {
  if (capKw <= 0) return 1;
  return DIESEL_IDLE_FACTOR + (1 - DIESEL_IDLE_FACTOR) * Math.min(1, loadKw / capKw);
}

/** Laufzeit einer Notstromquelle bei gegebener Last (Minuten) */
export function runtimeAtLoad(n: KritisNode, loadKw: number, fuelFullLoadMinutes?: number): number {
  const fuel = fuelFullLoadMinutes ?? n.fuelOrRuntimeLimitMinutes ?? 0;
  return fuel / fuelFactor(loadKw, n.providesCapacityKw ?? 0);
}

export interface HardGroup {
  key: string;
  edges: KritisEdge[];
  required: number;
  tolerance: number;
}

export interface NodeDeps {
  hard: HardGroup[];
  soft: KritisEdge[];
}

/** Harte Eingänge nach Quorum-Gruppen bündeln; Kanten ohne Gruppe sind einzeln Pflicht */
export function buildDeps(node: KritisNode, incoming: KritisEdge[]): NodeDeps {
  const hard: HardGroup[] = [];
  const byGroup = new Map<string, KritisEdge[]>();
  for (const e of incoming) {
    if (e.dependencyType !== 'hard') continue;
    if (e.quorumGroup) {
      const list = byGroup.get(e.quorumGroup) ?? [];
      list.push(e);
      byGroup.set(e.quorumGroup, list);
    } else {
      hard.push({ key: 'e:' + e.id, edges: [e], required: 1, tolerance: e.toleranceMinutes ?? node.bufferMinutes });
    }
  }
  for (const [g, list] of byGroup) {
    const required = node.quorums?.[g] ?? Math.max(...list.map((e) => e.quorumRequired ?? 1));
    const tolerance = Math.min(...list.map((e) => e.toleranceMinutes ?? node.bufferMinutes));
    hard.push({ key: 'q:' + g, edges: list, required, tolerance });
  }
  return { hard, soft: incoming.filter((e) => e.dependencyType === 'soft') };
}

export interface Graph {
  byId: Map<string, KritisNode>;
  incoming: Map<string, KritisEdge[]>;
  outgoing: Map<string, KritisEdge[]>;
  deps: Map<string, NodeDeps>;
}

export function buildGraph(sc: Scenario): Graph {
  const byId = new Map(sc.nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, KritisEdge[]>(sc.nodes.map((n) => [n.id, []]));
  const outgoing = new Map<string, KritisEdge[]>(sc.nodes.map((n) => [n.id, []]));
  for (const e of sc.edges) {
    if (!byId.has(e.source) || !byId.has(e.target) || e.source === e.target) continue;
    incoming.get(e.target)!.push(e);
    outgoing.get(e.source)!.push(e);
  }
  const deps = new Map(sc.nodes.map((n) => [n.id, buildDeps(n, incoming.get(n.id)!)]));
  return { byId, incoming, outgoing, deps };
}

/** Im Handbetrieb werden Steuer-/IT-/externe Abhängigkeiten ignoriert, Energie & Prozess bleiben Pflicht */
export function edgeIgnoredInManual(g: Graph, e: KritisEdge): boolean {
  const src = g.byId.get(e.source);
  return !!src && CONTROL_SECTORS.has(src.sector);
}

export interface ControlState {
  forced: Record<string, BaseStatus>;
  shed: Set<string>;
  manual: Set<string>;
  manipulated: Set<string>;
}

/** Steuerzustand (Basisstatus + Ereignisse) zu Minute t, ohne Simulation */
export function controlStateAt(sc: Scenario, t: number, extra: ScenarioEvent[] = []): ControlState {
  const forced: Record<string, BaseStatus> = Object.fromEntries(sc.nodes.map((n) => [n.id, n.status]));
  const shed = new Set<string>();
  const manual = new Set<string>();
  const manipulated = new Set<string>();
  for (const ev of sortEvents([...sc.events, ...extra])) {
    if (ev.minute > t) break;
    applyControl(ev, forced, shed, manual, manipulated);
  }
  return { forced, shed, manual, manipulated };
}

function sortEvents(evs: ScenarioEvent[]) {
  return evs
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.minute - b.e.minute || a.i - b.i)
    .map((x) => x.e);
}

function applyControl(ev: ScenarioEvent, forced: Record<string, BaseStatus>, shed: Set<string>, manual: Set<string>, manipulated: Set<string>) {
  if (!(ev.nodeId in forced)) return;
  switch (ev.action) {
    case 'fail': forced[ev.nodeId] = 'offline'; break;
    case 'degrade': forced[ev.nodeId] = 'degraded'; break;
    case 'restore': forced[ev.nodeId] = 'online'; shed.delete(ev.nodeId); manual.delete(ev.nodeId); manipulated.delete(ev.nodeId); break;
    case 'shed': shed.add(ev.nodeId); break;
    case 'unshed': shed.delete(ev.nodeId); break;
    case 'manual': manual.add(ev.nodeId); break;
    case 'refuel': break;
    case 'manipulate': manipulated.add(ev.nodeId); break;
  }
}

export interface SimOptions {
  extraEvents?: ScenarioEvent[];
}

export function simulate(sc: Scenario, opts: SimOptions = {}): SimulationResult {
  const dt = Math.max(1, sc.stepMinutes || 5);
  const H = Math.max(dt, sc.horizonMinutes || 480);
  const g = buildGraph(sc);
  const nodes = [...sc.nodes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const fuelNodes = nodes.filter(isFuelSource);
  const events = sortEvents([...sc.events, ...(opts.extraEvents ?? [])]);
  const coreNode = sc.nodes.find((n) => n.isCoreService) ?? null;

  const forced: Record<string, BaseStatus> = Object.fromEntries(nodes.map((n) => [n.id, n.status]));
  const shed = new Set<string>();
  const manual = new Set<string>();
  const manipulated = new Set<string>();
  const tripped = new Map<string, string>(); // nodeId -> Grund
  const fuel: Record<string, number> = Object.fromEntries(fuelNodes.map((n) => [n.id, n.fuelOrRuntimeLimitMinutes!]));
  const unsatSince: Record<string, Record<string, number>> = Object.fromEntries(nodes.map((n) => [n.id, {}]));
  const emergency: Record<string, EmergencyRange> = Object.fromEntries(fuelNodes.map((n) => [n.id, { start: null, end: null }]));

  const minutes: number[] = [];
  const states: Record<string, NodeState>[] = [];
  const cascade: CascadeEvent[] = [];
  let prev: Record<string, NodeState> | null = null;
  let coreLostMinute: number | null = null;
  const warnings: string[] = [];
  let ei = 0;

  const name = (id: string) => g.byId.get(id)?.name ?? id;

  for (let t = 0; t <= H; t += dt) {
    // 1) Ereignisse dieses Zeitschritts
    let operatorAction = false;
    while (ei < events.length && events[ei].minute <= t) {
      const ev = events[ei++];
      if (!g.byId.has(ev.nodeId)) continue;
      applyControl(ev, forced, shed, manual, manipulated);
      if (ev.action === 'restore') tripped.delete(ev.nodeId);
      if (ev.action === 'refuel' && ev.nodeId in fuel) {
        fuel[ev.nodeId] = g.byId.get(ev.nodeId)!.fuelOrRuntimeLimitMinutes!;
        tripped.delete(ev.nodeId);
      }
      if (ev.action === 'shed' || ev.action === 'unshed' || ev.action === 'manual') operatorAction = true;
    }
    // Nach gezieltem Lastabwurf/Handeingriff darf ein überlastetes Aggregat neu gestartet werden
    if (operatorAction) tripped.clear();

    // 2) Startsicht: Zustand des Vorschritts, harte Eingriffe sofort wirksam
    let view: Record<string, SimStatus> = {};
    for (const n of nodes) {
      if (forced[n.id] === 'offline') view[n.id] = 'offline';
      else if (shed.has(n.id)) view[n.id] = 'shed';
      else view[n.id] = prev ? prev[n.id].status : forced[n.id] === 'degraded' ? 'degraded' : 'online';
    }

    let cur: Record<string, NodeState> = prev ?? {};
    let unsatKeys: Record<string, string[]> = {};
    let loads: Record<string, number> = {};

    // 3) Fixpunkt-Iteration (Zyklen wie DNS <-> VPN).
    // Überlast-Abschaltungen werden erst auf dem konvergierten Zustand geprüft (nicht auf
    // Zwischenständen); jede neue Abschaltung startet die Iteration neu. Abschaltungen kommen
    // nur hinzu, daher endet die äußere Schleife nach höchstens |Notstromquellen|+1 Runden.
    const startView = view;
    let converged = false;
    for (let tripRound = 0; tripRound <= fuelNodes.length; tripRound++) {
    view = { ...startView };
    converged = false;
    for (let iter = 0; iter < MAX_FIXPOINT_ITERATIONS; iter++) {
      loads = {};
      for (const f of fuelNodes) {
        let L = 0;
        if (isFunctional(view[f.id])) {
          for (const e of g.outgoing.get(f.id)!) {
            if (e.dependencyType !== 'hard') continue;
            const c = g.byId.get(e.target)!;
            if (!isFunctional(view[c.id])) continue;
            // Verbraucher hat eine funktionierende Netz-Alternative in derselben Gruppe?
            const alt =
              !!e.quorumGroup &&
              g.incoming.get(c.id)!.some(
                (o) =>
                  o !== e &&
                  o.dependencyType === 'hard' &&
                  o.quorumGroup === e.quorumGroup &&
                  isFunctional(view[o.source]) &&
                  !isFuelSource(g.byId.get(o.source)!),
              );
            if (!alt) L += c.emergencyPowerDrawKw;
          }
        }
        loads[f.id] = L;
      }

      const next: Record<string, NodeState> = {};
      const nextUnsat: Record<string, string[]> = {};
      for (const n of nodes) {
        const r = evalNode(n);
        next[n.id] = r.state;
        nextUnsat[n.id] = r.unsat;
      }
      let changed = false;
      const nv: Record<string, SimStatus> = {};
      for (const n of nodes) {
        nv[n.id] = next[n.id].status;
        if (nv[n.id] !== view[n.id]) changed = true;
      }
      view = nv;
      cur = next;
      unsatKeys = nextUnsat;
      if (!changed) { converged = true; break; }
    }
    let newTrip = false;
    for (const f of fuelNodes) {
      const L = loads[f.id] ?? 0;
      if (isFunctional(view[f.id]) && L > (f.providesCapacityKw ?? 0) && !tripped.has(f.id)) {
        if (emergency[f.id].start === null) emergency[f.id].start = t;
        tripped.set(f.id, `Überlast-Abschaltung: ${round(L)} kW > ${f.providesCapacityKw} kW`);
        newTrip = true;
      }
    }
    if (!newTrip) break;
    }
    if (!converged) {
      warnings.push(`t+${t} min: Zustand pendelt (Rückkopplung ohne stabilen Zustand nach ${MAX_FIXPOINT_ITERATIONS} Iterationen) – Ergebnis dieses Zeitschritts unsicher.`);
    }

    function evalNode(n: KritisNode): { state: NodeState; unsat: string[] } {
      const isManual = manual.has(n.id);
      const base: NodeState = {
        status: 'online',
        remainingBufferMinutes: n.bufferMinutes,
        reason: '',
        triggeredByNodeId: null,
        rootCauseIds: [],
        manualMode: isManual,
      };
      if (forced[n.id] === 'offline')
        return { state: { ...base, status: 'offline', remainingBufferMinutes: 0, reason: 'Ausfall (Störung gesetzt)', rootCauseIds: [n.id] }, unsat: [] };
      if (shed.has(n.id))
        return { state: { ...base, status: 'shed', reason: 'Gezielter Lastabwurf – bewusst abgeschaltet' }, unsat: [] };
      if (n.id in fuel) {
        const trip = tripped.get(n.id);
        if (trip || fuel[n.id] <= 0) {
          const roots = nodes.filter((x) => x.sector === 'energy' && forced[x.id] === 'offline').map((x) => x.id);
          return {
            state: { ...base, status: 'offline', remainingBufferMinutes: 0, reason: trip ?? 'Kraftstoff erschöpft', rootCauseIds: roots, loadKw: 0, fuelFullLoadMinutes: Math.max(0, fuel[n.id]) },
            unsat: [],
          };
        }
      }
      // Manipulierter Fernbefehl: ohne lokale Sicherheitsgrenze führt die Steuerung ihn aus,
      // bis sie vor Ort auf Handbetrieb (vom Netz getrennt) geschaltet wird
      const isManipulated = manipulated.has(n.id) && !isManual;
      if (isManipulated && !n.localSafetyInterlock)
        return {
          state: { ...base, status: 'offline', remainingBufferMinutes: 0, reason: `Manipuliert per Fernzugriff: ${n.manipulationEffect ?? 'Fehlbefehl ausgeführt'}`, rootCauseIds: [n.id] },
          unsat: [],
        };
      const deps = g.deps.get(n.id)!;
      const ignored = (e: KritisEdge) => isManual && edgeIgnoredInManual(g, e);
      const unsatGroups: HardGroup[] = [];
      for (const grp of deps.hard) {
        const es = grp.edges.filter((e) => !ignored(e));
        if (es.length === 0) continue;
        const ok = es.filter((e) => isFunctional(view[e.source])).length;
        if (ok < Math.min(grp.required, es.length) || grp.required > grp.edges.length) unsatGroups.push(grp);
      }
      const rootsOf = (ids: string[]) => {
        const s = new Set<string>();
        for (const id of ids) {
          const r = cur[id]?.rootCauseIds ?? [];
          if (r.length) r.forEach((x) => s.add(x));
          else s.add(id);
        }
        return [...s];
      };
      if (unsatGroups.length) {
        const since = unsatSince[n.id];
        let remaining = Infinity;
        let tol = 0;
        for (const grp of unsatGroups) {
          const rem = grp.tolerance - (t - (since[grp.key] ?? t));
          if (rem < remaining) { remaining = rem; tol = grp.tolerance; }
        }
        remaining = Math.max(0, remaining);
        const failing = unsatGroups.flatMap((grp) => grp.edges.filter((e) => !ignored(e) && !isFunctional(view[e.source])).map((e) => e.source));
        const uniq = [...new Set(failing)];
        const names = uniq.map(name).join(' + ');
        const st: NodeState = {
          ...base,
          remainingBufferMinutes: remaining,
          triggeredByNodeId: uniq[0] ?? null,
          rootCauseIds: rootsOf(uniq),
          status: remaining > 0 ? 'buffering' : 'offline',
          reason:
            remaining > 0
              ? `Überbrückt per Puffer (${round(remaining)} min übrig) – fehlt: ${names}`
              : tol > 0
                ? `Puffer erschöpft – fehlt: ${names}`
                : `Harte Abhängigkeit weggefallen: ${names}`,
        };
        return { state: withFuel(n, st), unsat: unsatGroups.map((x) => x.key) };
      }
      const missingSoft = deps.soft.filter((e) => !ignored(e) && !isFunctional(view[e.source])).map((e) => e.source);
      const blocked = isManipulated && !!n.localSafetyInterlock;
      const degraded = missingSoft.length > 0 || forced[n.id] === 'degraded' || isManual || blocked;
      const reasons: string[] = [];
      if (blocked) reasons.push('Fernbefehl blockiert durch lokale Sicherheitsgrenze – Prozess läuft weiter');
      if (isManual) reasons.push('Handbetrieb vor Ort');
      if (forced[n.id] === 'degraded') reasons.push('Eingeschränkt (Störung gesetzt)');
      if (missingSoft.length) reasons.push('Eingeschränkt – fehlt: ' + missingSoft.map(name).join(' + '));
      const st: NodeState = {
        ...base,
        status: degraded ? 'degraded' : 'online',
        reason: degraded ? reasons.join('; ') : 'Normalbetrieb',
        triggeredByNodeId: missingSoft[0] ?? null,
        rootCauseIds: forced[n.id] === 'degraded' || blocked ? [n.id] : rootsOf(missingSoft),
      };
      return { state: withFuel(n, st), unsat: [] };
    }

    function withFuel(n: KritisNode, st: NodeState): NodeState {
      if (!(n.id in fuel)) return st;
      const L = loads[n.id] ?? 0;
      return {
        ...st,
        loadKw: L,
        fuelFullLoadMinutes: fuel[n.id],
        runtimeLeftMinutes: L > 0 ? runtimeAtLoad(n, L, fuel[n.id]) : undefined,
        reason: L > 0 ? `Notstrom aktiv: ${round(L)} kW von ${n.providesCapacityKw} kW` : st.reason === 'Normalbetrieb' ? 'Bereitschaft' : st.reason,
      };
    }

    // 4) Puffer-Uhren fortschreiben
    for (const n of nodes) {
      const keys = new Set(unsatKeys[n.id] ?? []);
      const since = unsatSince[n.id];
      for (const k of Object.keys(since)) if (!keys.has(k)) delete since[k];
      for (const k of keys) if (!(k in since)) since[k] = t;
    }

    // 5) Notstrom: Verbrauch und Reichweite
    for (const f of fuelNodes) {
      const L = loads[f.id] ?? 0;
      const er = emergency[f.id];
      if (isFunctional(cur[f.id].status) && L > 0) {
        if (er.start === null) er.start = t;
        // Neustart nach Überlast-Abschaltung: Reichweite läuft weiter
        if (er.end !== null) er.end = null;
        fuel[f.id] -= dt * fuelFactor(L, f.providesCapacityKw!);
      } else if (er.start !== null && er.end === null && !isFunctional(cur[f.id].status)) {
        er.end = t;
      }
    }

    // 6) Chronik
    for (const n of nodes) {
      const from: SimStatus = prev ? prev[n.id].status : 'online';
      const to = cur[n.id].status;
      if (from !== to) {
        cascade.push({ minute: t, nodeId: n.id, fromStatus: from, toStatus: to, reason: cur[n.id].reason, triggeredByNodeId: cur[n.id].triggeredByNodeId, rootCauseIds: cur[n.id].rootCauseIds });
      }
    }
    if (coreNode && coreLostMinute === null && !isFunctional(cur[coreNode.id].status)) coreLostMinute = t;

    minutes.push(t);
    states.push(cur);
    prev = cur;
  }

  return { minutes, states, events: cascade, coreNodeId: coreNode?.id ?? null, coreLostMinute, emergency, warnings };
}

export function stateIndexAt(sim: SimulationResult, minute: number): number {
  let idx = 0;
  for (let i = 0; i < sim.minutes.length; i++) if (sim.minutes[i] <= minute) idx = i;
  return idx;
}

const round = (x: number) => Math.round(x * 10) / 10;
