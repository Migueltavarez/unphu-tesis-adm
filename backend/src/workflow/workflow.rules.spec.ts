import { ThesisStatus as S, UserRole as R } from '@prisma/client';
import { TRANSITIONS, WorkFacts, canExecute, dedicatedStep, findTransition, missingRequirements, transitionsFor } from './workflow.rules';

const ready: WorkFacts = {
  signed: true, eligible: true, hasDraft: true, approvedAdvances: 1, pendingAdvances: 0, blockingFeedback: 0, hasAdvisor: true,
  presentationAt: new Date('2026-01-10T14:00:00Z'), jurors: 2, grades: [80, 90], hasAbstract: true, finalWorkApproved: true, authorAuthorized: true,
};
const NOW = new Date('2026-01-11T00:00:00Z');
const missing = (to: S, facts: Partial<WorkFacts> = {}, from?: S) => missingRequirements(to, { ...ready, ...facts }, NOW, from);

describe('Motor de estados', () => {
  it('desde la postulación se puede llegar a cada etapa del flujo', () => {
    const seen = new Set<S>([S.POSTULATION]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const t of TRANSITIONS) if (seen.has(t.from) && !seen.has(t.to)) { seen.add(t.to); grew = true; }
    }
    // COBROS_PROCESSING nunca se usó y PENDING_PAYMENT es heredado.
    const unreachable = Object.values(S).filter((s) => !seen.has(s));
    expect(unreachable.sort()).toEqual([S.COBROS_PROCESSING, S.PENDING_PAYMENT].sort());
  });

  it('no hay transiciones repetidas y lo publicado o rechazado no tiene salida', () => {
    const keys = TRANSITIONS.map((t) => `${t.from}>${t.to}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(TRANSITIONS.filter((t) => t.from === S.PUBLISHED || t.from === S.REJECTED)).toEqual([]);
  });

  it('devolver y rechazar siempre exige motivo', () => {
    expect(TRANSITIONS.filter((t) => t.tone !== 'primary').every((t) => t.requiresReason)).toBe(true);
  });

  it('cada rol solo ejecuta lo suyo', () => {
    const approve = findTransition(S.PROPOSAL_REVIEW, S.PROPOSAL_APPROVED)!;
    expect([R.STUDENT, R.ADVISOR, R.DIRECTOR, R.REGISTRO, R.JURADO].some((r) => canExecute(approve, r))).toBe(false);
    expect(canExecute(approve, R.COORDINATOR)).toBe(true);
    expect(transitionsFor(S.DRAFT_UNDER_REVIEW, R.DIRECTOR).map((t) => t.to)).toEqual([S.DRAFT_APPROVED, S.DRAFT_IN_PROGRESS]);
    expect(transitionsFor(S.REGISTRO_PROCESSING, R.CAJA)).toEqual([]);
  });

  it('pagos, asesor y avances solo cambian desde su propia pantalla', () => {
    expect(dedicatedStep(S.REGISTERED, S.CAJA_PENDING)).toContain('Cobros');
    expect(dedicatedStep(S.DRAFT_APPROVED, S.ADVISOR_ASSIGNED)).toContain('asesor');
    expect(dedicatedStep(S.PROPOSAL_REVIEW, S.PROPOSAL_APPROVED)).toBeNull();
  });
});

describe('Requisitos previos', () => {
  it('con el expediente completo no falta nada', () => {
    for (const to of Object.values(S).filter((s) => s !== S.REJECTED)) expect([to, missing(to)]).toEqual([to, []]);
  });

  it.each<[S, Partial<WorkFacts>, string]>([
    [S.PROPOSAL_APPROVED, { eligible: false }, 'elegibilidad'],
    [S.DRAFT_UNDER_REVIEW, { hasDraft: false }, 'anteproyecto'],
    [S.WORK_COMPLETED, { approvedAdvances: 0 }, 'al menos un avance'],
    [S.WORK_COMPLETED, { pendingAdvances: 2 }, '2 avance(s) sin revisar'],
    [S.WORK_COMPLETED, { blockingFeedback: 1 }, 'bloqueante'],
    [S.PRESENTATION_SCHEDULED, { jurors: 0 }, 'jurado'],
    [S.PRESENTATION_DONE, { presentationAt: new Date('2026-02-01') }, 'aún no ha llegado'],
    [S.APPROVED, { grades: [95] }, '1 de 2'],
    [S.APPROVED, { grades: [60, 70] }, 'menor de 70'],
    [S.PUBLISHED, { finalWorkApproved: false }, 'documento final'],
    [S.PUBLISHED, { authorAuthorized: false }, 'no autoriza'],
  ])('%s con %j explica qué falta', (to, facts, text) => {
    expect(missing(to, facts).join(' ')).toContain(text);
  });

  it('no aprobar tras calificar exige un promedio reprobatorio; rechazar antes no', () => {
    expect(missing(S.REJECTED, {}, S.GRADED)).toHaveLength(1);
    expect(missing(S.REJECTED, { grades: [60, 65] }, S.GRADED)).toEqual([]);
    expect(missing(S.REJECTED, {}, S.PROPOSAL_REVIEW)).toEqual([]);
  });
});
