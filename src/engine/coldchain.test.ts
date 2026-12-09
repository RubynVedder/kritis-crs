import { describe, expect, it } from 'vitest';
import { applyPreset, PRESETS } from '../data/waterworksScenario';
import { simulate } from './cascadeEngine';
import { solve } from './emergencyCoreSolver';

const run = (id: string) => { const sc = applyPreset(PRESETS.find((p) => p.id === id)!); return { sc, sim: simulate(sc) }; };

describe('Kühlkette unter Fernangriff', () => {
  it('ohne Sicherheitsgrenze: Kühlkette nach 60 min verloren', () => {
    const { sim } = run('k1');
    expect(sim.coreLostMinute).toBe(60);
    const ev = sim.events.find((e) => e.nodeId === 'ctrl_a' && e.toStatus === 'offline');
    expect(ev?.minute).toBe(0);
    expect(ev?.reason).toContain('Manipuliert per Fernzugriff');
  });
  it('mit lokaler Sicherheitsgrenze: Befehl blockiert, Kühlkette hält', () => {
    const { sim } = run('k2');
    expect(sim.coreLostMinute).toBeNull();
    const last = sim.states[sim.states.length - 1];
    expect(last.ctrl_a.status).toBe('degraded');
    expect(last.ctrl_a.reason).toContain('Sicherheitsgrenze');
  });
  it('Alarm + Handbetrieb nach 40 min rettet die Kühlkette', () => {
    const { sim } = run('k3');
    expect(sim.coreLostMinute).toBeNull();
    expect(sim.states[sim.states.length - 1].room_a.status).toBe('online');
  });
  it('Notbetriebs-Analyse empfiehlt Handbetrieb an beiden Reglern, ohne Lastabwurf', () => {
    const { sc, sim } = run('k1');
    for (const t of [0, 30]) {
      const r = solve(sc, sim, t);
      expect(r.manualSteps.map((m) => m.nodeId).sort()).toEqual(['ctrl_a', 'ctrl_b']);
      expect(r.shed).toEqual([]);
      expect(r.survivalAfter).toBeNull();
    }
  });
  it('Wiederherstellung hebt die Manipulation auf', () => {
    const sc = applyPreset(PRESETS.find((p) => p.id === 'k1')!);
    sc.events.push({ id: 'r1', minute: 20, nodeId: 'ctrl_a', action: 'restore' }, { id: 'r2', minute: 20, nodeId: 'ctrl_b', action: 'restore' });
    expect(simulate(sc).coreLostMinute).toBeNull();
  });
});
