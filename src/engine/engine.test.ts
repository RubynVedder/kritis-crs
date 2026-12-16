import { describe, expect, it } from 'vitest';
import { applyPreset, createWaterworksScenario, PRESETS } from '../data/waterworksScenario';
import { runtimeAtLoad, simulate } from './cascadeEngine';
import { solve } from './emergencyCoreSolver';

const preset = (i: number) => applyPreset(PRESETS[i]);
const statusAt = (sim: ReturnType<typeof simulate>, id: string, minute: number) => sim.states[minute / 5][id].status;

describe('Normalbetrieb', () => {
  it('alles online, Kern hält, Solver inaktiv', () => {
    const sc = createWaterworksScenario();
    const sim = simulate(sc);
    expect(sim.coreLostMinute).toBeNull();
    expect(sim.events).toHaveLength(0);
    expect(solve(sc, sim, 0).active).toBe(false);
  });
  it('ist deterministisch', () => {
    const sc = preset(2);
    expect(JSON.stringify(simulate(sc))).toBe(JSON.stringify(simulate(sc)));
  });
});

describe('Preset 1 – schleichender IT-Ausfall', () => {
  const sc = preset(0);
  const sim = simulate(sc);
  it('kippt zeitversetzt über Puffer', () => {
    expect(statusAt(sim, 'vpn', 0)).toBe('offline');
    expect(statusAt(sim, 'scada', 115)).toBe('buffering');
    expect(statusAt(sim, 'scada', 120)).toBe('offline');
    expect(statusAt(sim, 'plc', 180)).toBe('offline');
    expect(statusAt(sim, 'reservoir', 200)).toBe('buffering');
    expect(sim.coreLostMinute).toBe(360);
  });
  it('Chronik nennt Grundursache', () => {
    const ev = sim.events.find((e) => e.nodeId === 'drinking_water' && e.toStatus === 'offline')!;
    expect(ev.rootCauseIds).toContain('dns');
  });
  it('Solver empfiehlt SPS-Handbetrieb und rettet den Kern', () => {
    const r = solve(sc, sim, 0);
    expect(r.manualSteps.map((s) => s.nodeId)).toEqual(['plc']);
    expect(r.survivalAfter).toBeNull();
  });
});

describe('Preset 2 – Blackout', () => {
  const sc = preset(1);
  const sim = simulate(sc);
  it('Diesel geht in Überlast, USV hält 45 min, Kern fällt bei 60', () => {
    expect(statusAt(sim, 'diesel', 0)).toBe('offline');
    expect(sim.states[0].diesel.reason).toMatch(/Überlast/);
    expect(statusAt(sim, 'scada', 40)).toBe('buffering');
    expect(statusAt(sim, 'ups', 45)).toBe('offline');
    expect(sim.coreLostMinute).toBe(60);
  });
  it('Lastabwurf: Verwaltungs-IT + eine Pumpe, Kern hält deutlich länger', () => {
    const r = solve(sc, sim, 0);
    const shed = r.shed.map((s) => s.nodeId).sort();
    expect(shed).toContain('office_it');
    expect(shed.some((id) => id === 'pump1' || id === 'pump2')).toBe(true);
    expect(r.survivalAfter === null || r.survivalAfter > 300).toBe(true);
    const applied = simulate({ ...sc, events: [...sc.events, ...r.recommendationEvents] });
    expect(applied.coreLostMinute).toBe(r.survivalAfter);
    expect(applied.emergency.diesel.start).toBe(0);
    expect(applied.emergency.diesel.end).toBeGreaterThan(300);
  });
  it('Laufzeit skaliert mit Last inkl. Leerlaufanteil', () => {
    const d = sc.nodes.find((n) => n.id === 'diesel')!;
    expect(runtimeAtLoad(d, 120)).toBeCloseTo(240);
    expect(runtimeAtLoad(d, 60)).toBeCloseTo(240 / 0.65);
  });
  it('Nachtanken und Netzrückkehr wirken', () => {
    const r = solve(sc, sim, 0);
    const withRestore = simulate({
      ...sc,
      events: [...r.recommendationEvents, { id: 'x', minute: 240, nodeId: 'grid_a', action: 'restore' }],
    });
    expect(withRestore.coreLostMinute).toBeNull();
  });
});

describe('Preset 3 – Kombistörung', () => {
  const sc = preset(2);
  const sim = simulate(sc);
  it('DNS kippt nach 30 min durch den VPN-Ring', () => {
    expect(statusAt(sim, 'dns', 25)).toBe('buffering');
    expect(statusAt(sim, 'dns', 30)).toBe('offline');
    expect(sim.coreLostMinute).toBe(390);
  });
  it('Pumpe 2 ist SPOF im Notbetriebs-Kern', () => {
    const r = solve(sc, sim, 0);
    expect(r.coreNodeIds).toContain('pump2');
    expect(r.spofNodeIds).toContain('pump2');
    expect(r.spofNodeIds).not.toContain('grid_b');
  });
});

describe('Überlast nur auf stabilem Zustand', () => {
  // Netz fällt aus. Die Pumpe (20 kW) hängt am Diesel (10 kW), braucht aber auch die Steuerung,
  // die ohne Netz sofort ausfällt. Stabiler Zustand: Pumpe aus, Diesel unbelastet.
  // Früher wurde der Diesel im ersten Zwischenschritt (Pumpe noch „an“) dauerhaft abgeschaltet.
  const node = (id: string, extra: Partial<import('../types/kritis').KritisNode> = {}) => ({
    id, name: id, sector: 'energy' as const, isCoreService: false, status: 'online' as const, bufferMinutes: 0,
    powerDrawKw: 0, emergencyPowerDrawKw: 0, manualFallbackPossible: false, ...extra,
  });
  const sc = {
    name: 'trip', horizonMinutes: 30, stepMinutes: 5,
    nodes: [node('netz'), node('diesel', { providesCapacityKw: 10, fuelOrRuntimeLimitMinutes: 600 }),
      node('steuerung', { sector: 'it_ot' }), node('pumpe', { sector: 'water', emergencyPowerDrawKw: 20, isCoreService: true })],
    edges: [
      { id: 'e1', source: 'netz', target: 'pumpe', dependencyType: 'hard' as const, quorumGroup: 'strom', label: '' },
      { id: 'e2', source: 'diesel', target: 'pumpe', dependencyType: 'hard' as const, quorumGroup: 'strom', label: '' },
      { id: 'e3', source: 'netz', target: 'steuerung', dependencyType: 'hard' as const, label: '' },
      { id: 'e4', source: 'steuerung', target: 'pumpe', dependencyType: 'hard' as const, label: '' },
    ],
    events: [{ id: 'f', minute: 5, nodeId: 'netz', action: 'fail' as const }],
  };
  it('Diesel wird nicht wegen eines verworfenen Zwischenstands abgeschaltet', () => {
    const sim = simulate(sc);
    expect(statusAt(sim, 'pumpe', 5)).toBe('offline');
    expect(sim.states[1].diesel.reason).not.toMatch(/Überlast/);
    expect(statusAt(sim, 'diesel', 10)).not.toBe('offline');
    expect(sim.warnings).toEqual([]);
  });
});
