import { useMemo, useState, useEffect } from 'react';
import { Background, Controls, MarkerType, ReactFlow, useReactFlow, type Edge } from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import type { EdgeKind, KritisEdge, NodeState, Scenario, SolverResult } from '../types/kritis';
import { isFunctional } from '../engine/cascadeEngine';
import { CARD_H, CARD_W, KritisNodeCard, type CardNode } from './KritisNodeCard';

const nodeTypes = { kritis: KritisNodeCard };
/** Platz für Steuer-Panel links und Legende unten freihalten */
const FIT_PADDING = { top: '24px', left: '24px', right: '24px', bottom: '56px' } as const;

export type Layer = 'power' | 'control' | 'process';
export const LAYER_LABEL: Record<Layer, string> = { power: 'Strom / Notstrom', control: 'Steuerung / IT', process: 'Prozess / Wasser' };
export const LAYER_COLOR: Record<Layer, string> = { power: '#b7791f', control: '#7c86b8', process: '#4a9cc0' };

/** Kante einer Domäne (Ebene) zuordnen */
export function layerOf(e: KritisEdge): Layer {
  const k: EdgeKind | undefined = e.kind;
  if (k === 'power') return 'power';
  if (k === 'process') return 'process';
  return 'control';
}

function layout(sc: Scenario): Record<string, { x: number; y: number }> {
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({ rankdir: 'TB', nodesep: 18, ranksep: 44, edgesep: 14, marginx: 24, marginy: 24, ranker: 'network-simplex' });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of sc.nodes) g.setNode(n.id, { width: CARD_W, height: CARD_H });
  for (const e of sc.edges) {
    if (!g.hasNode(e.source) || !g.hasNode(e.target)) continue;
    // Steuer-/Prozessketten bestimmen die Anordnung stärker als die Stromverteilung
    g.setEdge(e.source, e.target, { weight: layerOf(e) === 'power' ? 1 : 4, minlen: 1 }, e.id);
  }
  dagre.layout(g);
  const pos: Record<string, { x: number; y: number }> = {};
  for (const n of sc.nodes) {
    const p = g.node(n.id);
    pos[n.id] = { x: (p?.x ?? 0) - CARD_W / 2, y: (p?.y ?? 0) - CARD_H / 2 };
  }
  return pos;
}

interface Props {
  scenario: Scenario;
  states: Record<string, NodeState>;
  solver: SolverResult;
  highlightCore: boolean;
  layers: Record<Layer, boolean>;
  selectedId: string | null;
  layoutKey: number;
  onSelect: (id: string | null) => void;
  onCycleStatus: (id: string) => void;
}

export function GraphView({ scenario, states, solver, highlightCore, layers, selectedId, layoutKey, onSelect, onCycleStatus }: Props) {
  const structureKey = scenario.nodes.map((n) => n.id).join(',') + '|' + scenario.edges.map((e) => `${e.source}>${e.target}`).join(',');
  const [positions, setPositions] = useState(() => layout(scenario));
  // Struktur geändert → neue Knoten einordnen, bestehende Positionen behalten
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setPositions((old) => ({ ...layout(scenario), ...keepExisting(old, scenario) })), [structureKey]);
  // Reset → komplettes Neu-Layout
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setPositions(layout(scenario)), [layoutKey]);

  const core = new Set(solver.active ? solver.coreNodeIds : []);
  const spof = new Set(solver.active ? solver.spofNodeIds : []);
  const focus = highlightCore && solver.active && core.size > 0;

  const nodes: CardNode[] = scenario.nodes.map((n) => ({
    id: n.id,
    type: 'kritis',
    position: positions[n.id] ?? { x: 0, y: 0 },
    data: {
      node: n,
      state: states[n.id],
      inCore: focus && core.has(n.id),
      spof: spof.has(n.id),
      dimmed: focus && !core.has(n.id),
      selected: n.id === selectedId,
    },
  }));

  const edges: Edge[] = useMemo(
    () =>
      scenario.edges
        .filter((e) => layers[layerOf(e)])
        .map((e) => {
          const layer = layerOf(e);
          const ok = isFunctional(states[e.source]?.status);
          const onPath = focus && core.has(e.source) && core.has(e.target);
          const touchesSel = selectedId !== null && (e.source === selectedId || e.target === selectedId);
          const hard = e.dependencyType === 'hard';
          const color = onPath ? '#22d3ee' : !ok ? '#dc2626' : LAYER_COLOR[layer];
          const dim = (focus && !onPath) || (selectedId !== null && !touchesSel && !focus);
          return {
            id: e.id,
            source: e.source,
            target: e.target,
            type: 'smoothstep',
            pathOptions: { borderRadius: 10, offset: 18 },
            label: touchesSel ? e.label : undefined,
            zIndex: onPath || touchesSel ? 10 : 0,
            style: {
              stroke: color,
              strokeWidth: onPath ? 2.5 : hard ? (layer === 'power' ? 1.25 : 1.75) : 1,
              strokeDasharray: hard ? undefined : '4 4',
              opacity: dim ? 0.1 : layer === 'power' && ok && !onPath ? 0.45 : 0.85,
            },
            labelStyle: { fill: '#cbd5e1', fontSize: 11, fontWeight: 500 },
            labelBgStyle: { fill: '#0b1220', fillOpacity: 0.95 },
            labelBgPadding: [6, 3] as [number, number],
            labelBgBorderRadius: 3,
            markerEnd: { type: MarkerType.ArrowClosed, color, width: 12, height: 12 },
          } as Edge;
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scenario.edges, states, layers, focus, solver, selectedId],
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
      fitViewOptions={{ padding: FIT_PADDING }}
      minZoom={0.2}
      proOptions={{ hideAttribution: true }}
    >
      <CameraBridge layoutKey={layoutKey} />
      <Background color="#1a2332" gap={24} size={1} />
      <Controls position="bottom-right" showInteractive={false} />
    </ReactFlow>
  );
}

function keepExisting(old: Record<string, { x: number; y: number }>, sc: Scenario) {
  const out: Record<string, { x: number; y: number }> = {};
  for (const n of sc.nodes) if (old[n.id]) out[n.id] = old[n.id];
  return out;
}

/** Kamera-Steuerung (auch für Vorführungen): window.__kritisCam.focus(['id']) / .overview() */
function CameraBridge({ layoutKey }: { layoutKey: number }) {
  const rf = useReactFlow();
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__kritisCam = {
      focus: (ids: string[], duration = 900, maxZoom = 1.6) => rf.fitView({ nodes: ids.map((id) => ({ id })), duration, padding: 0.6, maxZoom }),
      overview: (duration = 900, padding?: typeof FIT_PADDING) => rf.fitView({ duration, padding: padding ?? FIT_PADDING }),
    };
    return () => { delete w.__kritisCam; };
  }, [rf]);
  useEffect(() => {
    if (layoutKey > 0) setTimeout(() => rf.fitView({ duration: 500, padding: FIT_PADDING }), 50);
  }, [layoutKey, rf]);
  return null;
}
