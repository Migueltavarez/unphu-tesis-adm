import { ThesisStatus, UserRole } from '@prisma/client';
import { TRANSITIONS } from '../workflow/workflow.rules';

export interface HistoryRow { thesisWorkId: string; toStatus: ThesisStatus; createdAt: Date }

export interface StageTime {
  status: ThesisStatus;
  /** Quién debe actuar para que el trabajo avance desde aquí. */
  waitingOn: UserRole[];
  /** Pasos por la etapa ya terminados. */
  completed: number;
  averageDays: number | null;
  /** Trabajos que están ahora en la etapa. */
  current: number;
  oldestDays: number | null;
}

const DAY = 86_400_000;
const FINAL: ThesisStatus[] = [ThesisStatus.PUBLISHED, ThesisStatus.REJECTED];
const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Días que los trabajos pasan en cada etapa, a partir del historial. `rows`
 * viene ordenado por fecha. La última entrada de cada trabajo es su etapa
 * actual: cuenta como espera en curso, no en el promedio.
 */
export function stageTimes(rows: HistoryRow[], now = new Date()): StageTime[] {
  const byWork = new Map<string, HistoryRow[]>();
  for (const row of rows) byWork.set(row.thesisWorkId, [...(byWork.get(row.thesisWorkId) ?? []), row]);

  const done = new Map<ThesisStatus, number[]>();
  const open = new Map<ThesisStatus, number[]>();
  const add = (map: Map<ThesisStatus, number[]>, status: ThesisStatus, ms: number) =>
    map.set(status, [...(map.get(status) ?? []), Math.max(0, ms) / DAY]);

  for (const history of byWork.values()) {
    history.forEach((row, i) => {
      if (FINAL.includes(row.toStatus)) return;
      const next = history[i + 1];
      if (next) add(done, row.toStatus, next.createdAt.getTime() - row.createdAt.getTime());
      else add(open, row.toStatus, now.getTime() - row.createdAt.getTime());
    });
  }

  return Object.values(ThesisStatus)
    .filter((status) => done.has(status) || open.has(status))
    .map((status) => {
      const finished = done.get(status) ?? [];
      const waiting = open.get(status) ?? [];
      const forward = TRANSITIONS.filter((t) => t.from === status && t.tone === 'primary');
      return {
        status,
        waitingOn: [...new Set(forward.flatMap((t) => t.owner))],
        completed: finished.length,
        averageDays: finished.length ? round(finished.reduce((a, b) => a + b, 0) / finished.length) : null,
        current: waiting.length,
        oldestDays: waiting.length ? Math.floor(Math.max(...waiting)) : null,
      };
    });
}
