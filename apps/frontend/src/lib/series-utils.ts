import type { SeriesStatus } from './types';

export const SERIES_STATUS_LABELS: Record<SeriesStatus, string> = {
  WATCHING: 'Assistindo',
  WANT_TO_WATCH: 'Quero assistir',
  PAUSED: 'Pausada',
  COMPLETED: 'Concluída',
  ABANDONED: 'Abandonada',
};

export const SERIES_STATUS_TAB_LABELS: Record<SeriesStatus, string> = {
  WATCHING: 'Assistindo',
  WANT_TO_WATCH: 'Quero assistir',
  PAUSED: 'Pausadas',
  COMPLETED: 'Concluídas',
  ABANDONED: 'Abandonadas',
};

export const SERIES_STATUS_ORDER: SeriesStatus[] = [
  'WATCHING',
  'WANT_TO_WATCH',
  'PAUSED',
  'COMPLETED',
  'ABANDONED',
];

export const SERIES_STATUS_BADGE_CLASSES: Record<SeriesStatus, string> = {
  WATCHING: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400',
  WANT_TO_WATCH: 'border-sky-500/40 bg-sky-500/15 text-sky-400',
  PAUSED: 'border-amber-500/40 bg-amber-500/15 text-amber-400',
  COMPLETED: 'border-violet-500/40 bg-violet-500/15 text-violet-400',
  ABANDONED: 'border-rose-500/40 bg-rose-500/15 text-rose-400',
};

export function getSystemStatusReasonLabel(status: SeriesStatus): string {
  if (status === 'PAUSED') return 'Pausada por inatividade';
  if (status === 'ABANDONED') return 'Abandonada por inatividade';
  return 'Atualizada por inatividade';
}
