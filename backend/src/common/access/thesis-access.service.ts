import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * - record: ver el expediente (pago, presentación, notas). Todo el staff que interviene y el jurado asignado.
 * - read:   leer el contenido de la tesis. Dueño, asesor asignado, jurado asignado y staff académico.
 * - review: comentar y cambiar el estado de secciones. Dueño, asesor asignado y Coordinación.
 * - write:  modificar el contenido. Dueño y Coordinación.
 * - advise: responder y cerrar reuniones. Asesor asignado, Coordinación y Dirección.
 * - meet:   pedir, programar o cancelar reuniones. Los mismos y el dueño.
 */
export type AccessMode = 'record' | 'read' | 'review' | 'write' | 'advise' | 'meet';

export interface AccessUser {
  id: string;
  role: UserRole;
}

const MANAGERS: UserRole[] = [UserRole.ADMIN, UserRole.COORDINATOR];
const ACADEMIC: UserRole[] = [...MANAGERS, UserRole.DIRECTOR];

/** Cuentas de jurado: solo ven los trabajos cuya presentación les asignaron. */
export const JUROR_ROLES: UserRole[] = [UserRole.JURADO, UserRole.EVALUATOR];

const RULES: Record<AccessMode, { owner: boolean; advisor: boolean; juror: boolean; staff: UserRole[] }> = {
  record: { owner: true, advisor: true, juror: true, staff: [...ACADEMIC, UserRole.REGISTRO, UserRole.COBROS, UserRole.CAJA] },
  read: { owner: true, advisor: true, juror: true, staff: ACADEMIC },
  review: { owner: true, advisor: true, juror: false, staff: MANAGERS },
  write: { owner: true, advisor: false, juror: false, staff: MANAGERS },
  advise: { owner: false, advisor: true, juror: false, staff: ACADEMIC },
  meet: { owner: true, advisor: true, juror: false, staff: ACADEMIC },
};

const PARTICIPANTS = {
  student: { select: { userId: true } },
  advisor: { select: { userId: true } },
  presentation: { select: { jurors: { select: { userId: true } } } },
} as const;

type Participants = {
  student: { userId: string } | null;
  advisor: { userId: string } | null;
  presentation: { jurors: { userId: string }[] } | null;
};

/** Control de acceso por trabajo de grado para todo lo que cuelga de él. */
@Injectable()
export class ThesisAccessService {
  constructor(private readonly prisma: PrismaService) {}

  can(work: Participants, user: AccessUser, mode: AccessMode): boolean {
    const rule = RULES[mode];
    if (rule.staff.includes(user.role)) return true;
    if (rule.owner && user.role === UserRole.STUDENT) return work.student?.userId === user.id;
    if (rule.advisor && user.role === UserRole.ADVISOR) return work.advisor?.userId === user.id;
    if (rule.juror && JUROR_ROLES.includes(user.role)) {
      return !!work.presentation?.jurors.some((j) => j.userId === user.id);
    }
    return false;
  }

  private assert(work: Participants, user: AccessUser, mode: AccessMode) {
    if (!this.can(work, user, mode)) {
      throw new ForbiddenException('No tienes acceso a este trabajo');
    }
  }

  async assertThesis(thesisWorkId: string, user: AccessUser, mode: AccessMode) {
    const work = await this.prisma.thesisWork.findUnique({ where: { id: thesisWorkId }, select: PARTICIPANTS });
    if (!work) throw new NotFoundException('Trabajo de grado no encontrado');
    this.assert(work, user, mode);
  }

  /** Para servicios con reglas propias: si es jurado, exige que esté asignado. */
  async assertIfJuror(thesisWorkId: string, userId: string, role: UserRole) {
    if (JUROR_ROLES.includes(role)) await this.assertThesis(thesisWorkId, { id: userId, role }, 'read');
  }

  async assertDocument(documentId: string, user: AccessUser, mode: AccessMode) {
    const doc = await this.prisma.thesisDocument.findUnique({
      where: { id: documentId },
      select: { thesisWork: { select: PARTICIPANTS } },
    });
    if (!doc) throw new NotFoundException('Documento no encontrado');
    this.assert(doc.thesisWork, user, mode);
  }

  async assertNode(nodeId: string, user: AccessUser, mode: AccessMode) {
    const node = await this.prisma.documentNode.findUnique({
      where: { id: nodeId },
      select: { document: { select: { thesisWork: { select: PARTICIPANTS } } } },
    });
    if (!node) throw new NotFoundException('Nodo no encontrado');
    this.assert(node.document.thesisWork, user, mode);
  }

  async assertComment(commentId: string, user: AccessUser, mode: AccessMode) {
    const comment = await this.prisma.nodeComment.findUnique({ where: { id: commentId }, select: { nodeId: true } });
    if (!comment) throw new NotFoundException('Comentario no encontrado');
    await this.assertNode(comment.nodeId, user, mode);
  }

  async assertMeeting(meetingId: string, user: AccessUser, mode: AccessMode) {
    const meeting = await this.prisma.meeting.findUnique({ where: { id: meetingId }, select: { thesisWorkId: true } });
    if (!meeting) throw new NotFoundException('Reunión no encontrada');
    await this.assertThesis(meeting.thesisWorkId, user, mode);
  }

  private async blockWork(blockId: string): Promise<Participants | null> {
    const block = await this.prisma.block.findUnique({
      where: { id: blockId },
      select: { isDeleted: true, node: { select: { document: { select: { thesisWork: { select: PARTICIPANTS } } } } } },
    });
    return block && !block.isDeleted ? block.node.document.thesisWork : null;
  }

  async assertBlock(blockId: string, user: AccessUser, mode: AccessMode) {
    const work = await this.blockWork(blockId);
    if (!work) throw new NotFoundException('Bloque no encontrado');
    this.assert(work, user, mode);
  }

  /** Permisos para la edición en vivo; null si no puede ni leer el bloque. */
  async blockPermissions(blockId: string, user: AccessUser): Promise<{ canWrite: boolean } | null> {
    const work = await this.blockWork(blockId);
    if (!work || !this.can(work, user, 'read')) return null;
    return { canWrite: this.can(work, user, 'write') };
  }
}
