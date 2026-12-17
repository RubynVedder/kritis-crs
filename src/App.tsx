import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw, Upload } from 'lucide-react';
import type { BaseStatus, Scenario } from './types/kritis';
import { applyPreset, createWaterworksScenario, MODELS, PRESETS, type ModelId } from './data/waterworksScenario';
import { simulate, stateIndexAt } from './engine/cascadeEngine';
import { solve } from './engine/emergencyCoreSolver';
import { GraphView, LAYER_COLOR, LAYER_LABEL, type Layer } from './components/GraphView';
import { AnalysisPanel } from './components/AnalysisPanel';
import { fmtMin, STATUS_COLOR } from './lib/format';

const STORAGE_KEY = 'kritis-crs-v1';
const NEXT_STATUS: Record<BaseStatus, BaseStatus> = { online: 'degraded', degraded: 'offline', offline: 'online' };
const DEFAULT_LAYERS: Record<Layer, boolean> = { power: true, control: true, process: true };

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

const btn = 'inline-flex h-8 items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-slate-100';

export default function App() {
  const [scenario, setScenario] = useState<Scenario>(loadInitial);
  const [minute, setMinute] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const [highlightCore, setHighlightCore] = useState(false);
  const [layers, setLayers] = useState<Record<Layer, boolean>>(DEFAULT_LAYERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [model, setModel] = useState<ModelId>(() => (scenario.name.startsWith('Kühlkette') ? 'cold' : 'water'));
  const [layoutKey, setLayoutKey] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(scenario)); }, [scenario]);

  const sim = useMemo(() => simulate(scenario), [scenario]);
  const idx = stateIndexAt(sim, minute);
  const states = sim.states[idx];
  const solver = useMemo(() => solve(scenario, sim, sim.minutes[idx]), [scenario, sim, idx]);
  const H = scenario.horizonMinutes;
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
    setModel(PRESETS[i].model);
    setScenario({ ...applyPreset(PRESETS[i]), horizonMinutes: H });
    setMinute(0);
    setPlaying(false);
    setHighlightCore(false);
    setSelectedId(null);
    setActivePreset(PRESETS[i].id);
    flash(PRESETS[i].description);
  };

  /** Vollständiger Reset: Szenario, Zeit, Wiedergabe, Ereignisse, Lastabwurf, Auswahl, Ansicht, Layout, Speicher */
  const reset = (m: ModelId = model) => {
    const fresh = MODELS.find((x) => x.id === m)!.create();
    setModel(m);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    setScenario(fresh);
    setMinute(0);
    setPlaying(false);
    setSpeed(4);
    setSelectedId(null);
    setHighlightCore(false);
    setLayers(DEFAULT_LAYERS);
    setActivePreset(null);
    setLayoutKey((k) => k + 1);
    flash('Ausgangszustand wiederhergestellt: alle Störungen, Ereignisse und Lastabwürfe entfernt.');
  };

  const cycleStatus = (id: string) =>
    setScenario((s) => ({ ...s, nodes: s.nodes.map((n) => (n.id === id ? { ...n, status: NEXT_STATUS[n.status] } : n)) }));

  const applyRecommendation = () => {
    const before = solver.survivalBefore;
    setScenario((s) => ({ ...s, events: [...s.events, ...solver.recommendationEvents] }));
    setHighlightCore(true);
    flash(`Empfehlung angewendet ab t+${fmtMin(solver.minute)}: Verlust ${before === null ? '–' : 't+' + fmtMin(before)} → ${solver.survivalAfter === null ? 'hält bis Simulationsende' : 't+' + fmtMin(solver.survivalAfter)}`);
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
      setLayoutKey((k) => k + 1);
      flash('Szenario importiert.');
    } catch (e) {
      flash('Import fehlgeschlagen: ' + (e as Error).message);
    }
  };

  // ---- Kernleistung (KPI) ----
  const coreState = sim.coreNodeId ? states[sim.coreNodeId] : null;
  const all = Object.values(states);
  const manualCount = all.filter((s) => s.manualMode).length;
  const shedCount = all.filter((s) => s.status === 'shed').length;
  const disturbedCount = all.filter((s) => s.status !== 'online').length;
  const coreHeadline = !coreState ? '—'
    : coreState.status === 'offline' ? 'Ausgefallen'
    : coreState.status === 'buffering' ? 'Restpuffer'
    : manualCount || shedCount ? 'Notbetrieb'
    : disturbedCount ? 'Versorgt · Störung aktiv'
    : 'Normalbetrieb';
  const coreColor = !coreState ? '#64748b'
    : coreState.status === 'offline' ? STATUS_COLOR.offline
    : coreState.status === 'buffering' ? STATUS_COLOR.buffering
    : disturbedCount ? '#22d3ee' : STATUS_COLOR.online;
  const remaining = sim.coreLostMinute === null ? null : sim.coreLostMinute - sim.minutes[idx];

  return (
    <div className="flex min-h-full flex-col bg-[#0b1220] text-slate-200 lg:h-full">
      {/* Kopfzeile */}
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-800 bg-[#0d1526] px-4 py-2 lg:h-14 lg:flex-nowrap lg:py-0">
        <div className="flex items-center gap-2.5 pr-2">
          <img src={`${import.meta.env.BASE_URL}rubyn-ai-logo.svg`} alt="Rubyn AI" className="h-[22px] w-[22px] opacity-90" />
          <div className="flex items-baseline gap-2">
            <span className="text-[15px] font-semibold tracking-[0.14em] text-slate-100">KRITIS<span className="text-cyan-400">·</span>CRS</span>
            <span className="hidden text-[11px] text-slate-500 xl:inline">Cascade &amp; Resilience Simulator</span>
            <span className="text-[11px] text-slate-600">by Rubyn AI</span>
          </div>
        </div>
        <div className="hidden h-6 w-px bg-slate-800 lg:block" />
        <div className="flex flex-wrap items-center gap-1 lg:flex-nowrap">
          <select value={model} onChange={(e) => reset(e.target.value as ModelId)} title="Modell"
            className="mr-2 h-8 rounded border border-slate-700 bg-slate-900 px-2 text-xs text-slate-300">
            {MODELS.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
          </select>
          <span className="mr-1 text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">Szenario</span>
          {PRESETS.map((p, i) => p.model !== model ? null : (
            <button key={p.id} onClick={() => loadPreset(i)} title={p.description}
              className={`${btn} ${activePreset === p.id ? '!border-cyan-600 !text-cyan-200' : ''}`}>
              <span className="tabular-nums text-slate-500">{p.short}</span> {p.title}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1 lg:ml-auto lg:flex-nowrap">
          <button onClick={() => reset()} className={btn}><RotateCcw size={13} /> Zurücksetzen</button>
          <button onClick={exportJson} className={btn}><Download size={13} /> Export</button>
          <button onClick={() => fileRef.current?.click()} className={btn}><Upload size={13} /> Import</button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ''; }} />
        </div>
      </header>

      <div className="shrink-0 border-b border-slate-800 px-4 py-1.5 text-xs text-slate-400 lg:hidden">Am besten am PC oder im Querformat. Die Auswertung steht unter dem Schaubild.</div>

      {/* Zeitleiste */}
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-slate-800 bg-[#0d1526] px-4">
        <button onClick={() => { if (minute >= H) setMinute(0); setPlaying(!playing); }}
          className="flex h-8 w-8 items-center justify-center rounded border border-slate-600 bg-slate-800 text-slate-100 hover:border-cyan-500">
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <div className="w-20 shrink-0 font-mono lg:w-28 text-sm tabular-nums text-slate-100">t+{fmtMin(sim.minutes[idx])}</div>
        <div className="relative min-w-0 flex-1">
          <input type="range" min={0} max={H} step={scenario.stepMinutes} value={minute}
            onChange={(e) => { setMinute(Number(e.target.value)); setPlaying(false); }} className="relative z-10 w-full accent-cyan-500" />
          <div className="pointer-events-none absolute inset-x-1.5 -bottom-1 h-1">
            {[...new Set(sim.events.filter((e) => e.toStatus === 'offline').map((e) => e.minute))].map((m) => (
              <span key={m} className="absolute h-1 w-px bg-red-500" style={{ left: `${(m / H) * 100}%` }} />
            ))}
            {sim.coreLostMinute !== null && <span className="absolute -top-1 h-2 w-0.5 bg-red-400" style={{ left: `${(sim.coreLostMinute / H) * 100}%` }} />}
          </div>
        </div>
        <span className="hidden w-10 text-right text-xs sm:inline tabular-nums text-slate-500">{fmtMin(H)}</span>
        <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="h-8 rounded border border-slate-700 bg-slate-900 px-2 text-xs" title="Geschwindigkeit">
          {[1, 2, 4, 8, 16].map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>
        <select value={H} onChange={(e) => { const h = Number(e.target.value); setScenario((s) => ({ ...s, horizonMinutes: h })); setMinute((m) => Math.min(m, h)); }} className="h-8 rounded border border-slate-700 bg-slate-900 px-2 text-xs" title="Zeitraum">
          <option value={480}>8 h</option><option value={1440}>24 h</option><option value={4320}>72 h</option>
        </select>
      </div>

      <div className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
        <main className="relative flex h-[75vh] min-h-[420px] min-w-0 shrink-0 flex-col lg:h-auto lg:min-h-0 lg:flex-1 lg:shrink">
          {/* Steuer-Panel links oben */}
          <div className="relative z-10 shrink-0 overflow-hidden border-b border-slate-700 bg-[#0d1526]/95 lg:absolute lg:left-3 lg:top-3 lg:w-60 lg:rounded-md lg:border">
            <div className="border-b border-slate-800 px-3 py-2.5">
              <div className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">Kernleistung · {scenario.nodes.find((n) => n.isCoreService)?.name ?? '—'}</div>
              <div className="mt-1 flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: coreColor }} />
                <span className="text-[15px] font-semibold" style={{ color: coreColor }}>{coreHeadline}</span>
              </div>
              <div className="mt-1.5 text-xs tabular-nums text-slate-400">
                {remaining === null ? <>Hält bis Simulationsende (&gt; {fmtMin(H)})</>
                  : remaining > 0 ? <>Verlust in <span className="font-semibold text-slate-100">{fmtMin(remaining)}</span> · t+{fmtMin(sim.coreLostMinute!)}</>
                  : <>Ausgefallen seit t+{fmtMin(sim.coreLostMinute!)}</>}
              </div>
              {(manualCount > 0 || shedCount > 0 || disturbedCount > 0) && (
                <div className="mt-2 flex flex-wrap gap-1 text-[10px] tabular-nums">
                  {disturbedCount > 0 && <span className="rounded-sm border border-slate-700 px-1.5 py-px text-slate-400">{disturbedCount} gestört</span>}
                  {manualCount > 0 && <span className="rounded-sm border border-amber-700/70 px-1.5 py-px text-amber-300">{manualCount} Handbetrieb</span>}
                  {shedCount > 0 && <span className="rounded-sm border border-slate-600 px-1.5 py-px text-slate-300">{shedCount} abgeworfen</span>}
                </div>
              )}
            </div>
            <div className="hidden space-y-1.5 px-3 py-2.5 text-xs lg:block">
              <div className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">Ebenen</div>
              {(Object.keys(LAYER_LABEL) as Layer[]).map((l) => (
                <label key={l} className="flex cursor-pointer items-center gap-2 text-slate-300">
                  <input type="checkbox" checked={layers[l]} onChange={(e) => setLayers({ ...layers, [l]: e.target.checked })} className="accent-cyan-500" />
                  <span className="h-0.5 w-4" style={{ background: LAYER_COLOR[l] }} />
                  {LAYER_LABEL[l]}
                </label>
              ))}
              <div className="!mt-2.5 border-t border-slate-800 pt-2.5">
                <label className="flex cursor-pointer items-center gap-2 text-slate-300">
                  <input type="checkbox" checked={highlightCore} onChange={(e) => setHighlightCore(e.target.checked)} className="accent-cyan-500" />
                  Fokus: Notbetriebs-Kern
                </label>
              </div>
            </div>
          </div>
          <Legend />
          <div className="min-h-0 flex-1">
          <GraphView
            scenario={scenario}
            states={states}
            solver={solver}
            highlightCore={highlightCore}
            layers={layers}
            selectedId={selectedId}
            layoutKey={layoutKey}
            onSelect={setSelectedId}
            onCycleStatus={cycleStatus}
          />
          </div>
          {toast && (
            <div className="toast absolute bottom-4 left-1/2 z-20 max-w-xl -translate-x-1/2 rounded-md border border-slate-600 bg-[#0d1526] px-4 py-2.5 text-sm text-slate-200 shadow-xl">{toast}</div>
          )}
        </main>
        <aside className="flex h-[90vh] w-full shrink-0 flex-col lg:h-auto lg:w-[420px] 2xl:w-[480px]">
          <div className="min-h-0 flex-1">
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
          </div>
          <div className="shrink-0 border-l border-t border-slate-800 bg-[#0d1526] px-4 py-1.5 text-[11px] text-slate-400">
            <a className="hover:text-cyan-300" href="https://rubynvedder.github.io/impressum/">Impressum</a> · <a className="hover:text-cyan-300" href="https://rubynvedder.github.io/datenschutz/">Datenschutz</a>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Legend() {
  const items: [string, string][] = [[STATUS_COLOR.online, 'Online'], [STATUS_COLOR.degraded, 'Eingeschränkt'], [STATUS_COLOR.buffering, 'Puffer läuft'], [STATUS_COLOR.offline, 'Offline'], [STATUS_COLOR.shed, 'Abgeworfen']];
  return (
    <div className="legend absolute bottom-3 left-3 z-10 hidden items-center gap-4 rounded-md border border-slate-800 bg-[#0d1526]/95 px-3 py-1.5 text-[11px] text-slate-400 lg:flex">
      {items.map(([c, l]) => (
        <span key={l} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: c }} />{l}</span>
      ))}
      <span className="h-3 w-px bg-slate-700" />
      <span className="flex items-center gap-1.5"><span className="h-px w-4 bg-slate-400" />hart</span>
      <span className="flex items-center gap-1.5"><span className="w-4 border-t border-dashed border-slate-400" />weich</span>
      <span className="text-slate-500">Doppelklick: Status</span>
    </div>
  );
}
