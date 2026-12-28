import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  Res,
  NotFoundException,
} from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { ThesisWorksService } from './thesis-works.service';
import {
  CreateThesisWorkDto,
  UpdateThesisWorkDto,
  UpdateStatusDto,
  AssignAdvisorDto,
  ChangeAdvisorDto,
  ThesisWorkQueryDto,
  SubmitProposalDto,
  SubmitDraftDto,
  PublicationAuthorizationDto,
} from './dto/thesis-work.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { AccessUser, ThesisAccessService } from '../common/access/thesis-access.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('thesis-works')
@ApiBearerAuth('JWT')
@Controller('thesis-works')
export class ThesisWorksController {
  constructor(
    private readonly thesisWorksService: ThesisWorksService,
    private readonly prisma: PrismaService,
    private readonly access: ThesisAccessService,
  ) {}

  @Post()
  @Roles(UserRole.STUDENT)
  @ApiOperation({ summary: 'Crear postulación de trabajo de grado' })
  async create(@CurrentUser('id') userId: string, @Body() dto: CreateThesisWorkDto) {
    const student = await this.prisma.student.findUnique({ where: { userId } });
    if (!student) throw new NotFoundException('Perfil de estudiante no encontrado. Completa tu perfil primero.');
    return this.thesisWorksService.create(student.id, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Listar trabajos (filtrado por rol)' })
  findAll(
    @Query() query: ThesisWorkQueryDto,
    @CurrentUser('role') role: UserRole,
    @CurrentUser('id') userId: string,
  ) {
    return this.thesisWorksService.findAll(query, role, userId);
  }

  @Get('metrics')
  @Roles(UserRole.ADMIN, UserRole.COORDINATOR, UserRole.DIRECTOR)
  @ApiOperation({ summary: 'Métricas del sistema' })
  getMetrics() {
    return this.thesisWorksService.getMetrics();
  }

  @Get('stats/monthly')
  @Roles(UserRole.ADMIN, UserRole.COORDINATOR, UserRole.DIRECTOR)
  @ApiOperation({ summary: 'Trabajos nuevos por mes (últimos 12 meses)' })
  getMonthlyStats() {
    return this.thesisWorksService.getMonthlyStats();
  }

  @Get('export')
  @Roles(UserRole.ADMIN, UserRole.COORDINATOR, UserRole.DIRECTOR)
  @ApiOperation({ summary: 'Exportar trabajos de grado como CSV' })
  async exportCsv(@Res() res: Response) {
    const works = await this.prisma.thesisWork.findMany({
      include: {
        student: { include: { user: { select: { firstName: true, lastName: true, email: true } } } },
        advisor: { include: { user: { select: { firstName: true, lastName: true } } } },
        career: { select: { name: true, code: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const escape = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Título', 'Tipo', 'Estado', 'Carrera', 'Estudiante', 'Matrícula', 'Email', 'Asesor', 'Año', 'Fecha creación'].join(',');
    const rows = works.map((w) =>
      [
        escape(w.title),
        escape(w.type),
        escape(w.status),
        escape(w.career?.name),
        escape(`${w.student?.user?.firstName ?? ''} ${w.student?.user?.lastName ?? ''}`.trim()),
        escape((w.student as any)?.matricula ?? ''),
        escape(w.student?.user?.email ?? ''),
        escape(`${w.advisor?.user?.firstName ?? ''} ${w.advisor?.user?.lastName ?? ''}`.trim()),
        escape(w.year),
        escape(w.createdAt.toISOString().slice(0, 10)),
      ].join(','),
    );

    const csv = [header, ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="trabajos-grado.csv"');
    res.send('﻿' + csv);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener trabajo de grado por ID' })
  findOne(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: UserRole,
  ) {
    return this.thesisWorksService.findOne(id, userId, role);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Actualizar datos del trabajo de grado' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateThesisWorkDto,
    @CurrentUser() user: AccessUser,
  ) {
    await this.access.assertThesis(id, user, 'review');
    return this.thesisWorksService.update(id, dto, user.id, user.role);
  }

  @Patch(':id/status')
  @Roles(
    UserRole.ADMIN,
    UserRole.COORDINATOR,
    UserRole.ADVISOR,
    UserRole.REGISTRO,
    UserRole.DIRECTOR,
  )
  @ApiOperation({ summary: 'Cambiar estado del trabajo de grado' })
  updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateStatusDto,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: UserRole,
  ) {
    return this.thesisWorksService.updateStatus(id, dto, userId, role);
  }

  @Get(':id/transitions')
  @ApiOperation({ summary: 'Cambios de estado que puede hacer el usuario y requisitos que faltan' })
  transitions(@Param('id') id: string, @CurrentUser() user: AccessUser) {
    return this.thesisWorksService.transitions(id, user);
  }

  @Post(':id/submit-draft')
  @Roles(UserRole.STUDENT)
  @ApiOperation({ summary: 'Estudiante envía el anteproyecto a Dirección' })
  submitDraft(@Param('id') id: string, @Body() dto: SubmitDraftDto, @CurrentUser('id') userId: string) {
    return this.thesisWorksService.submitDraft(id, userId, dto.notes);
  }

  @Patch(':id/publication-authorization')
  @Roles(UserRole.STUDENT)
  @ApiOperation({ summary: 'El autor autoriza (o retira) la publicación de su trabajo' })
  authorizePublication(
    @Param('id') id: string,
    @Body() dto: PublicationAuthorizationDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.thesisWorksService.authorizePublication(id, userId, dto.authorized);
  }

  @Patch(':id/submit-proposal')
  @Roles(UserRole.STUDENT)
  @ApiOperation({ summary: 'Estudiante envía formulario de propuesta con firma' })
  submitProposal(
    @Param('id') id: string,
    @Body() dto: SubmitProposalDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.thesisWorksService.submitProposal(id, dto.firma, userId);
  }

  @Patch(':id/assign-advisor')
  @Roles(UserRole.ADMIN, UserRole.COORDINATOR)
  @ApiOperation({ summary: 'Asignar asesor al trabajo' })
  assignAdvisor(
    @Param('id') id: string,
    @Body() dto: AssignAdvisorDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.thesisWorksService.assignAdvisor(id, dto, userId);
  }

  @Patch(':id/change-advisor')
  @Roles(UserRole.ADMIN, UserRole.COORDINATOR)
  @ApiOperation({ summary: 'Cambiar el asesor (hereda el historial; queda en bitácora)' })
  changeAdvisor(
    @Param('id') id: string,
    @Body() dto: ChangeAdvisorDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.thesisWorksService.changeAdvisor(id, dto, userId);
  }

  @Get(':id/advisor-history')
  @ApiOperation({ summary: 'Historial de asesores del trabajo' })
  advisorHistory(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: UserRole,
  ) {
    return this.thesisWorksService.advisorHistory(id, userId, role);
  }

}
