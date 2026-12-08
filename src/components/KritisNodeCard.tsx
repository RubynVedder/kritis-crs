import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { AlertTriangle, Building2, Cpu, Droplets, Fuel, Hand, ShieldCheck, Zap } from 'lucide-react';
import type { KritisNode, NodeState } from '../types/kritis';
import { fmtMin, SECTOR_LABEL, STATUS_COLOR, STATUS_LABEL } from '../lib/format';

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
const SECTOR_COLOR = { energy: '#f59e0b', it_ot: '#818cf8', water: '#38bdf8', external: '#a78bfa', core_service: '#22d3ee' };

export function KritisNodeCard({ data }: NodeProps<CardNode>) {
  const { node, state, inCore, spof, dimmed, selected } = data;
  const Icon = ICONS[node.sector];
  const color = STATUS_COLOR[state.status];
  const sectorColor = SECTOR_COLOR[node.sector];
  const isFuel = state.loadKw !== undefined;
  const bufferPct = node.bufferMinutes > 0 ? Math.max(0, Math.min(1, state.remainingBufferMinutes / node.bufferMinutes)) : 0;
  const fuelPct = isFuel && node.fuelOrRuntimeLimitMinutes ? Math.max(0, Math.min(1, (state.fuelFullLoadMinutes ?? 0) / node.fuelOrRuntimeLimitMinutes)) : 0;
  const loadPct = isFuel && node.providesCapacityKw ? Math.min(1, (state.loadKw ?? 0) / node.providesCapacityKw) : 0;

  return (
    <div
      className={`relative w-[230px] overflow-hidden rounded-xl border bg-gradient-to-br from-slate-900 to-slate-950 text-left shadow-lg shadow-black/50 transition-all duration-300 ${state.status === 'buffering' ? 'pulse-buffer' : ''} ${node.isCoreService ? 'w-[250px]' : ''}`}
      style={{
        borderColor: inCore ? '#22d3ee' : `${color}99`,
        opacity: dimmed ? 0.15 : 1,
        boxShadow: inCore ? '0 0 0 2px #22d3ee, 0 0 22px rgba(34,211,238,.45)' : selected ? '0 0 0 2px #e2e8f0' : undefined,
      }}
      title={state.reason}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-0 !bg-slate-500" />
      {/* Sektor-Streifen */}
      <div className="absolute inset-y-0 left-0 w-1" style={{ background: sectorColor }} />
      <div className="py-2 pl-3.5 pr-3">
        <div className="flex items-center gap-2">
          <div className="rounded-md p-1" style={{ background: `${sectorColor}22` }}>
            <Icon size={15} style={{ color: sectorColor }} />
          </div>
          <div className="min-w-0 flex-1">
            <div className={`truncate text-[13px] font-semibold leading-tight ${node.isCoreService ? 'text-cyan-200' : 'text-slate-100'}`}>{node.name}</div>
            <div className="text-[9.5px] uppercase tracking-wider text-slate-500">{SECTOR_LABEL[node.sector]}</div>
          </div>
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
        </div>

        <div className="mt-1.5 flex items-center gap-2 text-[11px]">
          <span className="rounded-md px-1.5 py-0.5 font-semibold" style={{ background: `${color}22`, color }}>
            {STATUS_LABEL[state.status]}
          </span>
          {state.status === 'buffering' && <span className="font-mono font-bold text-orange-300">⏱ {fmtMin(state.remainingBufferMinutes)}</span>}
          {state.manualMode && <span className="flex items-center gap-0.5 font-semibold text-amber-300"><Hand size={11} />Hand</span>}
          {node.emergencyPowerDrawKw > 0 && !isFuel && <span className="ml-auto font-mono text-slate-500">{node.emergencyPowerDrawKw} kW</span>}
        </div>

        {state.status === 'buffering' && (
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full rounded-full bg-orange-400 transition-all" style={{ width: `${bufferPct * 100}%` }} />
          </div>
        )}

        {isFuel && (
          <div className="mt-1.5 space-y-1 text-[10.5px] text-slate-400">
            <div className="flex items-center gap-1">
              <Fuel size={11} className="text-amber-400" />
              {state.loadKw ? (
                <span className="text-slate-200">{Math.round(state.loadKw)}/{node.providesCapacityKw} kW · noch <b>{fmtMin(state.runtimeLeftMinutes ?? 0)}</b></span>
              ) : (
                <span>{state.status === 'offline' ? 'aus' : 'Bereitschaft'} · {node.providesCapacityKw} kW</span>
              )}
            </div>
            <Bar label="Tank" pct={fuelPct} color="#f59e0b" />
            {state.loadKw ? <Bar label="Last" pct={loadPct} color={loadPct > 0.9 ? '#ef4444' : '#22c55e'} /> : null}
          </div>
        )}
      </div>
      {spof && (
        <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded-full bg-red-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-[0_0_10px_rgba(239,68,68,.7)]" title="Single Point of Failure im Notbetrieb">
          <AlertTriangle size={10} /> SPOF
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-0 !bg-slate-500" />
    </div>
  );
}

function Bar({ label, pct, color }: { label: string; pct: number; color: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-6 text-[9px] uppercase text-slate-500">{label}</span>
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-800">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct * 100}%`, background: color }} />
      </div>
    </div>
  );
}
