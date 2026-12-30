import { ThesisStatus, UserRole } from '@prisma/client';

// Quién se entera de cada cambio de estado y qué se le dice. Un mismo cambio
// avisa a quien espera el resultado y a quien le toca actuar.

const S = ThesisStatus;
const R = UserRole;

export type Audience = 'student' | 'advisor' | 'jury' | UserRole;

export interface Notice {
  to: Audience;
  type: string;
  title: string;
  message: string;
  /** Además de la notificación interna, envía correo. */
  email?: boolean;
}

export interface NoticeContext {
  title: string;
  studentName: string;
  advisorName?: string | null;
  notes?: string | null;
  from: ThesisStatus;
  amount?: string | null;
  defense?: string | null;
}

export function noticesFor(to: ThesisStatus, c: NoticeContext): Notice[] {
  const work = `"${c.title}"`;
  const why = c.notes ? ` Motivo: ${c.notes}` : '';
  const student = (title: string, message: string, email = true): Notice => ({ to: 'student', type: 'STATUS_CHANGED', title, message, email });
  const act = (role: Audience, title: string, message: string, email = false): Notice => ({ to: role, type: 'ACTION_REQUIRED', title, message, email });

  switch (to) {
    case S.PROPOSAL_REVIEW:
      return [act(R.COORDINATOR, 'Propuesta por revisar', `${c.studentName} envió la propuesta ${work}.`)];
    case S.PROPOSAL_FORM:
      return [student(
        c.from === S.PROPOSAL_REVIEW ? 'Tu propuesta necesita correcciones' : 'Completa tu propuesta',
        c.from === S.PROPOSAL_REVIEW ? `Coordinación devolvió ${work}.${why}` : `Ya puedes completar y firmar la propuesta de ${work}.`,
      )];
    case S.PROPOSAL_APPROVED:
      return [student('Propuesta aprobada', `Coordinación aprobó la propuesta ${work}. El siguiente paso es el registro.`)];
    case S.REGISTRO_PROCESSING:
      return [
        student('Tu expediente está en Registro', `Registro está procesando ${work}.`, false),
        act(R.REGISTRO, 'Expediente por registrar', `${c.studentName}: ${work}.`),
      ];
    case S.REGISTERED:
      return c.from === S.REGISTRO_PROCESSING || c.from === S.PENDING_PAYMENT
        ? [
            student('Trabajo registrado', 'Registro completó tu expediente. Cobros fijará el monto a pagar.', false),
            act(R.COBROS, 'Monto por fijar', `${c.studentName}: ${work}.`),
          ]
        : [
            student('Tu pago fue devuelto', `Cobros debe revisar tu pago de nuevo.${why}`),
            act(R.COBROS, 'Pago devuelto por revisar', `${c.studentName}: ${work}.${why}`),
          ];
    case S.CAJA_PENDING:
      return [
        student('Ya puedes pagar tu inscripción', `Pasa por Caja${c.amount ? ` a pagar ${c.amount}` : ' a realizar tu pago'} por la inscripción de ${work}.`),
        act(R.CAJA, 'Pago por confirmar', `${c.studentName}: ${work}${c.amount ? ` (${c.amount})` : ''}.`),
      ];
    case S.PAYMENT_CONFIRMED:
      return [
        { ...student('Pago confirmado', 'Caja confirmó tu pago. Coordinación convocará la reunión con Dirección.'), type: 'PAYMENT_CONFIRMED' },
        act(R.COORDINATOR, 'Pago confirmado: convoca la reunión', `${c.studentName} completó el pago de ${work}.`),
      ];
    case S.FACULTY_MEETING:
      return [
        student('Reunión con Dirección', `Coordinación está organizando la reunión para definir el tema de ${work}.`, false),
        act(R.DIRECTOR, 'Reunión de tema por realizar', `${c.studentName}: ${work}.`),
      ];
    case S.DRAFT_IN_PROGRESS:
      return [c.from === S.DRAFT_UNDER_REVIEW
        ? student('Tu anteproyecto necesita correcciones', `Dirección revisó ${work}.${why}`)
        : student('Ya puedes preparar tu anteproyecto', `Redáctalo o súbelo y envíalo a revisión desde "Documentos".`)];
    case S.DRAFT_UNDER_REVIEW:
      return [act(R.DIRECTOR, 'Anteproyecto por revisar', `${c.studentName} envió el anteproyecto de ${work}.`, true)];
    case S.DRAFT_APPROVED:
      return [
        student('Anteproyecto aprobado', `Dirección aprobó el anteproyecto de ${work}. Coordinación te asignará un asesor.`),
        act(R.COORDINATOR, 'Asesor por asignar', `${c.studentName}: ${work}.`),
      ];
    case S.ADVISOR_ASSIGNED:
      return [
        student('Tienes asesor asignado', `${c.advisorName ?? 'Tu asesor'} acompañará tu trabajo ${work}.`),
        act('advisor', 'Nuevo trabajo asignado', `Eres asesor de ${c.studentName}: ${work}. Inicia el trabajo para que pueda enviar avances.`, true),
      ];
    case S.WORK_STARTED:
      return [student('Tu asesor inició el trabajo', `Ya puedes enviar avances de ${work}.`)];
    case S.IN_DEVELOPMENT:
      return c.from === S.WORK_COMPLETED ? [student('Tu trabajo volvió a desarrollo', `Coordinación devolvió ${work}.${why}`)] : [];
    case S.WORK_COMPLETED:
      return [
        student('Trabajo completado', `Tu asesor dio por completado ${work}. Sube el documento final y espera la fecha de tu defensa.`),
        act(R.COORDINATOR, 'Defensa por programar', `${c.studentName}: ${work}.`),
      ];
    case S.PRESENTATION_SCHEDULED: {
      const when = c.defense ?? 'la fecha indicada en la plataforma';
      return [
        { ...student('Tu defensa está programada', `Defenderás ${work} el ${when}.`), type: 'DEFENSE_SCHEDULED' },
        { to: 'advisor', type: 'DEFENSE_SCHEDULED', title: 'Defensa programada', message: `${c.studentName} defenderá ${work} el ${when}.`, email: true },
        { to: 'jury', type: 'DEFENSE_SCHEDULED', title: 'Eres jurado de una defensa', message: `${c.studentName} defenderá ${work} el ${when}.`, email: true },
      ];
    }
    case S.PRESENTATION_DONE:
      return [
        student('Defensa realizada', 'El jurado registrará tus calificaciones.', false),
        act('jury', 'Calificación por registrar', `Registra tu calificación de ${work}.`),
      ];
    case S.APPROVED:
      return [
        student('¡Tu trabajo fue aprobado!', `${work}. ${c.notes ? `${c.notes}. ` : ''}Sube el documento final y autoriza su publicación en el repositorio.`),
        { to: 'advisor', type: 'STATUS_CHANGED', title: 'Trabajo aprobado', message: `${c.studentName} aprobó ${work}.` },
        { to: R.COORDINATOR, type: 'STATUS_CHANGED', title: 'Trabajo aprobado', message: `${c.studentName}: ${work}.` },
      ];
    case S.REJECTED:
      return [
        student(c.from === S.GRADED ? 'Tu trabajo no fue aprobado' : 'Tu trabajo fue rechazado', `${work}.${why}`),
        { to: 'advisor', type: 'STATUS_CHANGED', title: 'Trabajo rechazado', message: `${c.studentName}: ${work}.${why}` },
      ];
    case S.PUBLISHED:
      return [
        student('Tu trabajo está publicado', `${work} ya se puede consultar en el repositorio.`),
        { to: 'advisor', type: 'STATUS_CHANGED', title: 'Trabajo publicado', message: `${work} ya está en el repositorio.` },
      ];
    default:
      return []; // avances y notas parciales tienen sus propios avisos
  }
}
