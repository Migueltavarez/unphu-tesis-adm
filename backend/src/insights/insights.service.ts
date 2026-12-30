import { Injectable } from '@nestjs/common';
import { AdvanceStatus, Prisma, MeetingStatus, ThesisStatus, UserRole } from '@prisma/client';
import { AccessUser, JUROR_ROLES } from '../common/access/thesis-access.service';
import { DOCUMENT_LABEL, STATUS_LABEL } from '../common/labels';
import { documentScope, inboxTypes } from '../documents/document.rules';
import { evaluateMilestones } from '../milestones/milestone-plan';
import { PrismaService } from '../prisma/prisma.service';
import { CLOSED_STATUSES } from '../risk/risk.rules';
import { stageTimes } from './stage-times';

type EventKind = 'status' | 'document' | 'advance' | 'meeting' | 'defense' | 'payment' | 'advisor' | 'extension';

export interface TimelineEvent {
  id: string;
  kind: EventKind;
  at: Date;
  title: string;
  detail?: string | null;
  actor?: string | null;
}

const NAME = { select: { firstName: true, lastName: true } } as const;
const fullName = (u?: { firstName: string; lastName: string } | null) => (u ? `${u.firstName} ${u.lastName}` : null);
/** El contenido académico no es asunto de los departamentos administrativos. */
const ADMINISTRATIVE: UserRole[] = [UserRole.REGISTRO, UserRole.COBROS, UserRole.CAJA];

@Injectable()
export class InsightsService {
  constructor(private readonly prisma: PrismaService) {}

  async timeline(thesisWorkId: string, user: AccessUser): Promise<TimelineEvent[]> {
    const where = { thesisWorkId };
    const academic = !ADMINISTRATIVE.includes(user.role);
    const [history, documents, advances, meetings, presentation, advisorChanges, extensions] = await Promise.all([
      this.prisma.statusHistory.findMany({ where }),
      this.prisma.document.findMany({ where: { ...where, ...documentScope(user.role) } }),
      academic ? this.prisma.advance.findMany({ where }) : [],
      academic ? this.prisma.meeting.findMany({ where: { ...where, status: MeetingStatus.CONFIRMED } }) : [],
      this.prisma.presentation.findUnique({ where }),
      this.prisma.advisorChange.findMany({
        where: { ...where, fromAdvisorId: { not: null } }, include: { fromAdvisor: { select: { user: NAME } }, toAdvisor: { select: { user: NAME } } },
      }),
      academic ? this.prisma.extensionRequest.findMany({ where }) : [],
    ]);

    const people = [
      ...history.map((h) => h.changedById),
      ...documents.flatMap((d) => [d.uploadedById, d.reviewedById]),
      ...advisorChanges.map((c) => c.changedById),
    ].filter((id): id is string => !!id);
    const names = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: [...new Set(people)] } }, select: { id: true, firstName: true, lastName: true } }))
        .map((u) => [u.id, fullName(u)]),
    );
    const by = (id?: string | null) => (id ? names.get(id) ?? null : null);

    const events: TimelineEvent[] = [
      ...history.map((h) => ({
        id: h.id, kind: 'status' as const, at: h.createdAt, title: STATUS_LABEL[h.toStatus], detail: h.notes, actor: by(h.changedById),
      })),
      ...documents.map((d) => ({
        id: d.id, kind: 'document' as const, at: d.createdAt, actor: by(d.uploadedById),
        title: `${DOCUMENT_LABEL[d.type]}: versión ${d.version}`, detail: [d.name, d.changeNote].filter(Boolean).join(' · '),
      })),
      ...documents.filter((d) => d.reviewedAt).map((d) => ({
        id: `${d.id}-review`, kind: 'document' as const, at: d.reviewedAt as Date, actor: by(d.reviewedById),
        title: `${DOCUMENT_LABEL[d.type]} ${d.reviewStatus === 'APPROVED' ? 'aprobado' : 'con correcciones'} (versión ${d.version})`, detail: d.reviewNote,
      })),
      ...advances.map((a) => ({ id: a.id, kind: 'advance' as const, at: a.submittedAt, title: `Avance ${a.version} enviado`, detail: a.title })),
      ...advances.filter((a) => a.reviewedAt).map((a) => ({
        id: `${a.id}-review`, kind: 'advance' as const, at: a.reviewedAt as Date,
        title: `Avance ${a.version} ${a.status === AdvanceStatus.APPROVED ? 'aprobado' : 'devuelto con observaciones'}`, detail: a.title,
      })),
      ...meetings.map((m) => ({
        id: m.id, kind: 'meeting' as const, at: m.scheduledAt, title: m.completed ? 'Reunión realizada' : 'Reunión programada',
        detail: [m.location, m.agenda].filter(Boolean).join(' · ') || null,
      })),
      ...advisorChanges.map((c) => ({
        id: c.id, kind: 'advisor' as const, at: c.createdAt, actor: by(c.changedById), detail: c.reason,
        title: `Cambio de asesor: ${fullName(c.fromAdvisor?.user) ?? 'sin asesor'} → ${fullName(c.toAdvisor?.user)}`,
      })),
      ...extensions.map((e) => ({
        id: e.id, kind: 'extension' as const, at: e.createdAt, title: `Prórroga solicitada (${e.days} días)`, detail: e.reason,
      })),
      ...extensions.filter((e) => e.coordinatorDecidedAt).map((e) => ({
        id: `${e.id}-decision`, kind: 'extension' as const, at: e.coordinatorDecidedAt as Date,
        title: e.status === 'APPROVED' ? `Prórroga concedida (${e.approvedDays ?? e.days} días)` : 'Prórroga rechazada', detail: e.coordinatorNote,
      })),
    ];
    if (presentation && presentation.scheduledAt > new Date() && !presentation.completed) {
      events.push({ id: presentation.id, kind: 'defense', at: presentation.scheduledAt, title: 'Defensa programada', detail: presentation.location });
    }
    return events.sort((a, b) => b.at.getTime() - a.at.getTime());
  }

  // ── Agenda ───────────────────────────────────────────────────────────────

  /** Los trabajos en los que participa cada rol; el staff académico ve todos. */
  private scope(user: AccessUser): Prisma.ThesisWorkWhereInput {
    if (user.role === UserRole.STUDENT) return { student: { userId: user.id } };
    if (user.role === UserRole.ADVISOR) return { advisor: { userId: user.id } };
    if (JUROR_ROLES.includes(user.role)) return { presentation: { jurors: { some: { userId: user.id } } } };
    if (ADMINISTRATIVE.includes(user.role)) return { id: { in: [] } };
    return {};
  }

  /** Documentos cuya última versión espera la revisión de este rol. */
  async pendingDocuments(user: AccessUser) {
    const types = inboxTypes(user.role);
    if (!types.length) return [];
    const scope = ADMINISTRATIVE.includes(user.role) ? {} : this.scope(user);
    const latest = await this.prisma.document.findMany({
      where: {
        type: { in: types }, archivedAt: null,
        // Con el pago confirmado, el recibo ya cumplió su función.
        NOT: { type: 'RECEIPT', thesisWork: { payment: { status: 'CONFIRMED' } } },
        thesisWork: { AND: [scope, { status: { notIn: CLOSED_STATUSES } }] },
      },
      distinct: ['seriesId'],
      orderBy: [{ seriesId: 'asc' }, { version: 'desc' }],
      select: {
        id: true, type: true, name: true, version: true, createdAt: true, reviewStatus: true, uploadedById: true, thesisWorkId: true,
        thesisWork: { select: { title: true, student: { select: { user: NAME } } } },
      },
    });
    return latest
      .filter((d) => d.reviewStatus === 'PENDING' && d.uploadedById !== user.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(({ thesisWork, reviewStatus: _, uploadedById: __, ...d }) => ({
        ...d, workTitle: thesisWork.title, student: fullName(thesisWork.student?.user),
      }));
  }

  async agenda(user: AccessUser, from: Date, to: Date) {
    const scope = this.scope(user);
    const range = { gte: from, lte: to };
    const juror = JUROR_ROLES.includes(user.role);
    const work = { select: { id: true, title: true, status: true, student: { select: { user: NAME } } } } as const;
    const [meetings, defenses, milestones] = await Promise.all([
      juror ? [] : this.prisma.meeting.findMany({ where: { status: MeetingStatus.CONFIRMED, scheduledAt: range, thesisWork: scope }, include: { thesisWork: work } }),
      this.prisma.presentation.findMany({ where: { scheduledAt: range, thesisWork: scope }, include: { thesisWork: work } }),
      juror ? [] : this.prisma.milestone.findMany({
        where: { dueDate: range, required: true, completedAt: null, thesisWork: { AND: [scope, { status: { notIn: CLOSED_STATUSES } }] } },
        include: { thesisWork: work },
      }),
    ]);
    const base = (w: (typeof defenses)[number]['thesisWork']) => ({ thesisWorkId: w.id, workTitle: w.title, student: fullName(w.student?.user) });
    // Un hito cumplido por el avance de la tesis ya no es una fecha pendiente.
    const pending = milestones.filter((m) => evaluateMilestones([m], m.thesisWork.status, new Date())[0]?.state !== 'DONE');
    return [
      ...meetings.map((m) => ({
        id: m.id, kind: 'meeting' as const, at: m.scheduledAt, allDay: false, done: m.completed,
        title: 'Reunión', location: m.location, link: m.virtualLink, ...base(m.thesisWork),
      })),
      ...defenses.map((d) => ({
        id: d.id, kind: 'defense' as const, at: d.scheduledAt, allDay: false, done: d.completed,
        title: 'Defensa', location: d.location, link: d.virtualLink, ...base(d.thesisWork),
      })),
      ...pending.map((m) => ({
        id: m.id, kind: 'milestone' as const, at: m.dueDate, allDay: true, done: false,
        title: `Fecha meta: ${m.name}`, location: null, link: null, ...base(m.thesisWork),
      })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());
  }

  // ── Proceso ──────────────────────────────────────────────────────────────

  async process() {
    const active = { status: { notIn: [...CLOSED_STATUSES, ThesisStatus.APPROVED] } };
    const [history, advisors, recent] = await Promise.all([
      this.prisma.statusHistory.findMany({ select: { thesisWorkId: true, toStatus: true, createdAt: true }, orderBy: { createdAt: 'asc' } }),
      this.prisma.advisor.findMany({
        where: { user: { isActive: true } },
        select: {
          id: true, maxWorkload: true, user: NAME,
          thesisWorks: { where: active, select: { advances: { where: { status: { in: [AdvanceStatus.SUBMITTED, AdvanceStatus.UNDER_REVIEW] } }, select: { submittedAt: true } } } },
        },
      }),
      this.prisma.statusHistory.findMany({
        orderBy: { createdAt: 'desc' }, take: 10,
        include: { thesisWork: { select: { id: true, title: true, student: { select: { user: NAME } } } } },
      }),
    ]);
    const actors = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: recent.map((r) => r.changedById) } }, select: { id: true, firstName: true, lastName: true } }))
        .map((u) => [u.id, fullName(u)]),
    );
    return {
      stages: stageTimes(history),
      advisors: advisors
        .map((a) => {
          const pending = a.thesisWorks.flatMap((w) => w.advances);
          const oldest = Math.min(...pending.map((p) => p.submittedAt.getTime()));
          return {
            id: a.id, name: fullName(a.user), active: a.thesisWorks.length, max: a.maxWorkload, pendingReviews: pending.length,
            oldestPendingDays: pending.length ? Math.floor((Date.now() - oldest) / 86_400_000) : null,
          };
        })
        .sort((a, b) => b.active / (b.max || 1) - a.active / (a.max || 1)),
      recent: recent.map((r) => ({
        id: r.id, at: r.createdAt, status: r.toStatus, actor: actors.get(r.changedById) ?? null,
        thesisWorkId: r.thesisWork.id, title: r.thesisWork.title, student: fullName(r.thesisWork.student?.user),
      })),
    };
  }
}
