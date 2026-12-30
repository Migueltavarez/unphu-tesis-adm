import { ThesisStatus, UserRole } from '@prisma/client';

// ─────────────────────────────────────────────────────────────────────────────
// Motor de estados del trabajo de grado: única fuente de verdad.
//
// Cada transición declara quién la decide en el flujo normal (`owner`), si
// exige un motivo y qué requisitos deben cumplirse antes. Coordinación puede
// ejecutar cualquiera de la tabla, para destrabar un expediente, y ADMIN puede
// además corregir fuera de ella, siempre con una justificación escrita.
// ─────────────────────────────────────────────────────────────────────────────

const S = ThesisStatus;
const R = UserRole;

export type TransitionTone = 'primary' | 'warning' | 'danger';

export interface Transition {
  from: ThesisStatus;
  to: ThesisStatus;
  label: string;
  /** Rol(es) que la deciden en el flujo normal. */
  owner: UserRole[];
  tone: TransitionTone;
  requiresReason: boolean;
}

const t = (
  from: ThesisStatus, to: ThesisStatus, label: string, owner: UserRole[],
  tone: TransitionTone = 'primary', requiresReason = tone !== 'primary',
): Transition => ({ from, to, label, owner, tone, requiresReason });

const COORD = [R.COORDINATOR];
const reject = (from: ThesisStatus, label = 'Rechazar trabajo') => t(from, S.REJECTED, label, COORD, 'danger');

export const TRANSITIONS: Transition[] = [
  t(S.POSTULATION, S.PROPOSAL_REVIEW, 'Enviar propuesta', [R.STUDENT]),
  t(S.POSTULATION, S.ACADEMIC_VALIDATION, 'Pasar a validación académica', []),
  reject(S.POSTULATION, 'Rechazar postulación'),
  t(S.ACADEMIC_VALIDATION, S.PROPOSAL_FORM, 'Habilitar formulario de propuesta', COORD),
  reject(S.ACADEMIC_VALIDATION, 'Rechazar postulación'),
  t(S.PROPOSAL_FORM, S.PROPOSAL_REVIEW, 'Enviar propuesta', [R.STUDENT]),
  t(S.PROPOSAL_REVIEW, S.PROPOSAL_APPROVED, 'Aprobar propuesta', COORD),
  t(S.PROPOSAL_REVIEW, S.PROPOSAL_FORM, 'Devolver con observaciones', COORD, 'warning'),
  reject(S.PROPOSAL_REVIEW, 'Rechazar propuesta'),
  t(S.PROPOSAL_APPROVED, S.REGISTRO_PROCESSING, 'Enviar a Registro', COORD),
  reject(S.PROPOSAL_APPROVED),
  t(S.REGISTRO_PROCESSING, S.REGISTERED, 'Marcar como registrado', [R.REGISTRO]),
  t(S.REGISTERED, S.CAJA_PENDING, 'Fijar monto y enviar a Caja', [R.COBROS]),
  t(S.CAJA_PENDING, S.PAYMENT_CONFIRMED, 'Confirmar pago', [R.CAJA]),
  t(S.CAJA_PENDING, S.REGISTERED, 'Devolver a Cobros', [R.CAJA], 'warning'),
  t(S.PAYMENT_CONFIRMED, S.REGISTERED, 'Devolver a Cobros', [R.CAJA], 'warning'),
  t(S.PAYMENT_CONFIRMED, S.FACULTY_MEETING, 'Convocar reunión con Dirección', COORD),
  reject(S.PAYMENT_CONFIRMED),
  t(S.FACULTY_MEETING, S.DRAFT_IN_PROGRESS, 'Habilitar anteproyecto', COORD),
  reject(S.FACULTY_MEETING),
  t(S.DRAFT_IN_PROGRESS, S.DRAFT_UNDER_REVIEW, 'Enviar anteproyecto a revisión', [R.STUDENT]),
  reject(S.DRAFT_IN_PROGRESS),
  t(S.DRAFT_UNDER_REVIEW, S.DRAFT_APPROVED, 'Aprobar anteproyecto', [R.DIRECTOR]),
  t(S.DRAFT_UNDER_REVIEW, S.DRAFT_IN_PROGRESS, 'Solicitar correcciones', [R.DIRECTOR], 'warning'),
  reject(S.DRAFT_UNDER_REVIEW, 'Rechazar anteproyecto'),
  t(S.DRAFT_APPROVED, S.ADVISOR_ASSIGNED, 'Asignar asesor', COORD),
  t(S.ADVISOR_ASSIGNED, S.WORK_STARTED, 'Iniciar trabajo', [R.ADVISOR]),
  reject(S.ADVISOR_ASSIGNED),
  t(S.WORK_STARTED, S.IN_DEVELOPMENT, 'Pasar a desarrollo', [R.ADVISOR]),
  t(S.IN_DEVELOPMENT, S.ADVANCES_SUBMITTED, 'Enviar avance', [R.STUDENT]),
  t(S.IN_DEVELOPMENT, S.WORK_COMPLETED, 'Marcar trabajo como completado', [R.ADVISOR]),
  t(S.ADVANCES_SUBMITTED, S.ADVISOR_FEEDBACK, 'Pedir cambios al avance', [R.ADVISOR]),
  t(S.ADVANCES_SUBMITTED, S.IN_DEVELOPMENT, 'Aprobar avance', [R.ADVISOR]),
  t(S.ADVISOR_FEEDBACK, S.ADVANCES_SUBMITTED, 'Reenviar avance', [R.STUDENT]),
  t(S.ADVISOR_FEEDBACK, S.IN_DEVELOPMENT, 'Volver a desarrollo', [R.ADVISOR]),
  t(S.ADVISOR_FEEDBACK, S.WORK_COMPLETED, 'Marcar trabajo como completado', [R.ADVISOR]),
  t(S.WORK_COMPLETED, S.IN_DEVELOPMENT, 'Devolver a desarrollo', COORD, 'warning'),
  t(S.WORK_COMPLETED, S.PRESENTATION_SCHEDULED, 'Programar defensa', COORD),
  reject(S.WORK_COMPLETED),
  t(S.PRESENTATION_SCHEDULED, S.PRESENTATION_DONE, 'Marcar defensa como realizada', COORD),
  t(S.PRESENTATION_SCHEDULED, S.GRADED, 'Registrar calificación', [R.JURADO, R.EVALUATOR]),
  t(S.PRESENTATION_DONE, S.GRADED, 'Registrar calificación', [R.JURADO, R.EVALUATOR]),
  t(S.GRADED, S.APPROVED, 'Aprobar trabajo', [R.JURADO, R.EVALUATOR]),
  t(S.GRADED, S.REJECTED, 'No aprobar trabajo', [R.JURADO, R.EVALUATOR], 'danger'),
  t(S.APPROVED, S.PUBLISHED, 'Publicar en el repositorio', COORD),
  // Estado heredado de la primera versión: su única salida es volver a Cobros.
  t(S.PENDING_PAYMENT, S.REGISTERED, 'Pasar a Cobros', COORD),
];

/** Pasos con pantalla propia: piden datos que un cambio de estado simple no tiene. */
const DEDICATED: Partial<Record<ThesisStatus, string>> = {
  [S.PROPOSAL_REVIEW]: 'La propuesta la envía el estudiante con su firma',
  [S.CAJA_PENDING]: 'Cobros debe fijar el monto del pago',
  [S.PAYMENT_CONFIRMED]: 'Caja debe confirmar el pago',
  [S.ADVISOR_ASSIGNED]: 'Usa "Asignar asesor" y elige a la persona',
  [S.ADVANCES_SUBMITTED]: 'El avance lo envía el estudiante',
};

/** Explica dónde se hace un paso que no admite el cambio de estado simple. */
export function dedicatedStep(from: ThesisStatus, to: ThesisStatus): string | null {
  if (to === S.REGISTERED && from !== S.REGISTRO_PROCESSING && from !== S.PENDING_PAYMENT) return 'El pago se devuelve desde la pantalla de pagos';
  if (from === S.ADVANCES_SUBMITTED) return 'Revisa el avance del estudiante: el estado cambia al aprobarlo o devolverlo';
  return DEDICATED[to] ?? null;
}

const MANAGERS: UserRole[] = [R.COORDINATOR, R.ADMIN];

export const MIN_REASON = 10;

export const findTransition = (from: ThesisStatus, to: ThesisStatus) =>
  TRANSITIONS.find((x) => x.from === from && x.to === to);

export const canExecute = (x: Transition, role: UserRole) => MANAGERS.includes(role) || x.owner.includes(role);

export const transitionsFor = (from: ThesisStatus, role: UserRole) =>
  TRANSITIONS.filter((x) => x.from === from && canExecute(x, role));

// ── Requisitos previos ───────────────────────────────────────────────────────

export interface WorkFacts {
  signed: boolean;
  eligible: boolean;
  hasDraft: boolean;
  approvedAdvances: number;
  pendingAdvances: number;
  blockingFeedback: number;
  hasAdvisor: boolean;
  presentationAt: Date | null;
  jurors: number;
  /** Notas finales del jurado asignado. */
  grades: number[];
  hasAbstract: boolean;
  /** Última versión del trabajo final: revisada y aprobada. */
  finalWorkApproved: boolean;
  authorAuthorized: boolean;
}

export const PASSING_GRADE = 70;
export const average = (grades: number[]) => grades.reduce((a, b) => a + b, 0) / (grades.length || 1);

/** Lista de lo que falta para poder pasar a `to`. Vacía si se puede. */
export function missingRequirements(to: ThesisStatus, f: WorkFacts, now = new Date(), from?: ThesisStatus): string[] {
  const checks: [boolean, string][] = [];
  switch (to) {
    case S.PROPOSAL_REVIEW:
      checks.push([f.signed, 'La propuesta debe estar firmada por el estudiante']);
      break;
    case S.PROPOSAL_APPROVED:
      checks.push(
        [f.signed, 'La propuesta no tiene la firma del estudiante'],
        [f.eligible, 'La elegibilidad académica del estudiante no está validada'],
      );
      break;
    case S.DRAFT_UNDER_REVIEW:
      checks.push([f.hasDraft, 'Falta el anteproyecto: súbelo como documento o redáctalo en el editor']);
      break;
    case S.ADVISOR_ASSIGNED:
    case S.WORK_STARTED:
      checks.push([f.hasAdvisor, 'El trabajo no tiene asesor asignado']);
      break;
    case S.WORK_COMPLETED:
      checks.push(
        [f.approvedAdvances > 0, 'El asesor debe haber aprobado al menos un avance'],
        [f.pendingAdvances === 0, `Hay ${f.pendingAdvances} avance(s) sin revisar`],
        [f.blockingFeedback === 0, `Hay ${f.blockingFeedback} observación(es) bloqueante(s) sin resolver`],
      );
      break;
    case S.PRESENTATION_SCHEDULED:
      checks.push([!!f.presentationAt && f.jurors > 0, 'Programa la defensa con su fecha y su jurado']);
      break;
    case S.PRESENTATION_DONE:
      checks.push(
        [!!f.presentationAt, 'No hay una defensa programada'],
        [!f.presentationAt || f.presentationAt <= now, 'La fecha de la defensa aún no ha llegado. Si se adelantó, reagéndala primero'],
      );
      break;
    case S.GRADED:
      checks.push([f.grades.length > 0, 'El jurado aún no ha registrado calificaciones']);
      break;
    case S.APPROVED:
      checks.push(
        [f.grades.length > 0 && f.grades.length >= f.jurors, `Faltan calificaciones del jurado (${f.grades.length} de ${f.jurors})`],
        [!f.grades.length || average(f.grades) >= PASSING_GRADE, `El promedio del jurado es menor de ${PASSING_GRADE}`],
      );
      break;
    case S.PUBLISHED:
      checks.push(
        [f.hasAbstract, 'Falta el resumen del trabajo'],
        [f.finalWorkApproved, 'Falta el documento final aprobado en su última versión'],
        [f.authorAuthorized, 'El estudiante aún no autoriza la publicación'],
      );
      break;
    case S.REJECTED:
      if (from === S.GRADED) {
        checks.push(
          [f.grades.length >= f.jurors, `Faltan calificaciones del jurado (${f.grades.length} de ${f.jurors})`],
          [average(f.grades) < PASSING_GRADE, 'El promedio del jurado es aprobatorio'],
        );
      }
      break;
  }
  return checks.filter(([ok]) => !ok).map(([, message]) => message);
}
