import { describe, expect, it } from 'vitest';
import { applyPreset, createWaterworksScenario, PRESETS } from '../data/waterworksScenario';
import { simulate } from './cascadeEngine';
import { solve } from './emergencyCoreSolver';

describe('Rollback / Reset', () => {
  it('Presets und Empfehlungen verändern die Vorlage nicht', () => {
    const pristine = JSON.stringify(createWaterworksScenario());
    for (const p of PRESETS) {
      const sc = applyPreset(p);
      const sim = simulate(sc);
      const r = solve(sc, sim, 0);
      sc.events.push(...r.recommendationEvents);
      sc.nodes[0].status = 'degraded';
      simulate(sc);
    }
    expect(JSON.stringify(createWaterworksScenario())).toBe(pristine);
  });
  it('Ausgangszustand nach Reset = Normalbetrieb ohne Ereignisse', () => {
    const sc = createWaterworksScenario();
    expect(sc.events).toHaveLength(0);
    expect(sc.nodes.every((n) => n.status === 'online')).toBe(true);
    const sim = simulate(sc);
    expect(sim.events).toHaveLength(0);
    expect(sim.states.every((st) => Object.values(st).every((s) => s.status === 'online' && !s.manualMode))).toBe(true);
    expect(sim.emergency.diesel.start).toBeNull();
  });
  it('Lastabwurf-Ereignisse entfernen → Simulation identisch zur Störung ohne Eingriff', () => {
    const sc = applyPreset(PRESETS[1]);
    const base = JSON.stringify(simulate(sc));
    const r = solve(sc, simulate(sc), 0);
    const withRec = { ...sc, events: [...r.recommendationEvents] };
    expect(JSON.stringify(simulate(withRec))).not.toBe(base);
    expect(JSON.stringify(simulate({ ...withRec, events: [] }))).toBe(base);
  });
});
