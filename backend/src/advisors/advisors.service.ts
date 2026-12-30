import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Matches, Max, Min, ValidateNested } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import { RiskService } from '../risk/risk.service';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class AvailabilitySlotDto {
  /** Lunes = 1, domingo = 7 */
  @IsInt() @Min(1) @Max(7) day: number;
  @Matches(TIME, { message: 'La hora debe tener el formato HH:MM' }) from: string;
  @Matches(TIME, { message: 'La hora debe tener el formato HH:MM' }) to: string;
}

export class UpdateAdvisorDto {
  @ApiPropertyOptional() @IsOptional() @IsString() department?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) specialties?: string[];
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) maxWorkload?: number;
  @ApiPropertyOptional({ type: [AvailabilitySlotDto], description: 'Horario semanal para reuniones' })
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => AvailabilitySlotDto)
  availability?: AvailabilitySlotDto[];
}

@Injectable()
export class AdvisorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly risk: RiskService,
  ) {}

  async findAll() {
    const [advisors, active] = await Promise.all([
      this.prisma.advisor.findMany({
        include: {
          user: { select: { firstName: true, lastName: true, email: true, phone: true, isActive: true } },
          _count: { select: { thesisWorks: true } },
        },
        orderBy: { user: { lastName: 'asc' } },
      }),
      this.prisma.thesisWork.groupBy({
        by: ['advisorId'],
        where: { advisorId: { not: null }, status: { notIn: ['APPROVED', 'PUBLISHED', 'REJECTED'] } },
        _count: { _all: true },
      }),
    ]);
    const load = new Map(active.map((a) => [a.advisorId, a._count._all]));
    // activeWorks: trabajos en curso (lo que cuenta para la carga máxima).
    return advisors.map((a) => ({ ...a, activeWorks: load.get(a.id) ?? 0 }));
  }

  async findOne(id: string) {
    const advisor = await this.prisma.advisor.findUnique({
      where: { id },
      include: {
        user: { select: { firstName: true, lastName: true, email: true } },
        thesisWorks: {
          include: {
            student: { include: { user: { select: { firstName: true, lastName: true } } } },
            career: { select: { name: true } },
          },
          orderBy: { updatedAt: 'desc' },
        },
      },
    });
    if (!advisor) throw new NotFoundException('Asesor no encontrado');
    return advisor;
  }

  async findByUserId(userId: string) {
    const advisor = await this.prisma.advisor.findUnique({
      where: { userId },
      include: {
        user: { select: { firstName: true, lastName: true, email: true } },
        thesisWorks: {
          include: {
            student: { include: { user: { select: { firstName: true, lastName: true } }, career: true } },
            advances: { orderBy: { version: 'desc' }, take: 1 },
            _count: { select: { advances: true } },
          },
          orderBy: { updatedAt: 'desc' },
        },
      },
    });
    if (!advisor) throw new NotFoundException('Perfil de asesor no encontrado');
    return { ...advisor, thesisWorks: await this.risk.attach(advisor.thesisWorks) };
  }

  async update(id: string, dto: UpdateAdvisorDto, user: { id: string; role: UserRole }) {
    const advisor = await this.prisma.advisor.findUnique({ where: { id }, select: { userId: true } });
    if (!advisor) throw new NotFoundException('Asesor no encontrado');
    if (user.role === UserRole.ADVISOR && advisor.userId !== user.id) {
      throw new ForbiddenException('Solo puedes cambiar tu propio perfil');
    }
    return this.prisma.advisor.update({ where: { id }, data: { ...dto, availability: this.slots(dto) } });
  }

  private slots({ availability }: UpdateAdvisorDto) {
    if (availability?.some((s) => s.from >= s.to)) {
      throw new BadRequestException('La hora de inicio debe ser anterior a la de fin');
    }
    return availability
      ?.map(({ day, from, to }) => ({ day, from, to }))
      .sort((a, b) => a.day - b.day || a.from.localeCompare(b.from));
  }

  async createProfile(userId: string, dto: UpdateAdvisorDto) {
    return this.prisma.advisor.create({
      data: {
        userId,
        department: dto.department,
        specialties: dto.specialties || [],
        maxWorkload: dto.maxWorkload || 5,
        availability: this.slots(dto),
      },
    });
  }
}
