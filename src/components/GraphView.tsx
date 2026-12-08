import { useMemo, useState, useEffect } from 'react';
import { Background, Controls, MarkerType, MiniMap, ReactFlow, useReactFlow, type Edge } from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import type { NodeState, Scenario, SolverResult } from '../types/kritis';
import { isFunctional } from '../engine/cascadeEngine';
import { KritisNodeCard, type CardNode } from './KritisNodeCard';
import { STATUS_COLOR } from '../lib/format';

const nodeTypes = { kritis: KritisNodeCard };
const W = 240;
const H = 92;

function layout(sc: Scenario): Record<string, { x: number; y: number }> {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: 'LR', nodesep: 26, ranksep: 120, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of sc.nodes) g.setNode(n.id, { width: W, height: H });
  for (const e of sc.edges) if (g.hasNode(e.source) && g.hasNode(e.target)) g.setEdge(e.source, e.target);
  dagre.layout(g);
  const pos: Record<string, { x: number; y: number }> = {};
  for (const n of sc.nodes) {
    const p = g.node(n.id);
    pos[n.id] = { x: (p?.x ?? 0) - W / 2, y: (p?.y ?? 0) - H / 2 };
  }
  return pos;
}

interface Props {
  scenario: Scenario;
  states: Record<string, NodeState>;
  solver: SolverResult;
  highlightCore: boolean;
  showPower: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCycleStatus: (id: string) => void;
}

export function GraphView({ scenario, states, solver, highlightCore, showPower, selectedId, onSelect, onCycleStatus }: Props) {
  const structureKey = scenario.nodes.map((n) => n.id).join(',') + '|' + scenario.edges.map((e) => `${e.source}>${e.target}`).join(',');
  const [positions, setPositions] = useState(() => layout(scenario));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setPositions((old) => ({ ...layout(scenario), ...keepExisting(old, scenario) })), [structureKey]);

  const core = new Set(solver.active ? solver.coreNodeIds : []);
  const spof = new Set(solver.active ? solver.spofNodeIds : []);
  const highlight = highlightCore && solver.active && core.size > 0;

  const nodes: CardNode[] = scenario.nodes.map((n) => ({
    id: n.id,
    type: 'kritis',
    position: positions[n.id] ?? { x: 0, y: 0 },
    data: {
      node: n,
      state: states[n.id],
      inCore: highlight && core.has(n.id),
      spof: spof.has(n.id),
      dimmed: highlight && !core.has(n.id),
      selected: n.id === selectedId,
    },
  }));

  const edges: Edge[] = useMemo(
    () =>
      scenario.edges
        .filter((e) => showPower || e.kind !== 'power' || e.source === 'ups' || !e.quorumGroup)
        .map((e) => {
          const ok = isFunctional(states[e.source]?.status);
          const inCore = highlight && core.has(e.source) && core.has(e.target);
          const color = !ok ? STATUS_COLOR.offline : e.kind === 'power' ? '#b45309' : '#64748b';
          const dim = highlight && !inCore;
          return {
            id: e.id,
            source: e.source,
            target: e.target,
            label: e.kind === 'power' && e.quorumGroup ? undefined : e.label,
            animated: ok && e.dependencyType === 'hard' && !dim && e.kind !== 'power',
            style: {
              stroke: inCore ? '#22d3ee' : color,
              strokeWidth: inCore ? 2.5 : e.dependencyType === 'hard' ? 1.6 : 1.2,
              strokeDasharray: e.dependencyType === 'soft' ? '5 4' : undefined,
              opacity: dim ? 0.08 : e.kind === 'power' ? (ok ? 0.35 : 0.7) : 0.9,
            },
            labelStyle: { fill: '#cbd5e1', fontSize: 10 },
            labelBgStyle: { fill: '#0f172a', fillOpacity: 0.85 },
            markerEnd: { type: MarkerType.ArrowClosed, color: inCore ? '#22d3ee' : color, width: 14, height: 14 },
          } satisfies Edge;
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scenario.edges, states, showPower, highlight, solver],
  );

  const onNodeDrag = (_: unknown, n: CardNode) => setPositions((p) => ({ ...p, [n.id]: n.position }));

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodeDrag={onNodeDrag}
      onNodeDragStop={onNodeDrag}
      onNodeClick={(_, n) => onSelect(n.id)}
      onNodeDoubleClick={(_, n) => onCycleStatus(n.id)}
      onPaneClick={() => onSelect(null)}
      fitView
      fitViewOptions={{ padding: 0.06 }}
      minZoom={0.2}
      proOptions={{ hideAttribution: true }}
    >
      <CameraBridge />
      <Background color="#1e3a5f" gap={26} size={1.2} />
      <Controls position="bottom-left" />
      <MiniMap pannable zoomable nodeColor={(n) => STATUS_COLOR[(n.data as CardNode['data']).state?.status ?? 'online']} maskColor="rgba(2,6,23,.7)" style={{ background: '#0f172a' }} />
    </ReactFlow>
  );
}

function keepExisting(old: Record<string, { x: number; y: number }>, sc: Scenario) {
  const out: Record<string, { x: number; y: number }> = {};
  for (const n of sc.nodes) if (old[n.id]) out[n.id] = old[n.id];
  return out;
}

/** Kamera-Steuerung für Vorführungen: window.__kritisCam.focus(['id'], 900) / .overview() */
function CameraBridge() {
  const rf = useReactFlow();
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__kritisCam = {
      focus: (ids: string[], duration = 900, maxZoom = 1.6) =>
        rf.fitView({ nodes: ids.map((id) => ({ id })), duration, padding: 0.35, maxZoom }),
      overview: (duration = 900) => rf.fitView({ duration, padding: 0.06 }),
    };
    return () => { delete w.__kritisCam; };
  }, [rf]);
  return null;
}
