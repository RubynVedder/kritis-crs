import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { Building2, Cpu, Droplets, ShieldCheck, Zap } from 'lucide-react';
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

export const CARD_W = 252;
export const CARD_H = 104;

const ICONS = { energy: Zap, it_ot: Cpu, water: Droplets, external: Building2, core_service: ShieldCheck };

/** Genau ein Hauptwert pro Knoten */
function mainValue(node: KritisNode, s: NodeState): { label: string; value: string; tone?: string } {
  if (s.loadKw !== undefined) {
    if (s.loadKw > 0) return { label: `Last ${Math.round(s.loadKw)} / ${node.providesCapacityKw} kW`, value: fmtMin(s.runtimeLeftMinutes ?? 0), tone: '#f59e0b' };
    return { label: 'Notstrom · Bereitschaft', value: `${node.providesCapacityKw} kW` };
  }
  if (s.status === 'buffering') return { label: 'Restpuffer', value: fmtMin(s.remainingBufferMinutes), tone: STATUS_COLOR.buffering };
  if (s.status === 'shed') return { label: 'Lastabwurf', value: `−${node.emergencyPowerDrawKw} kW` };
  if (node.providesCapacityKw) return { label: 'Kapazität', value: `${node.providesCapacityKw} kW` };
  if (node.bufferMinutes > 0) return { label: 'Puffer', value: fmtMin(node.bufferMinutes) };
  if (node.emergencyPowerDrawKw > 0) return { label: 'Last Notbetrieb', value: `${node.emergencyPowerDrawKw} kW` };
  if (node.isCoreService) return { label: 'Schutzziel', value: s.status === 'offline' ? 'verloren' : 'gesichert', tone: STATUS_COLOR[s.status] };
  return { label: 'Leistung', value: '—' };
}

export function KritisNodeCard({ data }: NodeProps<CardNode>) {
  const { node, state, inCore, spof, dimmed, selected } = data;
  const Icon = ICONS[node.sector];
  const color = STATUS_COLOR[state.status];
  const mv = mainValue(node, state);
  const ring = inCore ? '#22d3ee' : selected ? '#94a3b8' : '#334155';

  return (
    <div
      className="relative flex flex-col overflow-hidden rounded-md bg-[#111827] text-left transition-[opacity,filter] duration-300"
      style={{
        width: CARD_W,
        height: CARD_H,
        border: `1px solid ${ring}`,
        boxShadow: inCore ? '0 0 0 1px #22d3ee' : undefined,
        opacity: dimmed ? 0.22 : 1,
        filter: dimmed ? 'grayscale(1)' : undefined,
      }}
      title={state.reason}
    >
      <Handle type="target" position={Position.Top} className="!h-1.5 !w-1.5 !min-w-0 !border-0 !bg-slate-500" />
      {/* Statusleiste oben */}
      <div className="h-[3px] w-full" style={{ background: color }} />
      {/* Kopfzeile: Sektor + Status */}
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5">
        <span className="flex items-center gap-1.5 whitespace-nowrap text-[10px] font-medium uppercase tracking-[0.08em] text-slate-400">
          <Icon size={12} className="text-slate-400" /> {SECTOR_LABEL[node.sector]}
        </span>
        <span className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color }}>
          <span className={`h-2 w-2 rounded-full ${state.status === 'buffering' ? 'animate-pulse' : ''}`} style={{ background: color }} />
          {state.manualMode && state.status !== 'offline' ? 'Handbetrieb' : STATUS_LABEL[state.status]}
        </span>
      </div>
      {/* Titel */}
      <div className="px-3 pt-1.5 text-[13px] font-semibold leading-tight text-slate-100" style={{ display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
        {node.name}
      </div>
      {/* Hauptwert + Badges */}
      <div className="mt-auto flex items-end justify-between px-3 pb-2">
        <div>
          <div className="text-[10px] text-slate-500">{mv.label}</div>
          <div className="text-[15px] font-semibold tabular-nums leading-tight" style={{ color: mv.tone ?? '#e2e8f0' }}>{mv.value}</div>
        </div>
        <div className="flex gap-1">
          {node.internetExposed && !node.localSafetyInterlock && <span title="Aus dem Internet erreichbar" className="rounded-sm border border-amber-500/60 px-1.5 py-px text-[10px] font-semibold text-amber-300">OFFEN</span>}
          {node.localSafetyInterlock && <span title="Harte lokale Sicherheitsgrenze" className="rounded-sm border border-emerald-500/60 px-1.5 py-px text-[10px] font-semibold text-emerald-300">GRENZE</span>}
          {inCore && <span className="rounded-sm border border-cyan-500/60 px-1.5 py-px text-[10px] font-semibold text-cyan-300">KERN</span>}
          {spof && <span className="rounded-sm border border-red-500/70 bg-red-500/10 px-1.5 py-px text-[10px] font-semibold text-red-300">SPOF</span>}
        </div>
      </div>
      <Handle type="source" position={Position.Bottom} className="!h-1.5 !w-1.5 !min-w-0 !border-0 !bg-slate-500" />
    </div>
  );
}
