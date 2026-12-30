import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AdvanceStatus, AuditAction, DocumentReviewStatus, DocumentType, Prisma, ThesisStatus, UserRole } from '@prisma/client';
import { STATUS_LABEL } from '../common/labels';
import { PrismaService } from '../prisma/prisma.service';
import {
  MIN_REASON, WorkFacts, canExecute, dedicatedStep, findTransition, missingRequirements, transitionsFor,
} from './workflow.rules';

export interface Actor { id: string; role: UserRole }

export interface StatusChange {
  thesisWorkId: string;
  from: ThesisStatus;
  to: ThesisStatus;
  actorId: string;
  notes?: string | null;
  /** Otros campos del trabajo que cambian junto con el estado. */
  data?: Prisma.ThesisWorkUncheckedUpdateInput;
  /** ADMIN se saltó la tabla o un requisito: queda señalado en la bitácora. */
  override?: string[];
}

export const STATUS_CHANGED = 'thesis.status-changed';

@Injectable()
export class WorkflowService {
  constructor(private readonly prisma: PrismaService, private readonly events: EventEmitter2) {}

  /** Hechos del expediente que exigen los requisitos previos. */
  async facts(thesisWorkId: string, tx: Prisma.TransactionClient = this.prisma): Promise<WorkFacts> {
    const [work, advances, blockingFeedback, finalWork, draftFiles, draftText] = await Promise.all([
      tx.thesisWork.findUniqueOrThrow({
        where: { id: thesisWorkId },
        select: {
          firma: true, advisorId: true, abstract: true, publicationAuthorizedAt: true,
          student: { select: { isEligible: true } },
          presentation: { select: { scheduledAt: true, juryMembers: true, jurors: { select: { userId: true } } } },
          grades: { select: { evaluatorId: true, finalGrade: true } },
        },
      }),
      tx.advance.groupBy({ by: ['status'], where: { thesisWorkId }, _count: true }),
      tx.feedbackItem.count({ where: { thesisWorkId, severity: 'BLOCKING', status: 'OPEN' } }),
      tx.document.findFirst({
        where: { thesisWorkId, type: DocumentType.FINAL_WORK, archivedAt: null },
        orderBy: [{ createdAt: 'desc' }, { version: 'desc' }],
        select: { reviewStatus: true },
      }),
      tx.document.count({ where: { thesisWorkId, type: DocumentType.DRAFT, archivedAt: null } }),
      tx.block.count({
        where: { isDeleted: false, wordCount: { gt: 0 }, node: { document: { thesisWorkId, docType: 'ANTEPROYECTO' } } },
      }),
    ]);
    const count = (...statuses: AdvanceStatus[]) =>
      advances.filter((a) => statuses.includes(a.status)).reduce((sum, a) => sum + a._count, 0);
    const jurors = work.presentation?.jurors ?? [];
    return {
      signed: !!work.firma?.trim(),
      eligible: !!work.student?.isEligible,
      hasDraft: draftFiles + draftText > 0,
      approvedAdvances: count(AdvanceStatus.APPROVED),
      pendingAdvances: count(AdvanceStatus.SUBMITTED, AdvanceStatus.UNDER_REVIEW),
      blockingFeedback,
      hasAdvisor: !!work.advisorId,
      presentationAt: work.presentation?.scheduledAt ?? null,
      // Puede haber nombres antiguos sin cuenta: mientras falten, no se decide.
      jurors: Math.max(jurors.length, work.presentation?.juryMembers.length ?? 0),
      grades: work.grades
        .filter((g) => g.finalGrade != null && jurors.some((j) => j.userId === g.evaluatorId))
        .map((g) => g.finalGrade as number),
      hasAbstract: !!work.abstract?.trim(),
      finalWorkApproved: finalWork?.reviewStatus === DocumentReviewStatus.APPROVED,
      authorAuthorized: !!work.publicationAuthorizedAt,
    };
  }

  /** Acciones disponibles para un rol, con lo que falta para cada una. */
  async available(thesisWorkId: string, status: ThesisStatus, role: UserRole) {
    const options = transitionsFor(status, role).filter((x) => !dedicatedStep(x.from, x.to));
    if (!options.length) return [];
    const facts = await this.facts(thesisWorkId);
    return options.map((x) => ({
      to: x.to,
      label: x.label,
      tone: x.tone,
      requiresReason: x.requiresReason,
      /** La decide otro rol: Coordinación solo interviene para destrabar. */
      exceptional: !x.owner.includes(role) && !(role === UserRole.ADMIN && x.owner.includes(UserRole.COORDINATOR)),
      missing: missingRequirements(x.to, facts, new Date(), status),
    }));
  }

  /** Cambio de estado pedido por una persona: valida rol, orden, motivo y requisitos. */
  async request(thesisWorkId: string, to: ThesisStatus, actor: Actor, notes?: string, data?: StatusChange['data']) {
    const work = await this.prisma.thesisWork.findUnique({ where: { id: thesisWorkId }, select: { status: true } });
    if (!work) throw new NotFoundException('Trabajo de grado no encontrado');
    if (work.status === to) throw new BadRequestException('El trabajo ya está en ese estado');

    const reason = notes?.trim() ?? '';
    const transition = findTransition(work.status, to);
    if (transition && !canExecute(transition, actor.role)) {
      throw new ForbiddenException('Tu rol no puede realizar este cambio de estado');
    }

    const missing: string[] = [];
    if (!transition) missing.push(`No se puede cambiar de "${STATUS_LABEL[work.status]}" a "${STATUS_LABEL[to]}". Transición no permitida.`);
    const dedicated = transition && dedicatedStep(work.status, to);
    if (dedicated) missing.push(dedicated);
    missing.push(...missingRequirements(to, await this.facts(thesisWorkId), new Date(), work.status));

    if (missing.length && actor.role !== UserRole.ADMIN) throw new BadRequestException(missing);
    if (missing.length && reason.length < MIN_REASON) {
      throw new BadRequestException(['Es una corrección excepcional: escribe la justificación (mínimo 10 caracteres)', ...missing]);
    }
    if (transition?.requiresReason && reason.length < MIN_REASON) {
      throw new BadRequestException('Escribe el motivo para que el estudiante sepa qué corregir (mínimo 10 caracteres)');
    }

    return this.change({ thesisWorkId, from: work.status, to, actorId: actor.id, notes: reason || null, data, override: missing });
  }

  /**
   * Aplica el cambio junto con `extra` en una sola transacción y avisa después.
   * Lo usan también los pasos con regla propia (pagos, avances, defensa, notas),
   * para que ninguno pueda cambiar el estado sin dejar historial.
   */
  async change<T = void>(input: StatusChange, extra?: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    const result = await this.prisma.$transaction(async (tx) => {
      const value = extra ? await extra(tx) : undefined;
      await this.write(tx, input);
      return value;
    });
    this.notify(input);
    return result as T;
  }

  /** Escribe estado, historial y bitácora. Quien llama abre la transacción y luego llama a `notify`. */
  async write(tx: Prisma.TransactionClient, { thesisWorkId, from, to, actorId, notes, data, override }: StatusChange) {
    const now = new Date();
    // Condicionado al estado leído: dos personas a la vez no pisan sus decisiones.
    const { count } = await tx.thesisWork.updateMany({
      where: { id: thesisWorkId, status: from },
      data: {
        ...data,
        status: to,
        ...(to === ThesisStatus.APPROVED ? { approvedAt: now } : {}),
        ...(to === ThesisStatus.PUBLISHED ? { publishedAt: now } : {}),
        rejectionReason: to === ThesisStatus.REJECTED ? notes ?? null : null,
      },
    });
    if (!count) throw new ConflictException('Otra persona acaba de cambiar este trabajo. Actualiza la página e intenta de nuevo');

    if (to === ThesisStatus.PRESENTATION_DONE) {
      await tx.presentation.updateMany({ where: { thesisWorkId, completed: false }, data: { completed: true, completedAt: now } });
    }
    // Decidir sobre el anteproyecto es revisar el documento entregado: una sola decisión, un solo resultado.
    if (from === ThesisStatus.DRAFT_UNDER_REVIEW && to !== ThesisStatus.REJECTED) {
      const draft = await tx.document.findFirst({ where: { thesisWorkId, type: 'DRAFT', archivedAt: null }, orderBy: { version: 'desc' } });
      if (draft?.reviewStatus === 'PENDING') {
        await tx.document.update({
          where: { id: draft.id },
          data: { reviewStatus: to === ThesisStatus.DRAFT_APPROVED ? 'APPROVED' : 'CHANGES_REQUESTED', reviewNote: notes, reviewedById: actorId, reviewedAt: now },
        });
      }
    }
    await tx.statusHistory.create({ data: { thesisWorkId, fromStatus: from, toStatus: to, changedById: actorId, notes } });
    await tx.auditLog.create({
      data: {
        userId: actorId, action: AuditAction.STATUS_CHANGE, entity: 'ThesisWork', entityId: thesisWorkId,
        oldValues: { status: from },
        newValues: { status: to, ...(notes ? { notes } : {}), ...(override?.length ? { override } : {}) },
      },
    });
  }

  notify({ thesisWorkId, from, to, actorId, notes }: StatusChange) {
    this.events.emit(STATUS_CHANGED, { thesisWorkId, oldStatus: from, newStatus: to, actorId, notes });
  }
}
