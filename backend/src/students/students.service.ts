import { Injectable, NotFoundException, ConflictException, ForbiddenException } from '@nestjs/common';
import { IsIn, IsString, IsInt, IsUUID, IsOptional, IsNumber, Min, Max } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { PageDto, pageArgs, paged } from '../common/dto/page.dto';
import { PrismaService } from '../prisma/prisma.service';
import { RiskService } from '../risk/risk.service';

export class ListStudentsDto extends PageDto {
  @IsOptional() @IsString() careerId?: string;
  @IsOptional() @IsIn(['true', 'false']) eligible?: 'true' | 'false';
}

export class CreateStudentProfileDto {
  @ApiProperty() @IsString() matricula: string;
  @ApiProperty() @IsUUID() careerId: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() enrollmentYear?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) creditsApproved?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(4) gpa?: number;
}

export class UpdateStudentProfileDto {
  @ApiPropertyOptional() @IsOptional() @IsString() matricula?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() careerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) creditsApproved?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(4) gpa?: number;
}

@Injectable()
export class StudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly risk: RiskService,
  ) {}

  async createProfile(userId: string, dto: CreateStudentProfileDto) {
    const existing = await this.prisma.student.findUnique({ where: { userId } });
    if (existing) {
      // Si ya existe, hacer upsert con los datos nuevos
      return this.updateMyProfile(userId, dto);
    }

    const existingMatricula = await this.prisma.student.findUnique({ where: { matricula: dto.matricula } });
    if (existingMatricula) throw new ConflictException('La matrícula ya está registrada');

    const enrollmentYear = dto.enrollmentYear ?? new Date().getFullYear();

    return this.prisma.student.create({
      data: {
        userId,
        matricula: dto.matricula,
        careerId: dto.careerId,
        enrollmentYear,
        creditsApproved: dto.creditsApproved || 0,
        gpa: dto.gpa,
      },
      include: {
        user: { select: { firstName: true, lastName: true, email: true, phone: true } },
        career: true,
        thesisWorks: { select: { id: true, title: true, status: true } },
      },
    });
  }

  async updateMyProfile(userId: string, dto: UpdateStudentProfileDto) {
    const student = await this.prisma.student.findUnique({ where: { userId } });
    if (!student) throw new NotFoundException('Perfil de estudiante no encontrado');

    // Registro validó la elegibilidad con estos datos: cambiarlos después la dejaría sin sustento.
    const changed = (['matricula', 'careerId', 'creditsApproved', 'gpa'] as const)
      .some((field) => dto[field] !== undefined && String(dto[field]) !== String(student[field]));
    if (student.isEligible && changed) {
      throw new ForbiddenException('Tus datos académicos ya fueron validados. Pide a Registro que los corrija');
    }

    if (dto.matricula && dto.matricula !== student.matricula) {
      const dup = await this.prisma.student.findUnique({ where: { matricula: dto.matricula } });
      if (dup) throw new ConflictException('La matrícula ya está registrada');
    }

    return this.prisma.student.update({
      where: { userId },
      data: {
        ...(dto.matricula && { matricula: dto.matricula }),
        ...(dto.careerId && { careerId: dto.careerId }),
        ...(dto.creditsApproved !== undefined && { creditsApproved: dto.creditsApproved }),
        ...(dto.gpa !== undefined && { gpa: dto.gpa }),
      },
      include: {
        user: { select: { firstName: true, lastName: true, email: true, phone: true } },
        career: true,
        thesisWorks: { select: { id: true, title: true, status: true } },
      },
    });
  }

  async findAll(query: ListStudentsDto) {
    const { careerId, eligible, search } = query;
    const where: Prisma.StudentWhereInput = { careerId, isEligible: eligible && eligible === 'true' };
    if (search) {
      where.OR = [
        { matricula: { contains: search, mode: 'insensitive' } },
        { user: { firstName: { contains: search, mode: 'insensitive' } } },
        { user: { lastName: { contains: search, mode: 'insensitive' } } },
        { user: { email: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [data, total] = await Promise.all([
      this.prisma.student.findMany({
        where,
        include: {
          user: { select: { firstName: true, lastName: true, email: true, phone: true, lastLogin: true } },
          career: true,
          _count: { select: { thesisWorks: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.student.count({ where }),
    ]);
    return paged(data, total, query);
  }

  async findOne(id: string) {
    const student = await this.prisma.student.findUnique({
      where: { id },
      include: {
        user: { select: { firstName: true, lastName: true, email: true, phone: true } },
        career: true,
        thesisWorks: {
          include: { statusHistory: { orderBy: { createdAt: 'asc' }, take: 1 } },
          orderBy: { updatedAt: 'desc' },
        },
      },
    });
    if (!student) throw new NotFoundException('Estudiante no encontrado');
    return student;
  }

  async findByUserId(userId: string) {
    const student = await this.prisma.student.findUnique({
      where: { userId },
      include: {
        career: true,
        thesisWorks: {
          include: {
            career: true,
            payment: true,
            advances: { orderBy: { version: 'desc' }, take: 3 },
            documents: { where: { archivedAt: null }, orderBy: { createdAt: 'desc' } },
            advisor: { include: { user: { select: { firstName: true, lastName: true, email: true } } } },
            statusHistory: { orderBy: { createdAt: 'asc' } },
            presentation: { include: { grades: { orderBy: { createdAt: 'asc' } } } },
            grades: true,
            _count: { select: { advances: true } },
          },
          orderBy: { updatedAt: 'desc' },
        },
      },
    });
    if (!student) return student;
    // El semáforo de seguimiento es visible para el propio estudiante.
    return { ...student, thesisWorks: await this.risk.attach(student.thesisWorks) };
  }

  async validateEligibility(id: string, isEligible: boolean) {
    return this.prisma.student.update({
      where: { id },
      data: { isEligible },
    });
  }
}
