import { DocumentType as D, ThesisStatus as S, UserRole as R } from '@prisma/client';
import { REQUIRED_DOCUMENTS, canReviewType, canSeeType, detectFormat, requirementState } from './document.rules';

const draft = REQUIRED_DOCUMENTS.find((d) => d.type === D.DRAFT)!;

describe('Reglas de documentos', () => {
  it('reconoce el formato por el contenido, no por el nombre', () => {
    expect(detectFormat(Buffer.from('%PDF-1.7'))).toBe('pdf');
    expect(detectFormat(Buffer.from('89504e470d0a1a0a00', 'hex'))).toBe('png');
    expect(detectFormat(Buffer.from('<html><script>'))).toBeNull();
    expect(detectFormat(Buffer.alloc(0))).toBeNull();
  });

  it('Cobros y Caja solo ven comprobantes', () => {
    expect(canSeeType(R.CAJA, D.RECEIPT)).toBe(true);
    expect(canSeeType(R.CAJA, D.FINAL_WORK)).toBe(false);
    expect(canSeeType(R.COORDINATOR, D.FINAL_WORK)).toBe(true);
  });

  it('el jurado lee el trabajo, no los comprobantes de pago', () => {
    for (const role of [R.JURADO, R.EVALUATOR]) {
      expect(canSeeType(role, D.FINAL_WORK)).toBe(true);
      expect(canSeeType(role, D.RECEIPT)).toBe(false);
    }
  });

  it('el estudiante nunca revisa sus propios documentos', () => {
    for (const type of Object.values(D)) expect(canReviewType(R.STUDENT, type)).toBe(false);
  });

  it('una entrega pasa por: más adelante, falta, en revisión, por corregir y lista', () => {
    expect(requirementState(draft, S.POSTULATION)).toBe('UPCOMING');
    expect(requirementState(draft, S.PENDING_PAYMENT)).toBe('UPCOMING');
    expect(requirementState(draft, S.DRAFT_IN_PROGRESS)).toBe('MISSING');
    expect(requirementState(draft, S.DRAFT_IN_PROGRESS, { reviewStatus: 'PENDING' })).toBe('IN_REVIEW');
    expect(requirementState(draft, S.DRAFT_IN_PROGRESS, { reviewStatus: 'CHANGES_REQUESTED' })).toBe('CHANGES_REQUESTED');
    expect(requirementState(draft, S.IN_DEVELOPMENT)).toBe('DONE');
  });
});
