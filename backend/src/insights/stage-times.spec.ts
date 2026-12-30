import { ThesisStatus as S, UserRole as R } from '@prisma/client';
import { stageTimes } from './stage-times';

const row = (thesisWorkId: string, toStatus: S, day: number) => ({ thesisWorkId, toStatus, createdAt: new Date(Date.UTC(2026, 0, day)) });

describe('Tiempo por etapa', () => {
  const result = stageTimes([
    row('a', S.PROPOSAL_REVIEW, 1), row('b', S.PROPOSAL_REVIEW, 1),
    row('a', S.PROPOSAL_APPROVED, 5), row('b', S.PROPOSAL_FORM, 3), row('b', S.PROPOSAL_REVIEW, 10),
    row('c', S.PUBLISHED, 2),
  ], new Date(Date.UTC(2026, 0, 20)));
  const of = (s: S) => result.find((r) => r.status === s);

  it('promedia los pasos terminados y separa la espera en curso', () => {
    expect(of(S.PROPOSAL_REVIEW)).toMatchObject({ completed: 2, averageDays: 3, current: 1, oldestDays: 10, waitingOn: [R.COORDINATOR] });
    expect(of(S.PROPOSAL_APPROVED)).toMatchObject({ completed: 0, averageDays: null, current: 1, oldestDays: 15 });
  });

  it('lo terminado no cuenta como espera', () => expect(of(S.PUBLISHED)).toBeUndefined());
});
