// Rückwärts-Solver: minimaler Notbetriebs-Kern, Lastabwurf, SPOF, Handbetrieb
import type { ManualStep, Scenario, ScenarioEvent, ShedRecommendation, SimulationResult, SolverResult } from '../types/kritis';
import { buildGraph, controlStateAt, edgeIgnoredInManual, isFuelSource, simulate, stateIndexAt, type Graph } from './cascadeEngine';

const MAX_SETS = 64;
const MAX_CORE_CANDIDATES = 24;

type IdSet = string[];

function combine(a: IdSet[], b: IdSet[]): IdSet[] {
  const out: IdSet[] = [];
  for (const x of a) for (const y of b) out.push([...new Set([...x, ...y])].sort());
  return prune(out);
}

/** Duplikate und Obermengen entfernen, kleinste zuerst */
function prune(sets: IdSet[]): IdSet[] {
  const uniq = new Map<string, IdSet>();
  for (const s of sets) uniq.set(s.join('|'), s);
  const sorted = [...uniq.values()].sort((p, q) => p.length - q.length || p.join('|').localeCompare(q.join('|')));
  const res: IdSet[] = [];
  for (const s of sorted) {
    if (res.some((r) => r.every((x) => s.includes(x)))) continue;
    res.push(s);
    if (res.length >= MAX_SETS) break;
  }
  return res;
}

function kCombinations<T>(arr: T[], k: number): T[][] {
  if (k <= 0) return [[]];
  if (arr.length < k) return [];
  const [h, ...rest] = arr;
  return [...kCombinations(rest, k - 1).map((c) => [h, ...c]), ...kCombinations(rest, k)];
}

/** Alle minimalen Knotenmengen, die `rootId` funktionsfähig halten */
export function requirementSets(
  g: Graph,
  rootId: string,
  avail: (id: string) => boolean,
  manual: Set<string>,
  bridged: (id: string) => boolean = () => false,
): IdSet[] {
  const walk = (id: string, stack: Set<string>): IdSet[] => {
    if (!avail(id)) return [];
    if (stack.has(id)) return [[]];
    // Knoten im Puffer überbrückt seine fehlenden Eingänge vorerst selbst
    if (bridged(id)) return [[id]];
    const st = new Set(stack).add(id);
    let result: IdSet[] = [[id]];
    for (const grp of g.deps.get(id)!.hard) {
      const edges = grp.edges.filter((e) => !(manual.has(id) && edgeIgnoredInManual(g, e)));
      if (edges.length === 0) continue;
      const k = Math.min(grp.required, edges.length);
      if (grp.required > grp.edges.length) return [];
      let options: IdSet[] = [];
      for (const combo of kCombinations(edges.map((e) => e.source), k)) {
        let sets: IdSet[] = [[]];
        for (const src of combo) {
          sets = combine(sets, walk(src, st));
          if (sets.length === 0) break;
        }
        options.push(...sets);
      }
      options = prune(options);
      if (options.length === 0) return [];
      result = combine(result, options);
    }
    return result;
  };
  return walk(rootId, new Set());
}

const lossValue = (x: number | null) => (x === null ? Infinity : x);

function emergencyScore(sim: SimulationResult, horizon: number): number {
  let s = 0;
  for (const r of Object.values(sim.emergency)) if (r.start !== null) s += (r.end ?? horizon + 1) - r.start;
  return s;
}

/** a mindestens so gut wie b? (Kern hält länger/gleich, Notstrom-Reichweite gleich/länger) */
function notWorse(a: SimulationResult, b: SimulationResult, horizon: number) {
  const la = lossValue(a.coreLostMinute);
  const lb = lossValue(b.coreLostMinute);
  if (la !== lb) return la > lb;
  return emergencyScore(a, horizon) >= emergencyScore(b, horizon);
}

function better(a: SimulationResult, b: SimulationResult, horizon: number) {
  const la = lossValue(a.coreLostMinute);
  const lb = lossValue(b.coreLostMinute);
  if (la !== lb) return la > lb;
  return emergencyScore(a, horizon) > emergencyScore(b, horizon);
}

/** Empfehlung nur, wenn sie spürbar hilft (vermeidet Mini-Empfehlungen im 5-min-Raster) */
export const MIN_GAIN_MINUTES = 15;
function significantlyBetter(a: SimulationResult, b: SimulationResult, horizon: number) {
  const la = lossValue(a.coreLostMinute);
  const lb = lossValue(b.coreLostMinute);
  if (la !== lb) return la === Infinity || la - lb >= MIN_GAIN_MINUTES;
  return emergencyScore(a, horizon) - emergencyScore(b, horizon) >= MIN_GAIN_MINUTES;
}

let evCounter = 0;
const mkEvents = (minute: number, shed: string[], manual: string[]): ScenarioEvent[] => [
  ...shed.map((nodeId) => ({ id: `rec-${++evCounter}`, minute, nodeId, action: 'shed' as const, note: 'Notbetriebs-Empfehlung: Lastabwurf' })),
  ...manual.map((nodeId) => ({ id: `rec-${++evCounter}`, minute, nodeId, action: 'manual' as const, note: 'Notbetriebs-Empfehlung: Handbetrieb' })),
];

export function solve(sc: Scenario, sim: SimulationResult, minute: number): SolverResult {
  const idx = stateIndexAt(sim, minute);
  const t = sim.minutes[idx] ?? 0;
  const st = sim.states[idx] ?? {};
  const empty: SolverResult = {
    active: false, minute: t, message: '', coreNodeIds: [], spofNodeIds: [], noAutomaticPath: false,
    survivalBefore: sim.coreLostMinute, survivalAfter: sim.coreLostMinute, shed: [], manualSteps: [], emergency: [], recommendationEvents: [],
  };
  const core = sc.nodes.find((n) => n.isCoreService);
  if (!core) return { ...empty, message: 'Kein Kern-Knoten (isCoreService) definiert.' };

  const disturbed =
    sc.nodes.some((n) => n.status !== 'online') ||
    sim.events.some((e) => e.minute <= t) ||
    Object.values(st).some((s) => s.status !== 'online');
  if (!disturbed) return { ...empty, message: 'Keine Störung – Normalbetrieb.' };

  const g = buildGraph(sc);
  const H = sc.horizonMinutes;
  const ctl = controlStateAt(sc, t);
  // Verfügbar = nicht selbst gestört/abgeworfen; abhängig ausgefallene Knoten laufen wieder an,
  // sobald ihre Versorgung zurück ist (z. B. nach Neustart des Diesels)
  const avail = (id: string) => {
    if (ctl.forced[id] === 'offline' || ctl.shed.has(id)) return false;
    if (ctl.manipulated.has(id) && !ctl.manual.has(id) && !g.byId.get(id)?.localSafetyInterlock) return false;
    const s = st[id];
    if (!s) return false;
    if (s.fuelFullLoadMinutes !== undefined && s.fuelFullLoadMinutes <= 0) return false;
    return true;
  };
  const bridged = (id: string) => st[id]?.status === 'buffering';
  // Netzpfade vor Notstrompfaden bevorzugen, dann kleinere Kerne
  const fuelCount = (set: string[]) => set.filter((id) => isFuelSource(g.byId.get(id)!)).length;
  const order = (sets: string[][]) => [...sets].sort((a, b) => fuelCount(a) - fuelCount(b) || a.length - b.length);
  const runWith = (shed: string[], manual: string[]) => simulate(sc, { extraEvents: mkEvents(t, shed, manual) });

  // Lastabwurf nur sinnvoll, wenn es eine begrenzte Notstromquelle gibt (Diesel, Batterie)
  const onEmergencyPower = sc.nodes.some(isFuelSource);
  const shedCandidates = (coreSet: string[]) => !onEmergencyPower ? [] :
    sc.nodes
      .filter((n) => avail(n.id) && !coreSet.includes(n.id) && !n.isCoreService && n.emergencyPowerDrawKw > 0 && !isFuelSource(n))
      .map((n) => n.id);

  // 1) Kern-Varianten bewerten
  const coreSets = order(requirementSets(g, core.id, avail, ctl.manual, bridged)).slice(0, MAX_CORE_CANDIDATES);
  const noAutomaticPath = coreSets.length === 0;

  let bestCore: string[] = [];
  let bestShed: string[] = [];
  let bestSim: SimulationResult = sim;
  for (const cs of coreSets) {
    const shed = shedCandidates(cs);
    const r = runWith(shed, []);
    if (bestCore.length === 0 || better(r, bestSim, H)) {
      bestCore = cs;
      bestShed = shed;
      bestSim = r;
    }
  }

  // 2) Lastabwurf auf das Nötige reduzieren (kleine Verbraucher zuerst wieder zuschalten)
  const kw = (id: string) => g.byId.get(id)!.emergencyPowerDrawKw;
  const minimizeShed = (shed: string[], manual: string[], ref: SimulationResult) => {
    let cur = [...shed];
    let curSim = ref;
    for (const id of [...shed].sort((a, b) => kw(a) - kw(b))) {
      const trial = cur.filter((x) => x !== id);
      const r = runWith(trial, manual);
      if (notWorse(r, curSim, H)) { cur = trial; curSim = r; }
    }
    return { shed: cur, sim: curSim };
  };
  if (bestShed.length) {
    const m = minimizeShed(bestShed, [], bestSim);
    bestShed = m.shed;
    bestSim = m.sim;
  }
  if (!significantlyBetter(bestSim, sim, H)) { bestShed = []; bestSim = sim; }

  // 3) Handbetrieb prüfen, wenn der Kern im Horizont verloren geht oder kein Pfad existiert
  let manualIds: string[] = [];
  if (bestSim.coreLostMinute !== null || noAutomaticPath) {
    const cands = sc.nodes
      .filter((n) => n.manualFallbackPossible && ctl.forced[n.id] !== 'offline' && !ctl.shed.has(n.id) && !ctl.manual.has(n.id))
      .map((n) => n.id);
    if (cands.length) {
      const allManual = new Set([...ctl.manual, ...cands]);
      const manAvail = (id: string) => avail(id) || (allManual.has(id) && ctl.forced[id] !== 'offline' && !ctl.shed.has(id));
      const mSets = order(requirementSets(g, core.id, manAvail, allManual, bridged));
      const mCore = mSets[0] ?? bestCore;
      const shed = [...new Set([...bestShed, ...shedCandidates(mCore).filter((id) => !cands.includes(id))])];
      let r = runWith(shed, cands);
      if (significantlyBetter(r, bestSim, H)) {
        let man = [...cands];
        // kernnahe Kandidaten zuerst streichen → wenige, vorgelagerte Handeingriffe bleiben
        for (const id of [...cands].sort((a, b) => depth(a) - depth(b))) {
          const trial = man.filter((x) => x !== id);
          const rr = runWith(shed, trial);
          if (notWorse(rr, r, H)) { man = trial; r = rr; }
        }
        const ms = minimizeShed(shed, man, r);
        manualIds = man;
        bestShed = ms.shed;
        bestSim = ms.sim;
        const manualSet = new Set([...ctl.manual, ...man]);
        const finalAvail = (id: string) => avail(id) || (manualSet.has(id) && ctl.forced[id] !== 'offline');
        bestCore = order(requirementSets(g, core.id, finalAvail, manualSet))[0] ?? mCore;
      }
    }
  }

  // 4) SPOF: Ausfall eines Kern-Knotens ohne Ersatz im Quorum
  const manualFinal = new Set([...ctl.manual, ...manualIds]);
  const coreAvail = (id: string) => avail(id) || (manualFinal.has(id) && ctl.forced[id] !== 'offline');
  const spof = bestCore.filter(
    (id) => id !== core.id && requirementSets(g, core.id, (x) => x !== id && coreAvail(x) && !bestShed.includes(x), manualFinal).length === 0,
  );

  // 5) Handschritte ordnen: von der Quelle zur Kernleistung
  const manualSteps: ManualStep[] = [...manualIds]
    .sort((a, b) => depth(b) - depth(a))
    .map((id, i) => ({ order: i + 1, nodeId: id, note: g.byId.get(id)!.manualFallbackNote ?? 'Vor Ort von Hand betreiben.' }));

  function depth(id: string) {
    const coreId = core!.id;
    const seen = new Map<string, number>([[coreId, 0]]);
    const queue = [coreId];
    while (queue.length) {
      const c = queue.shift()!;
      for (const e of g.incoming.get(c)!) if (!seen.has(e.source)) { seen.set(e.source, seen.get(c)! + 1); queue.push(e.source); }
    }
    return seen.get(id) ?? 0;
  }

  const shed: ShedRecommendation[] = bestShed.map((id) => ({ nodeId: id, savedKw: kw(id) })).sort((a, b) => b.savedKw - a.savedKw);
  const emergency = Object.keys(sim.emergency).map((id) => ({ nodeId: id, before: sim.emergency[id], after: bestSim.emergency[id] }));

  let message: string;
  if (noAutomaticPath && manualIds.length === 0) message = 'Kein automatischer Pfad und kein wirksamer Handbetrieb – Kernleistung nicht zu halten.';
  else if (noAutomaticPath) message = 'Kein automatischer Pfad mehr – Kernleistung nur im Handbetrieb haltbar.';
  else if (shed.length || manualIds.length) message = 'Empfehlung verlängert die Überlebenszeit der Kernleistung.';
  else if (sim.coreLostMinute === null) message = 'Kernleistung hält bis Simulationsende – kein Eingriff nötig.';
  else message = 'Kein weiterer Eingriff bringt spürbar mehr – jetzt hilft nur Wiederherstellung (Netz) oder Nachtanken.';

  return {
    active: true,
    minute: t,
    message,
    coreNodeIds: bestCore,
    spofNodeIds: spof,
    noAutomaticPath,
    survivalBefore: sim.coreLostMinute,
    survivalAfter: bestSim.coreLostMinute,
    shed,
    manualSteps,
    emergency,
    recommendationEvents: mkEvents(t, bestShed, manualIds),
  };
}
