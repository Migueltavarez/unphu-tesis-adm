import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  HttpException,
} from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { AccessUser, JUROR_ROLES, ThesisAccessService } from '../common/access/thesis-access.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateThesisWorkDto,
  UpdateThesisWorkDto,
  UpdateStatusDto,
  AssignAdvisorDto,
  ChangeAdvisorDto,
  ThesisWorkQueryDto,
  BulkStatusDto,
  BulkReminderDto,
} from './dto/thesis-work.dto';
import { ThesisStatus, UserRole, AuditAction, Prisma } from '@prisma/client';
import { LEVEL_LABEL, RiskService } from '../risk/risk.service';
import { dedicatedStep, findTransition } from '../workflow/workflow.rules';
import { STATUS_LABEL, TYPE_LABEL } from '../common/labels';
import { toCsv } from '../common/http/csv';
import { MilestonesService } from '../milestones/milestones.service';
import { STATUS_CHANGED, WorkflowService } from '../workflow/workflow.service';
import { documentScope } from '../documents/document.rules';
import { AuditService } from '../audit/audit.service';

const THESIS_INCLUDE = {
  student: { include: { user: { select: { firstName: true, lastName: true, email: true } }, career: true } },
  advisor: { include: { user: { select: { firstName: true, lastName: true, email: true } } } },
  career: true,
  payment: true,
  draft: true,
  presentation: { include: { jurors: { select: { userId: true } } } },
  grades: true,
  _count: { select: { advances: true, documents: true } },
};

const EDITABLE_PROPOSAL: ThesisStatus[] = [ThesisStatus.POSTULATION, ThesisStatus.PROPOSAL_FORM];
const CLOSED: ThesisStatus[] = [ThesisStatus.APPROVED, ThesisStatus.PUBLISHED, ThesisStatus.REJECTED];

@Injectable()
export class ThesisWorksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventEmitter: EventEmitter2,
    private readonly risk: RiskService,
    private readonly milestones: MilestonesService,
    private readonly audit: AuditService,
    private readonly access: ThesisAccessService,
    private readonly workflow: WorkflowService,
  ) {}

  /** Trabajos activos del asesor (para respetar su carga máxima). */
  private activeWorkload(advisorId: string) {
    return this.prisma.thesisWork.count({
      where: { advisorId, status: { notIn: [ThesisStatus.APPROVED, ThesisStatus.PUBLISHED, ThesisStatus.REJECTED] } },
    });
  }

  // Caché en memoria con TTL para las agregaciones pesadas de dashboards
  // (metrics = 8 queries; monthly = 1 query + reduce). Reduce la carga sobre
  // la BD cuando varios usuarios de staff refrescan sus paneles a la vez.
  private readonly statsCache = new Map<string, { data: any; expiresAt: number }>();
  private readonly STATS_TTL_MS = 30_000;

  private async cachedStat<T>(key: string, producer: () => Promise<T>): Promise<T> {
    const now = Date.now();
    const hit = this.statsCache.get(key);
    if (hit && hit.expiresAt > now) return hit.data as T;
    const data = await producer();
    this.statsCache.set(key, { data, expiresAt: now + this.STATS_TTL_MS });
    return data;
  }

  @OnEvent(STATUS_CHANGED)
  invalidateStatsCache() {
    this.statsCache.clear();
  }

  async create(studentId: string, dto: CreateThesisWorkDto) {
    const student = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!student) throw new NotFoundException('Estudiante no encontrado');

    if (!student.isEligible) {
      throw new ForbiddenException(
        'Tu elegibilidad académica no ha sido validada aún. Contacta con Coordinación o el Dpto. de Registro.',
      );
    }

    const active = await this.prisma.thesisWork.findFirst({
      where: { studentId, status: { notIn: [ThesisStatus.REJECTED, ThesisStatus.PUBLISHED] } },
    });
    if (active) throw new BadRequestException('Ya tienes un trabajo de grado activo');

    const thesisWork = await this.prisma.thesisWork.create({
      data: {
        studentId,
        careerId: dto.careerId,
        title: dto.title,
        type: dto.type,
        abstract: dto.abstract,
        keywords: dto.keywords || [],
        year: new Date().getFullYear(),
        status: ThesisStatus.POSTULATION,
      },
      include: THESIS_INCLUDE,
    });

    await this.createStatusHistory(thesisWork.id, null, ThesisStatus.POSTULATION, student.userId, 'Postulación enviada');

    // Plan de hitos del programa: fechas meta desde hoy. No bloquea la
    // postulación si falla; se reintenta al consultar los hitos.
    await this.milestones.ensureForWork(thesisWork.id).catch(() => undefined);

    this.invalidateStatsCache();
    this.eventEmitter.emit('thesis.created', { thesisWork });
    return thesisWork;
  }

  /** Trabajos que el usuario puede ver, con los filtros de la lista. */
  private async listWhere(query: ThesisWorkQueryDto, user: AccessUser): Promise<Prisma.ThesisWorkWhereInput> {
    const { status, careerId, year, search, advisorId, type, risk } = query;
    const text = { contains: search?.trim(), mode: 'insensitive' as const };
    const where: Prisma.ThesisWorkWhereInput = {
      ...(status?.length && { status: { in: status } }),
      ...(careerId && { careerId }),
      ...(year && { year }),
      ...(type && { type }),
      ...(advisorId && { advisorId: advisorId === 'none' ? null : advisorId }),
      ...(search?.trim() && {
        OR: [
          { title: text },
          { abstract: text },
          { student: { matricula: text } },
          // Cada palabra debe estar en el nombre o en el apellido: "Ana Martínez".
          {
            student: {
              user: { AND: search.trim().split(/\s+/).map((word) => ({ OR: ['firstName', 'lastName'].map((f) => ({ [f]: { contains: word, mode: 'insensitive' } })) })) },
            },
          },
        ],
      }),
    };

    // Por la relación, no por el perfil: quien aún no tiene perfil no ve ninguno.
    if (user.role === UserRole.STUDENT) where.student = { userId: user.id };
    else if (user.role === UserRole.ADVISOR) where.advisor = { userId: user.id };
    else if (JUROR_ROLES.includes(user.role)) where.presentation = { jurors: { some: { userId: user.id } } };

    if (risk?.length) {
      const works = await this.prisma.thesisWork.findMany({ where, select: { id: true, status: true, createdAt: true } });
      const levels = await this.risk.computeFor(works);
      return { id: { in: works.filter((w) => risk.includes(levels.get(w.id)?.level)).map((w) => w.id) } };
    }
    return where;
  }

  async findAll(query: ThesisWorkQueryDto, userRole: UserRole, userId?: string) {
    const { page = 1, limit = 20, sort = 'updatedAt', order = 'desc' } = query;
    const where = await this.listWhere(query, { id: userId, role: userRole });
    const orderBy: Prisma.ThesisWorkOrderByWithRelationInput[] =
      sort === 'student' ? [{ student: { user: { lastName: order } } }] : [{ [sort]: order }];

    const [data, total] = await Promise.all([
      this.prisma.thesisWork.findMany({
        where, include: THESIS_INCLUDE, orderBy: [...orderBy, { id: 'asc' }],
        skip: (page - 1) * limit, take: limit,
      }),
      this.prisma.thesisWork.count({ where }),
    ]);

    return {
      data: await this.risk.attach(data),
      total, page, limit, totalPages: Math.ceil(total / limit),
    };
  }

  async exportCsv(query: ThesisWorkQueryDto, user: AccessUser) {
    const works = await this.risk.attach(await this.prisma.thesisWork.findMany({
      where: await this.listWhere(query, user), include: THESIS_INCLUDE, orderBy: { createdAt: 'desc' },
    }));
    const day = (d?: Date | null) => d?.toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' });
    return toCsv(
      ['Título', 'Tipo', 'Etapa', 'Seguimiento', 'Días sin movimiento', 'Carrera', 'Estudiante', 'Matrícula', 'Correo', 'Asesor', 'Año', 'Inicio', 'Última actualización'],
      works.map((w) => [
        w.title, TYPE_LABEL[w.type] ?? w.type, STATUS_LABEL[w.status], w.risk ? LEVEL_LABEL[w.risk.level] : '', w.risk?.daysInactive,
        w.career?.name, `${w.student.user.firstName} ${w.student.user.lastName}`, w.student.matricula, w.student.user.email,
        w.advisor ? `${w.advisor.user.firstName} ${w.advisor.user.lastName}` : '', w.year, day(w.createdAt), day(w.updatedAt),
      ]),
    );
  }

  // ── Acciones en lote ─────────────────────────────────────────────────────
  // Cada trabajo valida por separado: los que no cumplen quedan como estaban
  // y se explica por qué.

  async bulkStatus({ ids, status, notes }: BulkStatusDto, user: AccessUser) {
    const results: { id: string; ok: boolean; message?: string }[] = [];
    for (const id of [...new Set(ids)]) {
      try {
        const { status: from } = await this.findOneRaw(id);
        // En lote solo el flujo normal: las excepciones de ADMIN se hacen una a una.
        if (!findTransition(from, status)) throw new BadRequestException(`No se puede pasar de "${STATUS_LABEL[from]}" a "${STATUS_LABEL[status]}"`);
        const option = (await this.workflow.available(id, from, user.role)).find((t) => t.to === status);
        if (!option) throw new BadRequestException(dedicatedStep(from, status) ?? 'Este paso no se puede hacer en lote');
        if (option.missing.length) throw new BadRequestException(option.missing.join('. '));
        await this.workflow.request(id, status, user, notes);
        results.push({ id, ok: true });
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        const body = error.getResponse() as { message?: string | string[] } | string;
        const message = typeof body === 'string' ? body : [body.message].flat().join('. ');
        results.push({ id, ok: false, message });
      }
    }
    return { updated: results.filter((r) => r.ok).length, results };
  }

  async bulkReminder({ ids, message }: BulkReminderDto, user: AccessUser) {
    const works = await this.prisma.thesisWork.findMany({
      where: { id: { in: ids } }, select: { id: true, title: true, student: { select: { userId: true } } },
    });
    for (const work of works) {
      this.eventEmitter.emit('thesis.reminder', { thesisWorkId: work.id, title: work.title, userId: work.student.userId, message: message.trim() });
    }
    await this.audit.log(user.id, AuditAction.CREATE, 'ThesisWork.reminder', undefined, null, { ids: works.map((w) => w.id), message });
    return { sent: works.length };
  }

  async findOne(id: string, userId: string, userRole: UserRole) {
    const thesisWork = await this.prisma.thesisWork.findUnique({
      where: { id },
      include: {
        ...THESIS_INCLUDE,
        statusHistory: { orderBy: { createdAt: 'asc' } },
        advances: {
          include: {
            comments: {
              where: userRole === UserRole.STUDENT ? { isPrivate: false } : undefined,
              include: { author: { select: { firstName: true, lastName: true } } },
              orderBy: { createdAt: 'asc' },
            },
          },
          orderBy: { version: 'desc' },
        },
        documents: { where: { archivedAt: null, ...documentScope(userRole) }, orderBy: { createdAt: 'desc' } },
        meetings: { orderBy: { scheduledAt: 'desc' } },
      },
    });

    if (!thesisWork) throw new NotFoundException('Trabajo de grado no encontrado');
    this.checkAccess(thesisWork, userId, userRole);
    await this.access.assertIfJuror(id, userId, userRole);
    const actors = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(thesisWork.statusHistory.map((h) => h.changedById))] } },
      select: { id: true, firstName: true, lastName: true, role: true },
    });
    const statusHistory = thesisWork.statusHistory.map((h) => ({ ...h, changedBy: actors.find((a) => a.id === h.changedById) ?? null }));
    return this.risk.attachOne({ ...thesisWork, statusHistory });
  }

  async update(id: string, dto: UpdateThesisWorkDto, userId: string, userRole: UserRole) {
    const thesisWork = await this.findOneRaw(id);
    this.checkAccess(thesisWork, userId, userRole);

    if (userRole === UserRole.STUDENT) {
      const touchesProposal = dto.title !== undefined || dto.type !== undefined || dto.careerId !== undefined;
      if (touchesProposal && !EDITABLE_PROPOSAL.includes(thesisWork.status)) {
        throw new BadRequestException('El título, el tipo y la carrera no cambian después de enviar la propuesta. Solicítalo a Coordinación');
      }
      if (CLOSED.includes(thesisWork.status)) throw new BadRequestException('El trabajo está cerrado y no se puede modificar');
      if (dto.definitiveTopic !== undefined) throw new ForbiddenException('El tema definitivo lo registra Coordinación');
    }
    if (userRole === UserRole.ADVISOR) throw new ForbiddenException('El asesor no modifica los datos del trabajo');

    const updated = await this.prisma.thesisWork.update({
      where: { id },
      data: dto,
      include: THESIS_INCLUDE,
    });
    const before = Object.fromEntries(Object.keys(dto).map((key) => [key, (thesisWork as any)[key] ?? null]));
    await this.audit.log(userId, AuditAction.UPDATE, 'ThesisWork', id, before, { ...dto });

    return updated;
  }

  async updateStatus(id: string, dto: UpdateStatusDto, changedById: string, changedByRole: UserRole) {
    // El asesor es el único rol acotado a recursos: solo cambia los trabajos que
    // le asignaron. El resto es staff institucional que actúa sobre cualquiera.
    if (changedByRole === UserRole.ADVISOR) {
      const work = await this.findOneRaw(id);
      if (work.advisor?.userId !== changedById) throw new ForbiddenException('No tienes acceso a este trabajo de grado');
    }
    if (dto.definitiveTopic && dto.status !== ThesisStatus.DRAFT_IN_PROGRESS) {
      throw new BadRequestException('El tema definitivo se registra al habilitar el anteproyecto');
    }
    await this.workflow.request(
      id, dto.status, { id: changedById, role: changedByRole }, dto.notes || dto.rejectionReason,
      dto.definitiveTopic ? { definitiveTopic: dto.definitiveTopic.trim() } : undefined,
    );
    return this.withInclude(id);
  }

  /** Acciones que el usuario puede hacer ahora y lo que falta para cada una. */
  async transitions(id: string, user: AccessUser) {
    await this.access.assertThesis(id, user, 'record');
    const { status } = await this.findOneRaw(id);
    return this.workflow.available(id, status, user.role);
  }

  private withInclude(id: string) {
    return this.prisma.thesisWork.findUnique({ where: { id }, include: THESIS_INCLUDE });
  }

  // ── Pasos del estudiante ─────────────────────────────────────────────────

  private async assertOwner(id: string, userId: string) {
    const work = await this.findOneRaw(id);
    if (work.student?.userId !== userId) throw new ForbiddenException('No tienes acceso a este trabajo');
    return work;
  }

  async submitDraft(id: string, userId: string, notes?: string) {
    await this.assertOwner(id, userId);
    await this.workflow.request(id, ThesisStatus.DRAFT_UNDER_REVIEW, { id: userId, role: UserRole.STUDENT }, notes);
    return this.withInclude(id);
  }

  /** El autor autoriza, o retira la autorización, antes de que el trabajo se publique. */
  async authorizePublication(id: string, userId: string, authorized: boolean) {
    const work = await this.assertOwner(id, userId);
    if (work.status !== ThesisStatus.APPROVED) {
      throw new BadRequestException(
        work.status === ThesisStatus.PUBLISHED
          ? 'El trabajo ya está publicado. Escribe a Coordinación si necesitas retirarlo'
          : 'Podrás autorizar la publicación cuando el trabajo esté aprobado',
      );
    }
    await this.prisma.thesisWork.update({
      where: { id },
      data: { publicationAuthorizedAt: authorized ? new Date() : null, publicationAuthorizedById: authorized ? userId : null },
    });
    await this.audit.log(userId, AuditAction.UPDATE, 'ThesisWork.publicationAuthorization', id,
      { authorized: !!work.publicationAuthorizedAt }, { authorized });
    if (authorized) this.eventEmitter.emit('thesis.publication-authorized', { thesisWorkId: id });
    return this.withInclude(id);
  }

  async assignAdvisor(id: string, dto: AssignAdvisorDto, coordinatorId: string) {
    const [thesisWork, advisor] = await Promise.all([
      this.findOneRaw(id),
      this.prisma.advisor.findUnique({
        where: { id: dto.advisorId },
        include: { user: { select: { firstName: true, lastName: true, isActive: true } } },
      }),
    ]);

    if (!advisor?.user.isActive) throw new NotFoundException('Asesor no encontrado o inactivo');
    // Con asesor ya asignado se usa "cambiar asesor" (exige motivo y no
    // retrocede el estado del trabajo a ADVISOR_ASSIGNED).
    if (thesisWork.advisorId) {
      throw new BadRequestException('Este trabajo ya tiene asesor. Usa "Cambiar asesor" e indica el motivo');
    }

    if (thesisWork.status !== ThesisStatus.DRAFT_APPROVED) {
      throw new BadRequestException('El asesor se asigna cuando Dirección aprueba el anteproyecto');
    }
    const workload = await this.activeWorkload(dto.advisorId);

    if (workload >= advisor.maxWorkload) {
      throw new BadRequestException('El asesor ha alcanzado su carga máxima de trabajos');
    }

    await this.workflow.change(
      {
        thesisWorkId: id, from: thesisWork.status, to: ThesisStatus.ADVISOR_ASSIGNED, actorId: coordinatorId,
        notes: `Asesor asignado: ${advisor.user.firstName} ${advisor.user.lastName}`,
        data: { advisorId: dto.advisorId },
      },
      (tx) => tx.advisorChange.create({
        data: {
          thesisWorkId: id, fromAdvisorId: null, toAdvisorId: dto.advisorId,
          reason: 'Asignación inicial', changedById: coordinatorId,
        },
      }),
    );
    return this.withInclude(id);
  }

  // ── Cambio de asesor ─────────────────────────────────────────────────────
  // Reasignación por salida, año sabático, etc. El nuevo asesor hereda todo
  // el historial (avances, retroalimentación, reuniones y prórrogas son del
  // trabajo) y el cambio queda registrado con su motivo.

  async changeAdvisor(id: string, dto: ChangeAdvisorDto, changedById: string) {
    const work = await this.prisma.thesisWork.findUnique({
      where: { id },
      select: {
        id: true, title: true, status: true, advisorId: true,
        student: { select: { userId: true } },
        advisor: { select: { userId: true, user: { select: { firstName: true, lastName: true } } } },
      },
    });
    if (!work) throw new NotFoundException('Trabajo de grado no encontrado');
    if (!work.advisorId) throw new BadRequestException('Este trabajo aún no tiene asesor: usa "Asignar asesor"');
    if (([ThesisStatus.PUBLISHED, ThesisStatus.REJECTED, ThesisStatus.PENDING_PAYMENT] as ThesisStatus[]).includes(work.status)) {
      throw new BadRequestException('No se puede cambiar el asesor de un trabajo cerrado');
    }
    if (dto.advisorId === work.advisorId) throw new BadRequestException('Ese ya es el asesor actual del trabajo');

    const advisor = await this.prisma.advisor.findUnique({
      where: { id: dto.advisorId },
      include: { user: { select: { id: true, firstName: true, lastName: true, isActive: true } } },
    });
    if (!advisor || !advisor.user.isActive) throw new NotFoundException('Asesor no encontrado o inactivo');
    if ((await this.activeWorkload(dto.advisorId)) >= advisor.maxWorkload) {
      throw new BadRequestException(`${advisor.user.firstName} ${advisor.user.lastName} ya tiene su carga máxima de trabajos (${advisor.maxWorkload})`);
    }

    const reason = dto.reason.trim();
    await this.prisma.$transaction([
      this.prisma.thesisWork.update({ where: { id }, data: { advisorId: dto.advisorId } }),
      this.prisma.advisorChange.create({
        data: { thesisWorkId: id, fromAdvisorId: work.advisorId, toAdvisorId: dto.advisorId, reason, changedById },
      }),
    ]);
    const fromName = `${work.advisor?.user.firstName ?? ''} ${work.advisor?.user.lastName ?? ''}`.trim();
    const toName = `${advisor.user.firstName} ${advisor.user.lastName}`;
    await this.audit.log(changedById, AuditAction.UPDATE, 'ThesisWork.advisor', id,
      { advisorId: work.advisorId, advisor: fromName }, { advisorId: dto.advisorId, advisor: toName, reason });

    this.eventEmitter.emit('thesis.advisor-changed', {
      thesisWorkId: id, title: work.title, reason,
      studentUserId: work.student?.userId, fromUserId: work.advisor?.userId, toUserId: advisor.user.id, fromName, toName,
    });
    this.invalidateStatsCache();
    return this.advisorHistory(id, changedById, UserRole.COORDINATOR);
  }

  async advisorHistory(id: string, userId: string, role: UserRole) {
    const work = await this.findOneRaw(id);
    this.checkAccess(work, userId, role);
    await this.access.assertIfJuror(id, userId, role);
    const person = { select: { user: { select: { firstName: true, lastName: true } } } };
    return this.prisma.advisorChange.findMany({
      where: { thesisWorkId: id },
      include: { fromAdvisor: person, toAdvisor: person },
      orderBy: { createdAt: 'asc' },
    });
  }

  async getMetrics() {
    return this.cachedStat('metrics', () => this.computeMetrics());
  }

  private async computeMetrics() {
    const [total, byStatus, byCareerRaw, byType, byYear, careers, gradeStats, nodeStats] = await Promise.all([
      this.prisma.thesisWork.count(),
      this.prisma.thesisWork.groupBy({ by: ['status'], _count: true }),
      this.prisma.thesisWork.groupBy({ by: ['careerId'], _count: true }),
      this.prisma.thesisWork.groupBy({ by: ['type'], _count: true }),
      this.prisma.thesisWork.groupBy({ by: ['year'], _count: true, orderBy: { year: 'asc' } }),
      this.prisma.career.findMany({ select: { id: true, name: true, code: true } }),
      this.prisma.grade.aggregate({ _avg: { finalGrade: true }, _min: { finalGrade: true }, _max: { finalGrade: true }, _count: { finalGrade: true } }),
      this.prisma.documentNode.groupBy({ by: ['status'], _count: true }),
    ]);

    // Enrich careers with names
    const careerMap = Object.fromEntries(careers.map((c) => [c.id, c]));
    const byCareer = byCareerRaw.map((r) => ({
      careerId: r.careerId,
      careerName: careerMap[r.careerId ?? '']?.name ?? 'Sin carrera',
      careerCode: careerMap[r.careerId ?? '']?.code ?? '',
      count: r._count,
    }));

    // Funnel stages
    const statusMap = Object.fromEntries(byStatus.map((s) => [s.status, s._count]));
    const funnel = [
      { stage: 'Postulaciones', count: total },
      { stage: 'En desarrollo', count: (statusMap['IN_DEVELOPMENT'] ?? 0) + (statusMap['WORK_STARTED'] ?? 0) + (statusMap['ADVANCES_SUBMITTED'] ?? 0) },
      { stage: 'Completados', count: statusMap['WORK_COMPLETED'] ?? 0 },
      { stage: 'Presentados', count: (statusMap['PRESENTATION_SCHEDULED'] ?? 0) + (statusMap['PRESENTATION_DONE'] ?? 0) + (statusMap['GRADED'] ?? 0) },
      { stage: 'Aprobados', count: statusMap['APPROVED'] ?? 0 },
      { stage: 'Publicados', count: statusMap['PUBLISHED'] ?? 0 },
    ];

    const approved = (statusMap['APPROVED'] ?? 0) + (statusMap['PUBLISHED'] ?? 0);
    const rejected = statusMap['REJECTED'] ?? 0;
    const approvalRate = approved + rejected > 0 ? Math.round((approved / (approved + rejected)) * 100) : null;

    return {
      total,
      byStatus,
      byCareer,
      byType,
      byYear: byYear.map((y) => ({ year: y.year, count: y._count })),
      funnel,
      approvalRate,
      grades: {
        avg: gradeStats._avg.finalGrade ? Math.round(gradeStats._avg.finalGrade * 10) / 10 : null,
        min: gradeStats._min.finalGrade,
        max: gradeStats._max.finalGrade,
        total: gradeStats._count.finalGrade,
      },
      sections: {
        byStatus: nodeStats.map((s) => ({ status: s.status, count: s._count })),
        total: nodeStats.reduce((sum, s) => sum + s._count, 0),
        approved: nodeStats.find((s) => s.status === 'APPROVED')?._count ?? 0,
      },
    };
  }

  async getMonthlyStats() {
    return this.cachedStat('monthly', () => this.computeMonthlyStats());
  }

  private async computeMonthlyStats() {
    const since = new Date();
    since.setMonth(since.getMonth() - 11);
    since.setDate(1);
    since.setHours(0, 0, 0, 0);

    const works = await this.prisma.thesisWork.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true },
    });

    const now = new Date();
    const months: { key: string; label: string; nuevos: number }[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('es-DO', { month: 'short', year: '2-digit' });
      months.push({ key, label, nuevos: 0 });
    }

    for (const w of works) {
      const d = new Date(w.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const entry = months.find((m) => m.key === key);
      if (entry) entry.nuevos++;
    }

    return months.map(({ label, nuevos }) => ({ month: label, nuevos }));
  }

  private async findOneRaw(id: string) {
    const work = await this.prisma.thesisWork.findUnique({
      where: { id },
      include: {
        student: { select: { userId: true } },
        advisor:  { select: { userId: true } },
      },
    });
    if (!work) throw new NotFoundException('Trabajo de grado no encontrado');
    return work;
  }

  async submitProposal(id: string, firma: string, userId: string) {
    const work = await this.assertOwner(id, userId);
    if (!EDITABLE_PROPOSAL.includes(work.status)) {
      throw new BadRequestException('El trabajo no está en una etapa donde se puede enviar la propuesta');
    }
    await this.workflow.change({
      thesisWorkId: id, from: work.status, to: ThesisStatus.PROPOSAL_REVIEW, actorId: userId,
      notes: 'Propuesta enviada por el estudiante', data: { firma: firma.trim() },
    });
    return this.withInclude(id);
  }

  private checkAccess(thesisWork: any, userId: string, userRole: UserRole) {
    const staffRoles: string[] = [
      UserRole.ADMIN, UserRole.COORDINATOR, UserRole.DIRECTOR,
      UserRole.REGISTRO, UserRole.COBROS, UserRole.CAJA, UserRole.JURADO,
    ];
    if (staffRoles.includes(userRole)) return;
    if (userRole === UserRole.STUDENT && thesisWork.student?.userId !== userId) {
      throw new ForbiddenException('No tienes acceso a este trabajo');
    }
    if (userRole === UserRole.ADVISOR && thesisWork.advisor?.userId !== userId) {
      throw new ForbiddenException('No tienes acceso a este trabajo');
    }
  }

  private async createStatusHistory(
    thesisWorkId: string,
    fromStatus: ThesisStatus | null,
    toStatus: ThesisStatus,
    changedById: string,
    notes?: string,
  ) {
    await this.prisma.statusHistory.create({
      data: { thesisWorkId, fromStatus, toStatus, changedById, notes },
    });
  }
}
