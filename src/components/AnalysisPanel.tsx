import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Hand, Pencil, Plus, ShieldCheck, Trash2, Zap } from 'lucide-react';
import type { BaseStatus, EventAction, KritisEdge, KritisNode, Scenario, SimulationResult, SolverResult } from '../types/kritis';
import { ACTION_LABEL, fmtMin, fmtSurvival, SECTOR_LABEL, STATUS_COLOR, STATUS_LABEL } from '../lib/format';

type Tab = 'chronik' | 'kern' | 'editor';

interface Props {
  scenario: Scenario;
  sim: SimulationResult;
  solver: SolverResult;
  minute: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onApplyRecommendation: () => void;
  onChange: (fn: (s: Scenario) => Scenario) => void;
  onJump: (minute: number) => void;
}


export function AnalysisPanel(p: Props) {
  const [tab, setTab] = useState<Tab>('kern');
  const tabs: { id: Tab; label: string; icon: typeof Clock }[] = [
    { id: 'kern', label: 'Notbetrieb', icon: ShieldCheck },
    { id: 'chronik', label: 'Kaskade', icon: Clock },
    { id: 'editor', label: 'Editor', icon: Pencil },
  ];
  return (
    <div className="flex h-full flex-col border-l border-slate-800 bg-[#0d1526]">
      <div className="flex h-11 shrink-0 border-b border-slate-800">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`relative flex flex-1 items-center justify-center gap-1.5 text-xs font-medium transition-colors ${tab === t.id ? 'text-slate-100' : 'text-slate-500 hover:text-slate-300'}`}
          >
            <t.icon size={14} /> {t.label}
            {tab === t.id && <span className="absolute inset-x-6 bottom-0 h-0.5 bg-cyan-500" />}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto p-4 text-sm">
        {tab === 'chronik' && <Chronik {...p} />}
        {tab === 'kern' && <Kern {...p} />}
        {tab === 'editor' && <Editor {...p} />}
      </div>
    </div>
  );
}

const nameOf = (sc: Scenario, id: string | null) => sc.nodes.find((n) => n.id === id)?.name ?? id ?? '';

function H3({ children }: { children: React.ReactNode }) {
  return <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">{children}</div>;
}

function StatusChip({ s }: { s: keyof typeof STATUS_LABEL }) {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium" style={{ color: STATUS_COLOR[s] }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_COLOR[s] }} />
      {STATUS_LABEL[s]}
    </span>
  );
}

// ---------------- Kaskade: gruppiert nach Zeitpunkt, Ursache → Wirkung ----------------
function Chronik({ scenario, sim, minute, onJump, onSelect }: Props) {
  if (sim.events.length === 0) return <Empty text="Keine Zustandswechsel – Normalbetrieb. Szenario wählen oder Knoten per Doppelklick stören." />;
  const groups = new Map<number, typeof sim.events>();
  for (const e of sim.events) { if (!groups.has(e.minute)) groups.set(e.minute, []); groups.get(e.minute)!.push(e); }
  const roots = [...new Set(sim.events.flatMap((e) => e.rootCauseIds))];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        <Kpi label="Grundursachen" value={String(roots.length)} />
        <Kpi label="Zustandswechsel" value={String(sim.events.length)} />
        <Kpi label="Kern verloren" value={sim.coreLostMinute === null ? '—' : `t+${fmtMin(sim.coreLostMinute)}`} tone={sim.coreLostMinute === null ? undefined : STATUS_COLOR.offline} />
      </div>
      {sim.warnings.length > 0 && (
        <div className="rounded-sm border border-amber-700 bg-amber-950/40 p-2 text-xs text-amber-200">
          <b>Unsicheres Ergebnis:</b> {sim.warnings.length} Zeitschritt(e) ohne stabilen Zustand.
          <ul className="mt-1 list-disc pl-4">{sim.warnings.slice(0, 5).map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}
      {roots.length > 0 && (
        <div>
          <H3>Grundursachen</H3>
          <div className="flex flex-wrap gap-1">
            {roots.map((r) => (
              <button key={r} onClick={() => onSelect(r)} className="rounded-sm border border-red-900 bg-red-950/40 px-2 py-0.5 text-xs text-red-200 hover:border-red-700">{nameOf(scenario, r)}</button>
            ))}
          </div>
        </div>
      )}
      <div>
        <H3>Verlauf</H3>
        <ol className="relative space-y-3 border-l border-slate-800 pl-4">
          {[...groups.entries()].map(([m, evs]) => {
            const future = m > minute;
            return (
              <li key={m} className={future ? 'opacity-40' : ''}>
                <span className={`absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full border-2 border-[#0d1526] ${future ? 'bg-slate-600' : 'bg-cyan-500'}`} />
                <button onClick={() => onJump(m)} className="font-mono text-xs tabular-nums text-slate-400 hover:text-cyan-300">t+{fmtMin(m)}</button>
                <div className="mt-1 space-y-1">
                  {evs.map((e, i) => (
                    <div key={i} onClick={() => { onJump(e.minute); onSelect(e.nodeId); }}
                      className="cursor-pointer rounded border border-slate-800 bg-[#111827] px-2.5 py-1.5 hover:border-slate-600">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium text-slate-100">{nameOf(scenario, e.nodeId)}</span>
                        <span className="flex shrink-0 items-center gap-1.5 text-[11px]"><StatusChip s={e.fromStatus} /><span className="text-slate-600">→</span><StatusChip s={e.toStatus} /></span>
                      </div>
                      {e.triggeredByNodeId && (
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Ursache: <span className="text-slate-300">{nameOf(scenario, e.triggeredByNodeId)}</span>
                          {e.rootCauseIds.length > 0 && !(e.rootCauseIds.length === 1 && e.rootCauseIds[0] === e.triggeredByNodeId) && (
                            <> · Grundursache: <span className="text-slate-300">{e.rootCauseIds.map((r) => nameOf(scenario, r)).join(', ')}</span></>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded border border-slate-800 bg-[#111827] px-2.5 py-2">
      <div className="text-[10px] uppercase tracking-[0.08em] text-slate-500">{label}</div>
      <div className="mt-0.5 text-[17px] font-semibold tabular-nums leading-tight" style={{ color: tone ?? '#f1f5f9' }}>{value}</div>
      {sub && <div className="text-[10px] tabular-nums text-slate-500">{sub}</div>}
    </div>
  );
}

// ---------------- Notbetrieb: Lage, Engpässe, Maßnahmen mit Wirkung ----------------
function Kern({ scenario, solver, onApplyRecommendation, onSelect }: Props) {
  const H = scenario.horizonMinutes;
  if (!solver.active) return <Empty text={solver.message || 'Keine Störung.'} />;
  const improves = solver.recommendationEvents.length > 0;
  const val = (m: number | null) => (m === null ? H : m);
  const gain = improves ? val(solver.survivalAfter) - val(solver.survivalBefore) : 0;
  const em = solver.emergency.find((e) => e.before.start !== null || e.after.start !== null);
  const range = (r?: { start: number | null; end: number | null }) =>
    !r || r.start === null ? '—' : r.end === r.start ? 'Überlast' : r.end === null ? `> ${fmtMin(H - r.start)}` : fmtMin(r.end - r.start);
  const shedKw = solver.shed.reduce((a, s) => a + s.savedKw, 0);

  return (
    <div className="space-y-5">
      <div>
        <H3>Lage ab t+{fmtMin(solver.minute)}</H3>
        <div className="grid grid-cols-2 gap-2">
          <Kpi label="Kernverlust aktuell" value={fmtSurvival(solver.survivalBefore, H)} tone={solver.survivalBefore === null ? STATUS_COLOR.online : STATUS_COLOR.offline} />
          <Kpi label="Mit Empfehlung" value={improves ? fmtSurvival(solver.survivalAfter, H) : '—'} tone={improves ? '#22d3ee' : '#64748b'} sub={improves ? `+${fmtMin(gain)}${solver.survivalAfter === null ? ' (mind.)' : ''} gewonnen` : undefined} />
          {em && <Kpi label="Notstrom-Reichweite" value={range(em.before)} sub={improves ? `mit Empfehlung: ${range(em.after)}` : undefined} />}
          <Kpi label="Single Points of Failure" value={String(solver.spofNodeIds.length)} tone={solver.spofNodeIds.length ? STATUS_COLOR.offline : undefined} />
        </div>
        <p className="mt-2 text-xs text-slate-400">{solver.message}</p>
      </div>

      {improves && (
        <div>
          <H3>Empfohlene Maßnahmen</H3>
          <div className="overflow-hidden rounded border border-slate-800">
            {solver.shed.map((s) => (
              <div key={s.nodeId} className="flex items-center justify-between border-b border-slate-800 bg-[#111827] px-3 py-2 text-[13px] last:border-0">
                <span className="flex items-center gap-2"><Zap size={13} className="text-amber-500" /> Abschalten: {nameOf(scenario, s.nodeId)}</span>
                <span className="tabular-nums text-slate-400">−{s.savedKw} kW</span>
              </div>
            ))}
            {solver.manualSteps.map((st) => (
              <div key={st.nodeId} className="border-b border-slate-800 bg-[#111827] px-3 py-2 last:border-0">
                <div className="flex items-center gap-2 text-[13px]"><Hand size={13} className="text-amber-500" /> {st.order}. Handbetrieb: {nameOf(scenario, st.nodeId)}</div>
                <div className="mt-0.5 pl-[21px] text-[11px] text-slate-500">{st.note}</div>
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[11px] tabular-nums text-slate-500">
            <span>{shedKw > 0 ? `Lastabwurf gesamt −${shedKw} kW` : 'Kein Lastabwurf'}</span>
            <span>Zeitgewinn Kernleistung +{fmtMin(gain)}</span>
          </div>
        </div>
      )}

      <div>
        <H3>Engpässe (SPOF)</H3>
        {solver.spofNodeIds.length === 0 ? <div className="text-xs text-slate-500">Keine – jeder Kern-Knoten hat Ersatz.</div> : (
          <div className="flex flex-wrap gap-1">
            {solver.spofNodeIds.map((id) => (
              <button key={id} onClick={() => onSelect(id)} className="rounded-sm border border-red-900 bg-red-950/40 px-2 py-0.5 text-xs text-red-200 hover:border-red-700">
                <AlertTriangle size={11} className="mr-1 inline" />{nameOf(scenario, id)}
              </button>
            ))}
          </div>
        )}
      </div>

      <div>
        <H3>Minimaler Notbetriebs-Kern</H3>
        <div className="flex flex-wrap gap-1">
          {solver.coreNodeIds.map((id) => (
            <button key={id} onClick={() => onSelect(id)} className="rounded-sm border border-cyan-900 bg-cyan-950/30 px-2 py-0.5 text-xs text-cyan-200 hover:border-cyan-700">{nameOf(scenario, id)}</button>
          ))}
          {solver.coreNodeIds.length === 0 && <span className="text-xs text-red-400">Kein tragfähiger Pfad.</span>}
        </div>
      </div>

      <button
        disabled={!improves}
        onClick={onApplyRecommendation}
        className="flex h-10 w-full items-center justify-center gap-2 rounded bg-cyan-600 text-sm font-semibold text-white transition-colors hover:bg-cyan-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
      >
        <CheckCircle2 size={16} /> Notbetriebs-Empfehlung anwenden
      </button>
      <p className="text-[11px] text-slate-600">Trainings- und Analysewerkzeug mit Beispielwerten – keine zertifizierte Risikoanalyse.</p>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="rounded border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">{text}</div>;
}

// ---------------- Editor ----------------

const inputCls = 'w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-[11px] text-slate-400">
      {label}
      <div className="mt-0.5">{children}</div>
    </label>
  );
}

function num(v: string): number | undefined {
  if (v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function Editor({ scenario, selectedId, onSelect, onChange, minute }: Props) {
  const node = scenario.nodes.find((n) => n.id === selectedId);
  const upd = (patch: Partial<KritisNode>) =>
    onChange((s) => ({ ...s, nodes: s.nodes.map((n) => (n.id === selectedId ? { ...n, ...patch } : n)) }));
  const updEdge = (id: string, patch: Partial<KritisEdge>) =>
    onChange((s) => ({ ...s, edges: s.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));

  const [newEdge, setNewEdge] = useState({ source: '', target: '', dependencyType: 'hard' as 'hard' | 'soft', label: '' });
  const [newEvent, setNewEvent] = useState({ minute: 60, nodeId: '', action: 'restore' as EventAction });

  const addNode = () => {
    const id = 'n_' + Date.now().toString(36);
    onChange((s) => ({
      ...s,
      nodes: [...s.nodes, { id, name: 'Neuer Knoten', sector: 'it_ot', isCoreService: false, status: 'online', bufferMinutes: 0, powerDrawKw: 0, emergencyPowerDrawKw: 0, manualFallbackPossible: false }],
    }));
    onSelect(id);
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <button onClick={addNode} className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700"><Plus size={13} /> Knoten hinzufügen</button>
      </div>

      {!node && <Empty text="Knoten im Graphen anklicken, um ihn zu bearbeiten. Doppelklick schaltet Online → Eingeschränkt → Offline." />}

      {node && (
        <div className="space-y-2 rounded-lg border border-slate-800 p-3">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-cyan-300">{node.name}</div>
            <button
              onClick={() => { onChange((s) => ({ ...s, nodes: s.nodes.filter((n) => n.id !== node.id), edges: s.edges.filter((e) => e.source !== node.id && e.target !== node.id), events: s.events.filter((e) => e.nodeId !== node.id) })); onSelect(null); }}
              className="flex items-center gap-1 text-xs text-red-400 hover:text-red-300"
            ><Trash2 size={12} /> Löschen</button>
          </div>
          <div className="flex gap-1">
            {(['online', 'degraded', 'offline'] as BaseStatus[]).map((s) => (
              <button key={s} onClick={() => upd({ status: s })}
                className={`flex-1 rounded px-2 py-1 text-xs font-semibold ${node.status === s ? 'text-slate-950' : 'bg-slate-800 text-slate-300'}`}
                style={node.status === s ? { background: STATUS_COLOR[s] } : undefined}>
                {STATUS_LABEL[s]}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Name"><input className={inputCls} value={node.name} onChange={(e) => upd({ name: e.target.value })} /></Field>
            <Field label="Sektor">
              <select className={inputCls} value={node.sector} onChange={(e) => upd({ sector: e.target.value as KritisNode['sector'] })}>
                {Object.entries(SECTOR_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Puffer (min)"><input type="number" className={inputCls} value={node.bufferMinutes} onChange={(e) => upd({ bufferMinutes: num(e.target.value) ?? 0 })} /></Field>
            <Field label="Leistung normal (kW)"><input type="number" className={inputCls} value={node.powerDrawKw} onChange={(e) => upd({ powerDrawKw: num(e.target.value) ?? 0 })} /></Field>
            <Field label="Leistung Notbetrieb (kW)"><input type="number" className={inputCls} value={node.emergencyPowerDrawKw} onChange={(e) => upd({ emergencyPowerDrawKw: num(e.target.value) ?? 0 })} /></Field>
            <Field label="Liefert Kapazität (kW)"><input type="number" className={inputCls} value={node.providesCapacityKw ?? ''} onChange={(e) => upd({ providesCapacityKw: num(e.target.value) })} /></Field>
            <Field label="Laufzeit Volllast (min)"><input type="number" className={inputCls} value={node.fuelOrRuntimeLimitMinutes ?? ''} onChange={(e) => upd({ fuelOrRuntimeLimitMinutes: num(e.target.value) })} /></Field>
            <Field label="Kernleistung">
              <input type="checkbox" checked={node.isCoreService} onChange={(e) => onChange((s) => ({ ...s, nodes: s.nodes.map((n) => ({ ...n, isCoreService: n.id === node.id ? e.target.checked : e.target.checked ? false : n.isCoreService })) }))} />
            </Field>
          </div>
          <Field label="Handbetrieb möglich">
            <input type="checkbox" checked={node.manualFallbackPossible} onChange={(e) => upd({ manualFallbackPossible: e.target.checked })} />
          </Field>
          {node.manualFallbackPossible && (
            <Field label="Handlungsanweisung vor Ort"><textarea className={inputCls} rows={2} value={node.manualFallbackNote ?? ''} onChange={(e) => upd({ manualFallbackNote: e.target.value })} /></Field>
          )}

          <div className="pt-2 text-[11px] font-semibold uppercase text-slate-400">Abhängigkeiten (eingehend)</div>
          {scenario.edges.filter((e) => e.target === node.id).map((e) => (
            <div key={e.id} className="grid grid-cols-[1fr_auto_auto_auto_auto] items-center gap-1 rounded bg-slate-900 px-2 py-1 text-xs">
              <span className="truncate" title={e.label}>{nameOf(scenario, e.source)}</span>
              <select className="rounded bg-slate-800 px-1 text-xs" value={e.dependencyType} onChange={(ev) => updEdge(e.id, { dependencyType: ev.target.value as 'hard' | 'soft' })}>
                <option value="hard">hart</option><option value="soft">weich</option>
              </select>
              <input className="w-16 rounded bg-slate-800 px-1 text-xs" placeholder="Gruppe" value={e.quorumGroup ?? ''} onChange={(ev) => updEdge(e.id, { quorumGroup: ev.target.value || undefined })} />
              <input className="w-12 rounded bg-slate-800 px-1 text-xs" placeholder="Tol." title="Toleranz (min) – überschreibt den Knoten-Puffer" type="number" value={e.toleranceMinutes ?? ''} onChange={(ev) => updEdge(e.id, { toleranceMinutes: num(ev.target.value) })} />
              <button onClick={() => onChange((s) => ({ ...s, edges: s.edges.filter((x) => x.id !== e.id) }))} className="text-red-400"><Trash2 size={12} /></button>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2 rounded-lg border border-slate-800 p-3">
        <div className="text-[11px] font-semibold uppercase text-slate-400">Neue Abhängigkeit</div>
        <div className="grid grid-cols-2 gap-2">
          <select className={inputCls} value={newEdge.source} onChange={(e) => setNewEdge({ ...newEdge, source: e.target.value })}>
            <option value="">Liefert …</option>
            {scenario.nodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
          </select>
          <select className={inputCls} value={newEdge.target || selectedId || ''} onChange={(e) => setNewEdge({ ...newEdge, target: e.target.value })}>
            <option value="">Abhängig …</option>
            {scenario.nodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
          </select>
          <select className={inputCls} value={newEdge.dependencyType} onChange={(e) => setNewEdge({ ...newEdge, dependencyType: e.target.value as 'hard' | 'soft' })}>
            <option value="hard">hart</option><option value="soft">weich</option>
          </select>
          <input className={inputCls} placeholder="Bezeichnung" value={newEdge.label} onChange={(e) => setNewEdge({ ...newEdge, label: e.target.value })} />
        </div>
        <button
          onClick={() => {
            const target = newEdge.target || selectedId || '';
            if (!newEdge.source || !target || newEdge.source === target) return;
            onChange((s) => ({ ...s, edges: [...s.edges, { id: 'e_' + Date.now().toString(36), source: newEdge.source, target, dependencyType: newEdge.dependencyType, label: newEdge.label || 'Abhängigkeit' }] }));
            setNewEdge({ ...newEdge, label: '' });
          }}
          className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700"
        ><Plus size={13} /> Kante anlegen</button>
      </div>

      <div className="space-y-2 rounded-lg border border-slate-800 p-3">
        <div className="text-[11px] font-semibold uppercase text-slate-400">Zeitachsen-Ereignisse (Wiederkehr, Nachtanken, Eingriffe)</div>
        {scenario.events.length === 0 && <div className="text-xs text-slate-500">Keine.</div>}
        {[...scenario.events].sort((a, b) => a.minute - b.minute).map((ev) => (
          <div key={ev.id} className="flex items-center gap-2 rounded bg-slate-900 px-2 py-1 text-xs">
            <span className="font-mono text-slate-400">t+{fmtMin(ev.minute)}</span>
            <span>{ACTION_LABEL[ev.action]}: {nameOf(scenario, ev.nodeId)}</span>
            <button className="ml-auto text-red-400" onClick={() => onChange((s) => ({ ...s, events: s.events.filter((x) => x.id !== ev.id) }))}><Trash2 size={12} /></button>
          </div>
        ))}
        <div className="grid grid-cols-3 gap-2">
          <input type="number" step={5} className={inputCls} value={newEvent.minute} onChange={(e) => setNewEvent({ ...newEvent, minute: num(e.target.value) ?? 0 })} />
          <select className={inputCls} value={newEvent.nodeId || selectedId || ''} onChange={(e) => setNewEvent({ ...newEvent, nodeId: e.target.value })}>
            <option value="">Knoten …</option>
            {scenario.nodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
          </select>
          <select className={inputCls} value={newEvent.action} onChange={(e) => setNewEvent({ ...newEvent, action: e.target.value as EventAction })}>
            {Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => {
              const nodeId = newEvent.nodeId || selectedId;
              if (!nodeId) return;
              onChange((s) => ({ ...s, events: [...s.events, { id: 'ev_' + Date.now().toString(36), minute: newEvent.minute, nodeId, action: newEvent.action }] }));
            }}
            className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700"
          ><Plus size={13} /> Ereignis anlegen</button>
          <button onClick={() => setNewEvent({ ...newEvent, minute })} className="rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700">Zeit = Regler ({fmtMin(minute)})</button>
        </div>
      </div>
    </div>
  );
}
