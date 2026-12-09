import type { EventAction, Sector, SimStatus } from '../types/kritis';

export const STATUS_LABEL: Record<SimStatus, string> = {
  online: 'Online',
  degraded: 'Eingeschränkt',
  buffering: 'Puffer läuft',
  offline: 'Offline',
  shed: 'Abgeworfen',
};

export const STATUS_COLOR: Record<SimStatus, string> = {
  online: '#22c55e',
  degraded: '#eab308',
  buffering: '#f97316',
  offline: '#ef4444',
  shed: '#64748b',
};

export const SECTOR_LABEL: Record<Sector, string> = {
  energy: 'Energie',
  it_ot: 'IT / OT',
  water: 'Prozess',
  external: 'Extern',
  core_service: 'Kernleistung',
};

export const ACTION_LABEL: Record<EventAction, string> = {
  fail: 'Ausfall',
  degrade: 'Einschränkung',
  restore: 'Wiederherstellung',
  shed: 'Lastabwurf',
  unshed: 'Wieder zuschalten',
  manual: 'Handbetrieb',
  refuel: 'Nachtanken',
  manipulate: 'Manipulierter Fernbefehl',
};

export const fmtMin = (m: number) => {
  const r = Math.round(m);
  if (r < 60) return `${r} min`;
  const h = Math.floor(r / 60);
  const mm = r % 60;
  return mm ? `${h} h ${mm} min` : `${h} h`;
};

export const fmtSurvival = (m: number | null, horizon: number) => (m === null ? `> ${fmtMin(horizon)}` : `t+${fmtMin(m)}`);
