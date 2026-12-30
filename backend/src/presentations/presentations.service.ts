import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { ArrayMinSize, ArrayUnique, IsArray, IsDateString, IsNumber, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction, ThesisStatus } from '@prisma/client';
import { Actor, WorkflowService } from '../workflow/workflow.service';
import { PASSING_GRADE, average } from '../workflow/workflow.rules';
import { JUROR_ROLES } from '../common/access/thesis-access.service';

const GRADABLE: ThesisStatus[] = [
  ThesisStatus.PRESENTATION_SCHEDULED, ThesisStatus.PRESENTATION_DONE, ThesisStatus.GRADED,
];

export class SchedulePresentationDto {
  @ApiProperty() @IsDateString() scheduledAt: string;
  @ApiPropertyOptional() @IsOptional() @IsString() location?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() virtualLink?: string;
  @ApiProperty({ type: [String], description: 'Cuentas con rol de jurado. Solo ellas podrán calificar.' })
  @IsArray() @ArrayMinSize(1, { message: 'Selecciona al menos un jurado' }) @ArrayUnique() @IsUUID('all', { each: true })
  juryUserIds: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
}

export class RecordGradeDto {
  // Identidad ignorada por el servidor: se deriva del usuario autenticado.
  @ApiPropertyOptional() @IsOptional() @IsString() evaluatorId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() evaluatorName?: string;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(100) writtenGrade?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(100) oralGrade?: number;
  @ApiProperty() @IsNumber() @Min(0) @Max(100) finalGrade: number;
  @ApiPropertyOptional() @IsOptional() @IsString() observations?: string;
}

@Injectable()
export class PresentationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workflow: WorkflowService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
  ) {}

  /** Valida que cada jurado sea una cuenta activa con ese rol y devuelve sus nombres para mostrar. */
  private async resolveJury(userIds: string[]) {
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds }, role: { in: JUROR_ROLES }, isActive: true },
      select: { id: true, firstName: true, lastName: true },
    });
    if (users.length !== userIds.length) {
      throw new BadRequestException('Cada miembro del jurado debe tener una cuenta activa con rol de jurado');
    }
    return userIds.map((id) => {
      const u = users.find((x) => x.id === id);
      return `${u.firstName} ${u.lastName}`.trim();
    });
  }

  async schedule(thesisWorkId: string, dto: SchedulePresentationDto, actorId: string) {
    const thesisWork = await this.prisma.thesisWork.findUnique({ where: { id: thesisWorkId } });
    if (!thesisWork) throw new NotFoundException('Trabajo de grado no encontrado');

    if (new Date(dto.scheduledAt) <= new Date()) throw new BadRequestException('La fecha de la defensa debe ser futura');

    const existing = await this.prisma.presentation.findUnique({ where: { thesisWorkId } });
    if (existing) throw new BadRequestException('Ya existe una presentación programada');
    if (thesisWork.status !== ThesisStatus.WORK_COMPLETED) {
      throw new BadRequestException('La defensa se programa cuando el asesor marca el trabajo como completado');
    }

    const juryMembers = await this.resolveJury(dto.juryUserIds);
    return this.workflow.change(
      {
        thesisWorkId, from: thesisWork.status, to: ThesisStatus.PRESENTATION_SCHEDULED, actorId,
        notes: `Defensa programada. Jurado: ${juryMembers.join(', ')}`,
      },
      (tx) => tx.presentation.create({
        data: {
          thesisWorkId,
          scheduledAt: new Date(dto.scheduledAt),
          location: dto.location,
          virtualLink: dto.virtualLink,
          juryMembers,
          jurors: { create: dto.juryUserIds.map((userId) => ({ userId })) },
          notes: dto.notes,
        },
      }),
    );
  }

  async reschedule(thesisWorkId: string, dto: SchedulePresentationDto, actorId: string) {
    const existing = await this.prisma.presentation.findUnique({ where: { thesisWorkId } });
    if (!existing) throw new NotFoundException('No hay presentación programada para este trabajo');

    const juryMembers = await this.resolveJury(dto.juryUserIds);
    const removedWithGrade = await this.prisma.grade.findFirst({
      where: { thesisWorkId, evaluatorId: { notIn: dto.juryUserIds } },
      select: { evaluatorName: true },
    });
    if (removedWithGrade) {
      throw new BadRequestException(`${removedWithGrade.evaluatorName} ya calificó y no se puede quitar del jurado`);
    }

    const updated = await this.prisma.presentation.update({
      where: { thesisWorkId },
      data: {
        scheduledAt: new Date(dto.scheduledAt),
        location: dto.location ?? null,
        virtualLink: dto.virtualLink ?? null,
        juryMembers,
        jurors: { deleteMany: {}, create: dto.juryUserIds.map((userId) => ({ userId })) },
        notes: dto.notes ?? null,
      },
    });
    const moved = existing.scheduledAt.getTime() !== updated.scheduledAt.getTime()
      || existing.location !== updated.location || existing.virtualLink !== updated.virtualLink;
    await this.audit.log(actorId, AuditAction.UPDATE, 'Presentation', existing.id,
      { scheduledAt: existing.scheduledAt, juryMembers: existing.juryMembers, location: existing.location },
      { scheduledAt: updated.scheduledAt, juryMembers, location: updated.location });
    if (moved) this.events.emit('presentation.rescheduled', { thesisWorkId });
    // Si solo faltaba la nota de quien se quitó, el resultado queda completo.
    await this.applyResult(thesisWorkId, actorId);
    return updated;
  }

  async markCompleted(thesisWorkId: string, actor: Actor) {
    const presentation = await this.prisma.presentation.findUnique({ where: { thesisWorkId } });
    if (!presentation) throw new NotFoundException('Presentación no encontrada');
    await this.workflow.request(thesisWorkId, ThesisStatus.PRESENTATION_DONE, actor);
    return this.prisma.presentation.findUnique({ where: { thesisWorkId } });
  }

  async recordGrade(thesisWorkId: string, dto: RecordGradeDto, evaluatorUserId: string) {
    const [thesisWork, evaluator] = await Promise.all([
      this.prisma.thesisWork.findUnique({
        where: { id: thesisWorkId },
        include: { presentation: { include: { jurors: true } } },
      }),
      this.prisma.user.findUnique({
        where: { id: evaluatorUserId },
        select: { firstName: true, lastName: true },
      }),
    ]);
    if (!thesisWork) throw new NotFoundException('Trabajo de grado no encontrado');
    if (!evaluator) throw new NotFoundException('Evaluador no encontrado');
    if (!thesisWork.presentation?.jurors.some((j) => j.userId === evaluatorUserId)) {
      throw new ForbiddenException('Solo el jurado asignado a esta presentación puede calificar');
    }
    if (!GRADABLE.includes(thesisWork.status)) {
      throw new BadRequestException('Este trabajo no está en etapa de calificación');
    }

    // La identidad del evaluador se deriva del usuario autenticado, NUNCA del body,
    // para impedir suplantación (spoofing) y la inflación del promedio con notas
    // falsas bajo identidades inventadas. Cada evaluador puede registrar una sola nota.
    const existing = await this.prisma.grade.findFirst({
      where: { thesisWorkId, evaluatorId: evaluatorUserId },
    });
    if (existing) {
      throw new ConflictException('Ya registraste una calificación para este trabajo');
    }

    const evaluatorName = `${evaluator.firstName} ${evaluator.lastName}`.trim();
    const grade = await this.prisma.grade.create({
      data: {
        thesisWorkId,
        presentationId: thesisWork.presentation.id,
        evaluatorId: evaluatorUserId,
        evaluatorName,
        writtenGrade: dto.writtenGrade,
        oralGrade: dto.oralGrade,
        finalGrade: dto.finalGrade,
        approved: dto.finalGrade >= PASSING_GRADE,
        observations: dto.observations,
      },
    });

    await this.audit.log(evaluatorUserId, AuditAction.CREATE, 'Grade', grade.id, undefined, { thesisWorkId, finalGrade: dto.finalGrade });
    await this.applyResult(thesisWorkId, evaluatorUserId);
    return grade;
  }

  /** Con notas parciales el trabajo queda en GRADED; con todas, se aprueba o rechaza por promedio. */
  private async applyResult(thesisWorkId: string, actorId: string) {
    const [presentation, grades, work] = await Promise.all([
      this.prisma.presentation.findUnique({ where: { thesisWorkId }, include: { jurors: true } }),
      this.prisma.grade.findMany({ where: { thesisWorkId } }),
      this.prisma.thesisWork.findUnique({ where: { id: thesisWorkId }, select: { status: true } }),
    ]);
    if (!presentation || !grades.length || !GRADABLE.includes(work.status)) return;

    const juryGrades = grades.filter((g) => presentation.jurors.some((j) => j.userId === g.evaluatorId));
    // juryMembers puede traer nombres antiguos sin cuenta: mientras falten, no se decide.
    const expected = Math.max(presentation.jurors.length, presentation.juryMembers.length);
    const progress = `${juryGrades.length} de ${expected} calificaciones registradas`;
    if (work.status !== ThesisStatus.GRADED) {
      await this.workflow.change({ thesisWorkId, from: work.status, to: ThesisStatus.GRADED, actorId, notes: progress });
    }
    if (juryGrades.length < expected) return;
    const mean = average(juryGrades.map((g) => g.finalGrade || 0));
    await this.workflow.change({
      thesisWorkId, from: ThesisStatus.GRADED, actorId,
      to: mean >= PASSING_GRADE ? ThesisStatus.APPROVED : ThesisStatus.REJECTED,
      notes: `Promedio del jurado: ${Math.round(mean * 10) / 10}`,
    });
  }

  async getGrades(thesisWorkId: string) {
    return this.prisma.grade.findMany({
      where: { thesisWorkId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async findByThesis(thesisWorkId: string) {
    return this.prisma.presentation.findUnique({
      where: { thesisWorkId },
      include: { grades: true },
    });
  }
}
