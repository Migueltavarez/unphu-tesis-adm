import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { IsArray, IsBoolean, IsDateString, IsOptional, IsString, IsUrl, MaxLength, ValidateIf } from 'class-validator';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Meeting, MeetingStatus, Prisma, User, UserRole } from '@prisma/client';
import { CLOSED_STATUSES } from '../risk/risk.rules';
import { PrismaService } from '../prisma/prisma.service';

/** El formulario envía '' en los campos que se dejan vacíos. */
const HasText = () => ValidateIf((_, value) => !!value);
const HTTP_LINK = { protocols: ['http', 'https'], require_protocol: true };
const LINK_MESSAGE = { message: 'El enlace debe empezar con http:// o https://' };

export class CreateMeetingDto {
  @IsDateString() scheduledAt: string;
  @IsOptional() @IsString() @MaxLength(200) location?: string;
  @HasText() @IsUrl(HTTP_LINK, LINK_MESSAGE) virtualLink?: string;
  @IsOptional() @IsString() @MaxLength(1000) agenda?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) attendees?: string[];
}

export class RespondMeetingDto {
  @IsBoolean() accept: boolean;
  @IsOptional() @IsDateString() scheduledAt?: string;
  @IsOptional() @IsString() @MaxLength(200) location?: string;
  @HasText() @IsUrl(HTTP_LINK, LINK_MESSAGE) virtualLink?: string;
  @IsOptional() @IsString() @MaxLength(500) reply?: string;
}

const PERSON = { select: { id: true, firstName: true, lastName: true, email: true } } as const;
const WORK = {
  select: { id: true, title: true, status: true, student: { select: { user: PERSON } }, advisor: { select: { user: PERSON } } },
} as const;

type Work = Prisma.ThesisWorkGetPayload<typeof WORK>;
type Actor = Pick<User, 'id' | 'role' | 'firstName' | 'lastName'>;

export interface MeetingChange {
  meeting: Meeting;
  thesisWork: Work;
  actor: Actor;
  change: 'requested' | 'confirmed' | 'declined' | 'cancelled';
}

const futureDate = (value: string) => {
  const date = new Date(value);
  if (date <= new Date()) throw new BadRequestException('La reunión debe ser en una fecha futura');
  return date;
};

@Injectable()
export class MeetingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /** El personal programa la reunión; el estudiante solo la solicita. */
  async create(thesisWorkId: string, dto: CreateMeetingDto, actor: Actor) {
    const thesisWork = await this.prisma.thesisWork.findUniqueOrThrow({ where: { id: thesisWorkId }, ...WORK });
    if (CLOSED_STATUSES.includes(thesisWork.status)) throw new BadRequestException('El trabajo está cerrado');

    const byStudent = actor.role === UserRole.STUDENT;
    if (byStudent) {
      if (!thesisWork.advisor) throw new BadRequestException('Podrás pedir reuniones cuando tengas asesor asignado');
      if (!dto.agenda?.trim()) throw new BadRequestException('Indica el tema de la reunión');
      const pending = await this.prisma.meeting.count({ where: { thesisWorkId, status: MeetingStatus.REQUESTED } });
      if (pending) throw new ConflictException('Ya tienes una solicitud de reunión sin responder');
    }
    const meeting = await this.prisma.meeting.create({
      data: {
        thesisWorkId,
        scheduledAt: futureDate(dto.scheduledAt),
        location: dto.location || null,
        virtualLink: dto.virtualLink || null,
        agenda: dto.agenda || null,
        attendees: dto.attendees ?? [],
        status: byStudent ? MeetingStatus.REQUESTED : MeetingStatus.CONFIRMED,
        createdById: actor.id,
      },
    });
    this.announce({ meeting, thesisWork, actor, change: byStudent ? 'requested' : 'confirmed' });
    return meeting;
  }

  list(thesisWorkId: string) {
    return this.prisma.meeting.findMany({ where: { thesisWorkId }, orderBy: { scheduledAt: 'desc' } });
  }

  async respond(id: string, dto: RespondMeetingDto, actor: Actor) {
    if (!dto.accept && !dto.reply?.trim()) throw new BadRequestException('Indica el motivo o propón otra fecha');
    const requested = await this.prisma.meeting.findUniqueOrThrow({ where: { id } });
    const scheduledAt = dto.accept ? futureDate(dto.scheduledAt ?? requested.scheduledAt.toISOString()) : undefined;
    return this.change(id, MeetingStatus.REQUESTED, actor, dto.accept ? 'confirmed' : 'declined', {
      status: dto.accept ? MeetingStatus.CONFIRMED : MeetingStatus.DECLINED,
      scheduledAt,
      location: dto.location || undefined,
      virtualLink: dto.virtualLink || undefined,
      reply: dto.reply || null,
    });
  }

  async complete(id: string, notes?: string) {
    const { count } = await this.prisma.meeting.updateMany({
      where: { id, status: MeetingStatus.CONFIRMED },
      data: { completed: true, notes: notes || undefined },
    });
    if (!count) throw new BadRequestException('Solo se puede cerrar una reunión confirmada');
    return this.prisma.meeting.findUniqueOrThrow({ where: { id } });
  }

  /** Se conserva como cancelada, con su motivo. */
  async cancel(id: string, actor: Actor, reason?: string) {
    const meeting = await this.prisma.meeting.findUnique({ where: { id } });
    if (!meeting) throw new NotFoundException('Reunión no encontrada');
    if (meeting.completed) throw new BadRequestException('La reunión ya se realizó');
    if (meeting.status === MeetingStatus.REQUESTED && meeting.createdById !== actor.id) {
      throw new ForbiddenException('Responde la solicitud en lugar de cancelarla');
    }
    if (meeting.status !== MeetingStatus.REQUESTED && meeting.status !== MeetingStatus.CONFIRMED) {
      throw new BadRequestException('La reunión ya está cerrada');
    }
    return this.change(id, meeting.status, actor, 'cancelled', { status: MeetingStatus.CANCELLED, reply: reason?.trim() || null });
  }

  /** Cambia la reunión solo si sigue en el estado esperado: dos respuestas a la vez no se pisan. */
  private async change(id: string, from: MeetingStatus, actor: Actor, change: MeetingChange['change'], data: Prisma.MeetingUpdateManyMutationInput) {
    const { count } = await this.prisma.meeting.updateMany({ where: { id, status: from, completed: false }, data });
    if (!count) throw new ConflictException('La reunión cambió mientras la revisabas. Actualiza la página');
    const { thesisWork, ...meeting } = await this.prisma.meeting.findUniqueOrThrow({ where: { id }, include: { thesisWork: WORK } });
    this.announce({ meeting, thesisWork, actor, change });
    return meeting;
  }

  private announce(event: MeetingChange) {
    this.eventEmitter.emit('meeting.changed', event);
  }
}
