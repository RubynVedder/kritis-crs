import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw, Upload, Waves } from 'lucide-react';
import type { BaseStatus, Scenario } from './types/kritis';
import { applyPreset, createWaterworksScenario, PRESETS } from './data/waterworksScenario';
import { simulate, stateIndexAt } from './engine/cascadeEngine';
import { solve } from './engine/emergencyCoreSolver';
import { GraphView } from './components/GraphView';
import { AnalysisPanel } from './components/AnalysisPanel';
import { fmtMin } from './lib/format';

const STORAGE_KEY = 'kritis-crs-v1';
const NEXT_STATUS: Record<BaseStatus, BaseStatus> = { online: 'degraded', degraded: 'offline', offline: 'online' };

function loadInitial(): Scenario {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return validate(JSON.parse(raw));
  } catch { /* ignorieren → Standard */ }
  return createWaterworksScenario();
}

function validate(x: unknown): Scenario {
  const s = x as Scenario;
  if (!s || !Array.isArray(s.nodes) || !Array.isArray(s.edges)) throw new Error('Keine gültige Szenario-Datei (nodes/edges fehlen).');
  for (const n of s.nodes) if (typeof n.id !== 'string' || typeof n.name !== 'string') throw new Error('Knoten ohne id/name.');
  return { name: s.name ?? 'Importiertes Szenario', description: s.description, nodes: s.nodes, edges: s.edges, events: Array.isArray(s.events) ? s.events : [], horizonMinutes: s.horizonMinutes || 480, stepMinutes: s.stepMinutes || 5 };
}

export default function App() {
  const [scenario, setScenario] = useState<Scenario>(loadInitial);
  const [minute, setMinute] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const [highlightCore, setHighlightCore] = useState(false);
  const [showPower, setShowPower] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(scenario)); }, [scenario]);

  const sim = useMemo(() => simulate(scenario), [scenario]);
  const idx = stateIndexAt(sim, minute);
  const states = sim.states[idx];
  const solver = useMemo(() => solve(scenario, sim, sim.minutes[idx]), [scenario, sim, idx]);
  const H = scenario.horizonMinutes;
  // für Vorführungen/Tests lesbar
  (window as unknown as Record<string, unknown>).__kritisSim = sim;

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setMinute((m) => {
        const n = m + scenario.stepMinutes;
        if (n >= H) { setPlaying(false); return H; }
        return n;
      });
    }, 1000 / speed);
    return () => clearInterval(timer);
  }, [playing, speed, H, scenario.stepMinutes]);

  const flash = (msg: string) => { setToast(msg); setTimeout(() => setToast(null), 3500); };

  const loadPreset = (i: number) => {
    setScenario({ ...applyPreset(PRESETS[i]), horizonMinutes: H });
    setMinute(0);
    setPlaying(false);
    setHighlightCore(false);
    flash(PRESETS[i].description + ' – ▶ startet den Zeitablauf.');
  };

  const reset = () => {
    setScenario(createWaterworksScenario());
    setMinute(0);
    setPlaying(false);
    setSelectedId(null);
  };

  const cycleStatus = (id: string) =>
    setScenario((s) => ({ ...s, nodes: s.nodes.map((n) => (n.id === id ? { ...n, status: NEXT_STATUS[n.status] } : n)) }));

  const applyRecommendation = () => {
    const before = solver.survivalBefore;
    setScenario((s) => ({ ...s, events: [...s.events, ...solver.recommendationEvents] }));
    setHighlightCore(true);
    flash(`Empfehlung angewendet ab t+${fmtMin(solver.minute)}: Kernleistung-Verlust ${before === null ? '–' : 't+' + fmtMin(before)} → ${solver.survivalAfter === null ? 'hält bis Simulationsende' : 't+' + fmtMin(solver.survivalAfter)}`);
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(scenario, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${scenario.name.replace(/[^\wäöüÄÖÜß-]+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (file: File) => {
    try {
      setScenario(validate(JSON.parse(await file.text())));
      setMinute(0);
      flash('Szenario importiert.');
    } catch (e) {
      flash('Import fehlgeschlagen: ' + (e as Error).message);
    }
  };

  const coreState = sim.coreNodeId ? states[sim.coreNodeId] : null;
  const manualCount = Object.values(states).filter((s) => s.manualMode).length;
  const shedCount = Object.values(states).filter((s) => s.status === 'shed').length;
  const disturbedCount = Object.values(states).filter((s) => s.status !== 'online').length;
  const coreHeadline = !coreState
    ? '—'
    : coreState.status === 'offline'
      ? 'Ausgefallen'
      : coreState.status === 'buffering'
        ? 'Läuft auf Restpuffer'
        : manualCount || shedCount
          ? 'Notbetrieb'
          : disturbedCount
            ? 'Versorgt – Störung im Hintergrund'
            : 'Normalbetrieb';
  const coreDetail = [
    manualCount ? `${manualCount}× Handbetrieb` : '',
    shedCount ? `${shedCount}× Lastabwurf` : '',
    disturbedCount ? `${disturbedCount} Knoten gestört` : '',
  ].filter(Boolean).join(' · ');
  const tone = coreState?.status === 'offline' ? 'red' : coreState?.status === 'buffering' ? 'orange' : manualCount || shedCount || disturbedCount ? 'cyan' : 'green';
  const toneCls = {
    red: 'border-red-500/60 from-red-950/90 to-slate-900/90 text-red-300',
    orange: 'border-orange-500/60 from-orange-950/90 to-slate-900/90 text-orange-300',
    cyan: 'border-cyan-500/50 from-cyan-950/80 to-slate-900/90 text-cyan-300',
    green: 'border-emerald-500/50 from-emerald-950/80 to-slate-900/90 text-emerald-300',
  }[tone];
  const remaining = sim.coreLostMinute === null ? null : sim.coreLostMinute - sim.minutes[idx];

  return (
    <div className="flex h-full flex-col">
      {/* Top-Bar */}
      <header className="flex flex-wrap items-center gap-3 border-b border-cyan-900/40 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 px-4 py-2.5 shadow-lg shadow-black/40">
        <div className="flex items-center gap-2">
          <div className="rounded-lg bg-cyan-500/15 p-1.5 ring-1 ring-cyan-500/40"><Waves className="text-cyan-300" size={20} /></div>
          <div>
            <div className="text-sm font-bold tracking-[0.2em] text-slate-100">KRITIS<span className="text-cyan-400">·</span>CRS</div>
            <div className="text-[10px] text-slate-400">Cascade & Resilience Simulator · {scenario.name}</div>
          </div>
        </div>
        <div className="flex gap-1">
          {PRESETS.map((p, i) => (
            <button key={p.id} onClick={() => loadPreset(i)} title={p.description}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/70 px-2.5 py-1.5 text-xs text-slate-200 transition hover:border-cyan-500 hover:bg-cyan-950/50 hover:text-cyan-100">
              <span className="flex h-4 w-4 items-center justify-center rounded bg-cyan-500/20 text-[10px] font-bold text-cyan-300">{p.short}</span> {p.title}
            </button>
          ))}
        </div>
        <div className="flex gap-1">
          <button onClick={reset} className="flex items-center gap-1 rounded-lg bg-slate-800/70 px-2.5 py-1.5 text-xs text-slate-300 transition hover:bg-slate-700 hover:text-white"><RotateCcw size={13} /> Alles zurücksetzen</button>
          <button onClick={exportJson} className="flex items-center gap-1 rounded-lg bg-slate-800/70 px-2.5 py-1.5 text-xs text-slate-300 transition hover:bg-slate-700 hover:text-white"><Download size={13} /> Export</button>
          <button onClick={() => fileRef.current?.click()} className="flex items-center gap-1 rounded-lg bg-slate-800/70 px-2.5 py-1.5 text-xs text-slate-300 transition hover:bg-slate-700 hover:text-white"><Upload size={13} /> Import</button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ''; }} />
        </div>
        {/* Zeitsteuerung */}
        <div className="flex min-w-[420px] flex-1 items-center gap-2 rounded-xl border border-slate-700/70 bg-slate-950/80 px-3 py-2 shadow-inner">
          <button onClick={() => { if (minute >= H) setMinute(0); setPlaying(!playing); }} className="rounded-full bg-cyan-500 p-1.5 text-slate-950 shadow-[0_0_12px_rgba(34,211,238,.5)] transition hover:bg-cyan-400">
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <span className="w-32 whitespace-nowrap font-mono text-sm font-bold text-cyan-300">t+{fmtMin(sim.minutes[idx])}</span>
          <div className="relative flex-1">
            <input type="range" min={0} max={H} step={scenario.stepMinutes} value={minute} onChange={(e) => { setMinute(Number(e.target.value)); setPlaying(false); }} className="relative z-10 w-full accent-cyan-500" />
            <div className="pointer-events-none absolute inset-x-1.5 -bottom-1.5 h-1.5">
              {[...new Set(sim.events.filter((e) => e.toStatus === 'offline').map((e) => e.minute))].map((m) => (
                <span key={m} className="absolute h-1.5 w-0.5 rounded bg-red-500/80" style={{ left: `${(m / H) * 100}%` }} title={`Ausfälle bei t+${fmtMin(m)}`} />
              ))}
              {sim.coreLostMinute !== null && (
                <span className="absolute -top-0.5 h-2.5 w-1 rounded bg-red-400 shadow-[0_0_6px_#f87171]" style={{ left: `${(sim.coreLostMinute / H) * 100}%` }} />
              )}
            </div>
          </div>
          <span className="text-xs text-slate-400">{fmtMin(H)}</span>
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="rounded bg-slate-800 px-1 text-xs" title="Wiedergabe-Geschwindigkeit (Schritte pro Sekunde)">
            {[1, 2, 4, 8, 16].map((s) => <option key={s} value={s}>{s}×</option>)}
          </select>
          <select value={H} onChange={(e) => { const h = Number(e.target.value); setScenario((s) => ({ ...s, horizonMinutes: h })); setMinute((m) => Math.min(m, h)); }} className="rounded bg-slate-800 px-1 text-xs" title="Simulationszeitraum">
            <option value={480}>8 h</option><option value={1440}>24 h</option><option value={4320}>72 h</option>
          </select>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Graph */}
        <main className="relative w-[65%] min-w-0 bg-[radial-gradient(ellipse_at_center,_#0f1b2d_0%,_#020617_75%)]">
          <div className="absolute left-3 top-3 z-10 flex flex-col gap-2">
            <div className={`w-64 rounded-xl border bg-gradient-to-br px-4 py-3 shadow-xl backdrop-blur ${toneCls}`}>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">Kernleistung Trinkwasser</div>
              <div className="mt-0.5 text-lg font-bold">{coreHeadline}</div>
              {coreDetail && <div className="text-[11px] text-slate-400">{coreDetail}</div>}
              <div className="mt-2 border-t border-white/10 pt-2 text-xs text-slate-300">
                {remaining === null ? (
                  <>Hält bis Simulationsende <b className="text-slate-100">(&gt; {fmtMin(H)})</b></>
                ) : remaining > 0 ? (
                  <>Ausfall in <b className="font-mono text-base text-slate-100">{fmtMin(remaining)}</b> (t+{fmtMin(sim.coreLostMinute!)})</>
                ) : (
                  <>Ausgefallen seit t+{fmtMin(sim.coreLostMinute!)}</>
                )}
              </div>
            </div>
            <label className="flex w-64 cursor-pointer items-center gap-2 rounded-xl border border-slate-700/70 bg-slate-900/85 px-3 py-1.5 text-xs backdrop-blur">
              <input type="checkbox" checked={highlightCore} onChange={(e) => setHighlightCore(e.target.checked)} className="accent-cyan-500" />
              Notbetriebs-Kern hervorheben
            </label>
            <label className="flex w-64 cursor-pointer items-center gap-2 rounded-xl border border-slate-700/70 bg-slate-900/85 px-3 py-1.5 text-xs backdrop-blur">
              <input type="checkbox" checked={showPower} onChange={(e) => setShowPower(e.target.checked)} className="accent-amber-500" />
              Stromversorgungs-Kanten zeigen
            </label>
          </div>
          <Legend />
          <GraphView
            scenario={scenario}
            states={states}
            solver={solver}
            highlightCore={highlightCore}
            showPower={showPower}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onCycleStatus={cycleStatus}
          />
          {toast && (
            <div className="absolute bottom-4 left-1/2 z-20 max-w-xl -translate-x-1/2 rounded-xl border border-cyan-500/50 bg-slate-900/95 px-4 py-2.5 text-sm text-cyan-100 shadow-2xl shadow-cyan-950 backdrop-blur">{toast}</div>
          )}
        </main>
        {/* Analyse */}
        <aside className="w-[35%] min-w-[360px]">
          <AnalysisPanel
            scenario={scenario}
            sim={sim}
            solver={solver}
            minute={sim.minutes[idx]}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onApplyRecommendation={applyRecommendation}
            onChange={(fn) => setScenario(fn)}
            onJump={(m) => { setMinute(m); setPlaying(false); }}
          />
        </aside>
      </div>
    </div>
  );
}

function Legend() {
  const items: [string, string][] = [['#22c55e', 'Online'], ['#eab308', 'Eingeschränkt'], ['#f97316', 'Puffer läuft'], ['#ef4444', 'Offline'], ['#64748b', 'Abgeworfen'], ['#22d3ee', 'Notbetriebs-Kern']];
  return (
    <div className="absolute right-3 top-3 z-10 flex flex-col gap-1 rounded-xl border border-slate-700/70 bg-slate-900/85 px-3 py-2 text-[11px] text-slate-300 backdrop-blur">
      {items.map(([c, l]) => (
        <div key={l} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />{l}</div>
      ))}
      <div className="flex items-center gap-2"><span className="text-red-400">⚠</span>SPOF</div>
      <div className="mt-1 text-slate-500">— hart · - - weich<br />Klick: Details · Doppelklick: Status</div>
    </div>
  );
}
