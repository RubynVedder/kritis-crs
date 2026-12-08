import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Hand, ListTree, Pencil, Plus, ShieldCheck, Trash2, Zap } from 'lucide-react';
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
    { id: 'chronik', label: 'Kaskaden-Chronik', icon: Clock },
    { id: 'kern', label: 'Notbetriebs-Kern', icon: ShieldCheck },
    { id: 'editor', label: 'Knoten-Editor', icon: Pencil },
  ];
  return (
    <div className="flex h-full flex-col border-l border-cyan-900/30 bg-gradient-to-b from-slate-900 to-slate-950">
      <div className="flex gap-1 border-b border-slate-800 bg-slate-950/60 p-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition ${tab === t.id ? 'bg-cyan-500/15 text-cyan-200 ring-1 ring-cyan-500/40' : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'}`}
          >
            <t.icon size={14} /> {t.label}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto p-3 text-sm">
        {tab === 'chronik' && <Chronik {...p} />}
        {tab === 'kern' && <Kern {...p} />}
        {tab === 'editor' && <Editor {...p} />}
      </div>
    </div>
  );
}

const nameOf = (sc: Scenario, id: string | null) => sc.nodes.find((n) => n.id === id)?.name ?? id ?? '';

function Chronik({ scenario, sim, minute, onJump, onSelect }: Props) {
  if (sim.events.length === 0) return <Empty text="Keine Zustandswechsel – alle Systeme im Normalbetrieb. Wähle oben ein Szenario-Preset oder setze einen Knoten per Doppelklick auf gestört." />;
  return (
    <ol className="space-y-1.5">
      {sim.events.map((e, i) => {
        const future = e.minute > minute;
        const rootIds = e.rootCauseIds.filter((r) => r !== e.nodeId);
        const roots = rootIds.length === 1 && rootIds[0] === e.triggeredByNodeId ? [] : rootIds.map((r) => nameOf(scenario, r));
        return (
          <li
            key={i}
            onClick={() => { onJump(e.minute); onSelect(e.nodeId); }}
            className={`cursor-pointer rounded-lg border-l-4 border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 transition hover:bg-slate-800/60 ${future ? 'opacity-35' : ''}`}
            style={{ borderLeftColor: STATUS_COLOR[e.toStatus] }}
          >
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-slate-400">t+{fmtMin(e.minute)}</span>
              <span className="font-semibold text-slate-100">{nameOf(scenario, e.nodeId)}</span>
              <span className="ml-auto rounded px-1.5 text-[11px] font-semibold text-slate-950" style={{ background: STATUS_COLOR[e.toStatus] }}>
                {STATUS_LABEL[e.toStatus]}
              </span>
            </div>
            <div className="mt-0.5 text-xs text-slate-400">
              {e.reason}
              {roots.length > 0 && <span className="text-slate-500"> (ausgelöst durch {roots.join(' + ')})</span>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Kern({ scenario, solver, sim, onApplyRecommendation, onSelect }: Props) {
  const H = scenario.horizonMinutes;
  if (!solver.active) return <Empty text={solver.message || 'Keine Störung.'} />;
  const improves = solver.recommendationEvents.length > 0;
  const lost = solver.survivalBefore;
  return (
    <div className="space-y-4">
      <div className={`rounded-xl border bg-gradient-to-br p-4 shadow-lg ${lost === null ? 'border-emerald-500/50 from-emerald-950/70 to-slate-900' : 'border-red-500/50 from-red-950/70 to-slate-900'}`}>
        <div className="text-xs uppercase tracking-wide text-slate-400">Kernleistung „{nameOf(scenario, sim.coreNodeId)}“ – Verlust</div>
        <div className="mt-1 flex items-baseline gap-3">
          <span className={`text-3xl font-bold ${lost === null ? 'text-green-400' : 'text-red-400'}`}>{fmtSurvival(lost, H)}</span>
          {improves && (
            <span className="text-sm text-cyan-300">
              → mit Empfehlung: <b>{fmtSurvival(solver.survivalAfter, H)}</b>
            </span>
          )}
        </div>
        <div className="mt-1 text-xs text-slate-400">Analyse ab t+{fmtMin(solver.minute)}. {solver.message}</div>
      </div>

      {solver.emergency.filter((e) => e.before.start !== null || e.after.start !== null).map((e) => (
        <div key={e.nodeId} className="rounded-xl border border-amber-500/40 bg-gradient-to-br from-amber-950/50 to-slate-900 p-3 text-xs">
          <div className="mb-1 flex items-center gap-1 font-semibold text-amber-300"><Zap size={13} /> Notstrom-Reichweite {nameOf(scenario, e.nodeId)}</div>
          <div>Aktuell: {rangeText(e.before, H)}</div>
          {improves && <div className="text-cyan-300">Mit Empfehlung: {rangeText(e.after, H)}</div>}
        </div>
      ))}

      <Section icon={AlertTriangle} title="Single Points of Failure im Notbetrieb" color="text-red-400">
        {solver.spofNodeIds.length === 0 ? <div className="text-xs text-slate-500">Keine – jeder Kern-Knoten hat Ersatz.</div> : (
          <ul className="space-y-1">
            {solver.spofNodeIds.map((id) => (
              <li key={id} onClick={() => onSelect(id)} className="cursor-pointer rounded-lg border border-red-500/30 bg-red-950/40 px-2.5 py-1.5 text-red-200 transition hover:bg-red-900/50">
                ⚠ {nameOf(scenario, id)}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon={Zap} title="Empfohlener Lastabwurf" color="text-amber-300">
        {solver.shed.length === 0 ? <div className="text-xs text-slate-500">Kein Lastabwurf nötig oder wirksam.</div> : (
          <ul className="space-y-1">
            {solver.shed.map((s) => (
              <li key={s.nodeId} className="flex justify-between rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5">
                <span>Abschalten: {nameOf(scenario, s.nodeId)}</span>
                <span className="text-slate-400">−{s.savedKw} kW</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon={Hand} title="Handbetriebs-Schritte (in dieser Reihenfolge)" color="text-amber-300">
        {solver.manualSteps.length === 0 ? <div className="text-xs text-slate-500">Kein Handbetrieb erforderlich.</div> : (
          <ol className="space-y-1">
            {solver.manualSteps.map((s) => (
              <li key={s.nodeId} className="rounded-lg border border-amber-500/30 bg-amber-950/20 px-2.5 py-1.5">
                <b>{s.order}. {nameOf(scenario, s.nodeId)}</b>
                <div className="text-xs text-slate-400">{s.note}</div>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section icon={ListTree} title="Minimaler Notbetriebs-Kern" color="text-cyan-300">
        <div className="flex flex-wrap gap-1">
          {solver.coreNodeIds.map((id) => (
            <span key={id} onClick={() => onSelect(id)} className="cursor-pointer rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 text-xs text-cyan-200 transition hover:bg-cyan-500/20">{nameOf(scenario, id)}</span>
          ))}
          {solver.coreNodeIds.length === 0 && <span className="text-xs text-red-400">Kein tragfähiger Pfad.</span>}
        </div>
      </Section>

      <button
        disabled={!improves}
        onClick={onApplyRecommendation}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-sky-500 px-3 py-3 font-semibold text-slate-950 shadow-[0_0_18px_rgba(34,211,238,.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500 disabled:shadow-none disabled:brightness-100"
      >
        <CheckCircle2 size={16} /> Notbetriebs-Empfehlung anwenden
      </button>
      <p className="text-[11px] text-slate-500">Trainings- und Analysewerkzeug mit Beispielwerten – keine zertifizierte Risikoanalyse.</p>
    </div>
  );
}

function rangeText(r: { start: number | null; end: number | null }, H: number) {
  if (r.start === null) return 'nicht im Einsatz';
  if (r.end === r.start) return `Überlast-Abschaltung bei t+${fmtMin(r.start)}`;
  if (r.end === null) return `ab t+${fmtMin(r.start)}, hält bis Simulationsende (> ${fmtMin(H - r.start)})`;
  return `${fmtMin(r.end - r.start)} (t+${fmtMin(r.start)} bis t+${fmtMin(r.end)})`;
}

function Section({ icon: Icon, title, color, children }: { icon: typeof Clock; title: string; color: string; children: React.ReactNode }) {
  return (
    <div>
      <div className={`mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide ${color}`}><Icon size={13} /> {title}</div>
      {children}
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
