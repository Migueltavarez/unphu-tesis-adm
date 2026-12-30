import { DocumentType, ThesisStatus, WorkType } from '@prisma/client';

/** Nombres visibles de cada etapa: los mismos que usa la interfaz. */
export const STATUS_LABEL: Record<ThesisStatus, string> = {
  POSTULATION:          'Postulación',
  ACADEMIC_VALIDATION:  'Validación Académica',
  PROPOSAL_FORM:        'Formulario de Propuesta',
  PROPOSAL_REVIEW:      'Revisión de Propuesta',
  PROPOSAL_APPROVED:    'Propuesta Aprobada',
  REGISTRO_PROCESSING:  'En Proceso – Registro',
  REGISTERED:           'Registrado',
  COBROS_PROCESSING:    'En Cobros',
  CAJA_PENDING:         'Pendiente de Caja',
  PAYMENT_CONFIRMED:    'Pago Confirmado',
  FACULTY_MEETING:      'Reunión con Facultad',
  DRAFT_IN_PROGRESS:    'Elaborando Anteproyecto',
  DRAFT_UNDER_REVIEW:   'Anteproyecto en Revisión',
  DRAFT_APPROVED:       'Anteproyecto Aprobado',
  ADVISOR_ASSIGNED:     'Asesor Asignado',
  WORK_STARTED:         'Trabajo Iniciado',
  IN_DEVELOPMENT:       'En Desarrollo',
  ADVANCES_SUBMITTED:   'Avances Enviados',
  ADVISOR_FEEDBACK:     'Retroalimentación del Asesor',
  WORK_COMPLETED:       'Trabajo Completado',
  PRESENTATION_SCHEDULED: 'Presentación Programada',
  PRESENTATION_DONE:    'Presentación Realizada',
  GRADED:               'Calificado',
  APPROVED:             'Aprobado',
  PUBLISHED:            'Publicado',
  REJECTED:             'Rechazado',
  PENDING_PAYMENT:      'Pendiente de Pago',
};

export const TYPE_LABEL: Record<WorkType, string> = { TESIS: 'Tesis', MONOGRAFICO: 'Monográfico' };

export const DOCUMENT_LABEL: Record<DocumentType, string> = {
  PROPOSAL: 'Propuesta',
  RECEIPT: 'Comprobante de pago',
  DRAFT: 'Anteproyecto',
  FINAL_WORK: 'Trabajo final',
  PRESENTATION: 'Presentación de la defensa',
  CERTIFICATE: 'Certificado',
  OTHER: 'Documento',
};
