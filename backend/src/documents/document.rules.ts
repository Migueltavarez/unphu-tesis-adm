import { DocumentType, Prisma, ThesisStatus, UserRole } from '@prisma/client';

const R = UserRole;
const D = DocumentType;

/** Documentos de los que solo hay uno por trabajo: subir otro crea una versión nueva. */
export const SINGLE_SERIES: DocumentType[] = [D.PROPOSAL, D.DRAFT, D.FINAL_WORK];

/** Cobros y Caja solo necesitan los comprobantes, y el jurado no los ve; el resto del staff ve el expediente. */
const FOR_JURORS = Object.values(D).filter((type) => type !== D.RECEIPT);
const VISIBLE: Partial<Record<UserRole, DocumentType[]>> = {
  [R.COBROS]: [D.RECEIPT],
  [R.CAJA]: [D.RECEIPT],
  [R.JURADO]: FOR_JURORS,
  [R.EVALUATOR]: FOR_JURORS,
};

export const documentScope = (role: UserRole): Prisma.DocumentWhereInput =>
  VISIBLE[role] ? { type: { in: VISIBLE[role] } } : {};

export const canSeeType = (role: UserRole, type: DocumentType) => VISIBLE[role]?.includes(type) ?? true;

/** Quién sube cada tipo. Actas y certificados son institucionales. */
const STUDENT_TYPES: DocumentType[] = [D.PROPOSAL, D.RECEIPT, D.DRAFT, D.FINAL_WORK, D.PRESENTATION, D.OTHER];
export const UPLOADS: Partial<Record<UserRole, DocumentType[]>> = {
  [R.STUDENT]: STUDENT_TYPES,
  [R.ADVISOR]: [D.OTHER],
  [R.REGISTRO]: [D.CERTIFICATE, D.OTHER],
  [R.COORDINATOR]: Object.values(D),
  [R.ADMIN]: Object.values(D),
};

/** Quién revisa cada tipo (el asesor, solo en sus trabajos). */
const REVIEWERS: Partial<Record<DocumentType, UserRole[]>> = {
  [D.RECEIPT]: [R.COBROS, R.CAJA],
  [D.DRAFT]: [R.DIRECTOR, R.ADVISOR],
  [D.FINAL_WORK]: [R.ADVISOR, R.DIRECTOR],
  [D.PRESENTATION]: [R.ADVISOR],
  [D.OTHER]: [R.ADVISOR, R.REGISTRO],
};
export const canReviewType = (role: UserRole, type: DocumentType) =>
  role === R.COORDINATOR || role === R.ADMIN || !!REVIEWERS[type]?.includes(role);

/** Tipos que un rol tiene en su bandeja; Coordinación y Administración pueden revisar todos, pero no es su turno. */
export const inboxTypes = (role: UserRole): DocumentType[] =>
  Object.values(D).filter((type) => REVIEWERS[type]?.includes(role));

/** Lo que el estudiante debe entregar y desde qué etapa se le pide. */
export const REQUIRED_DOCUMENTS: { type: DocumentType; from: ThesisStatus; until: ThesisStatus; label: string; hint: string }[] = [
  {
    type: D.DRAFT, from: ThesisStatus.DRAFT_IN_PROGRESS, until: ThesisStatus.DRAFT_APPROVED,
    label: 'Anteproyecto', hint: 'Dirección lo revisa. También puedes redactarlo en el editor.',
  },
  {
    type: D.FINAL_WORK, from: ThesisStatus.WORK_COMPLETED, until: ThesisStatus.PUBLISHED,
    label: 'Trabajo final', hint: 'Versión definitiva en PDF. Tu asesor la aprueba antes de publicarla.',
  },
];

const ORDER = Object.values(ThesisStatus);
// El estado heredado va al final del enum, pero es una etapa inicial.
const step = (status: ThesisStatus) => (status === ThesisStatus.PENDING_PAYMENT ? 0 : ORDER.indexOf(status));

export type RequirementState = 'UPCOMING' | 'MISSING' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'DONE';

export function requirementState(
  item: (typeof REQUIRED_DOCUMENTS)[number], status: ThesisStatus, latest?: { reviewStatus: string } | null,
): RequirementState {
  if (latest?.reviewStatus === 'APPROVED') return 'DONE';
  if (latest?.reviewStatus === 'CHANGES_REQUESTED') return 'CHANGES_REQUESTED';
  if (latest) return 'IN_REVIEW';
  if (step(status) < step(item.from)) return 'UPCOMING';
  return step(status) >= step(item.until) ? 'DONE' : 'MISSING';
}

/** El contenido debe corresponder al formato declarado, no solo la extensión. */
export function detectFormat(buffer: Buffer): 'pdf' | 'png' | 'jpg' | 'webp' | 'zip' | 'ole' | null {
  const hex = buffer.subarray(0, 8).toString('hex');
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (hex === '89504e470d0a1a0a') return 'png';
  if (hex.startsWith('ffd8ff')) return 'jpg';
  if (hex.startsWith('504b0304')) return 'zip';
  if (hex === 'd0cf11e0a1b11ae1') return 'ole';
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

/** MIME aceptados → contenido esperado y extensión con la que se guarda. */
export const FORMATS: Record<string, { magic: ReturnType<typeof detectFormat>; ext: string }> = {
  'application/pdf': { magic: 'pdf', ext: 'pdf' },
  'image/png': { magic: 'png', ext: 'png' },
  'image/jpeg': { magic: 'jpg', ext: 'jpg' },
  'image/webp': { magic: 'webp', ext: 'webp' },
  'application/msword': { magic: 'ole', ext: 'doc' },
  'application/vnd.ms-excel': { magic: 'ole', ext: 'xls' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { magic: 'zip', ext: 'docx' },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { magic: 'zip', ext: 'xlsx' },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': { magic: 'zip', ext: 'pptx' },
};
