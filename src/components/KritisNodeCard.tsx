import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { AlertTriangle, Building2, Cpu, Droplets, Fuel, Hand, ShieldCheck, Zap } from 'lucide-react';
import type { KritisNode, NodeState } from '../types/kritis';
import { fmtMin, STATUS_COLOR, STATUS_LABEL } from '../lib/format';

export type CardData = {
  node: KritisNode;
  state: NodeState;
  inCore: boolean;
  spof: boolean;
  dimmed: boolean;
  selected: boolean;
};

export type CardNode = Node<CardData, 'kritis'>;

const ICONS = { energy: Zap, it_ot: Cpu, water: Droplets, external: Building2, core_service: ShieldCheck };

export function KritisNodeCard({ data }: NodeProps<CardNode>) {
  const { node, state, inCore, spof, dimmed, selected } = data;
  const Icon = ICONS[node.sector];
  const color = STATUS_COLOR[state.status];
  const isFuel = state.loadKw !== undefined;
  return (
    <div
      className={`relative w-[210px] rounded-lg border-2 bg-slate-900/95 px-3 py-2 text-left transition-opacity ${state.status === 'buffering' ? 'pulse-buffer' : ''}`}
      style={{
        borderColor: color,
        opacity: dimmed ? 0.18 : 1,
        outline: inCore ? '3px solid #22d3ee' : selected ? '2px solid #e2e8f0' : 'none',
        outlineOffset: 3,
      }}
      title={state.reason}
    >
      <Handle type="target" position={Position.Left} className="!bg-slate-500" />
      <div className="flex items-center gap-2">
        <Icon size={16} style={{ color }} className="shrink-0" />
        <div className={`truncate text-[13px] font-semibold ${node.isCoreService ? 'text-cyan-200' : 'text-slate-100'}`}>{node.name}</div>
      </div>
      <div className="mt-1 flex items-center gap-2 text-[11px]">
        <span className="rounded px-1.5 py-0.5 font-semibold text-slate-950" style={{ background: color }}>
          {STATUS_LABEL[state.status]}
        </span>
        {state.status === 'buffering' && <span className="font-mono font-bold text-orange-300">⏱ {fmtMin(state.remainingBufferMinutes)}</span>}
        {state.manualMode && <span className="flex items-center gap-0.5 text-amber-300"><Hand size={11} />Hand</span>}
        {node.emergencyPowerDrawKw > 0 && !isFuel && <span className="ml-auto text-slate-400">{node.emergencyPowerDrawKw} kW</span>}
      </div>
      {isFuel && (
        <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-300">
          <Fuel size={11} />
          {state.loadKw ? (
            <span>
              {Math.round(state.loadKw)}/{node.providesCapacityKw} kW · noch {fmtMin(state.runtimeLeftMinutes ?? 0)}
            </span>
          ) : (
            <span>{state.status === 'offline' ? 'aus' : 'Bereitschaft'} · {node.providesCapacityKw} kW</span>
          )}
        </div>
      )}
      {spof && (
        <div className="absolute -top-3 -right-3 flex items-center gap-0.5 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow" title="Single Point of Failure im Notbetrieb">
          <AlertTriangle size={12} /> SPOF
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!bg-slate-500" />
    </div>
  );
}
