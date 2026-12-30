import { Controller, Get, Post, Patch, Delete, Param, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { MeetingsService, CreateMeetingDto, RespondMeetingDto } from './meetings.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ThesisAccessService } from '../common/access/thesis-access.service';
import { User, UserRole } from '@prisma/client';

const STAFF = [UserRole.ADVISOR, UserRole.COORDINATOR, UserRole.DIRECTOR, UserRole.ADMIN];

@ApiTags('meetings')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller({ path: '', version: '1' })
export class MeetingsController {
  constructor(
    private readonly service: MeetingsService,
    private readonly access: ThesisAccessService,
  ) {}

  @Post('thesis-works/:thesisWorkId/meetings')
  @ApiOperation({ summary: 'Programar una reunión, o solicitarla si la pide el estudiante' })
  async create(
    @Param('thesisWorkId') thesisWorkId: string,
    @Body() dto: CreateMeetingDto,
    @CurrentUser() user: User,
  ) {
    await this.access.assertThesis(thesisWorkId, user, 'meet');
    return this.service.create(thesisWorkId, dto, user);
  }

  @Get('thesis-works/:thesisWorkId/meetings')
  @ApiOperation({ summary: 'Listar reuniones de un trabajo' })
  async list(@Param('thesisWorkId') thesisWorkId: string, @CurrentUser() user: User) {
    await this.access.assertThesis(thesisWorkId, user, 'record');
    return this.service.list(thesisWorkId);
  }

  @Patch('meetings/:id/respond')
  @Roles(...STAFF)
  @ApiOperation({ summary: 'Aceptar o rechazar una solicitud de reunión' })
  async respond(@Param('id') id: string, @Body() dto: RespondMeetingDto, @CurrentUser() user: User) {
    await this.access.assertMeeting(id, user, 'advise');
    return this.service.respond(id, dto, user);
  }

  @Patch('meetings/:id/complete')
  @Roles(...STAFF)
  @ApiOperation({ summary: 'Marcar reunión como completada' })
  async complete(@Param('id') id: string, @CurrentUser() user: User, @Body('notes') notes?: string) {
    await this.access.assertMeeting(id, user, 'advise');
    return this.service.complete(id, notes);
  }

  @Delete('meetings/:id')
  @ApiOperation({ summary: 'Cancelar una reunión o retirar la solicitud (queda en el historial)' })
  async cancel(@Param('id') id: string, @CurrentUser() user: User, @Body('reason') reason?: string) {
    await this.access.assertMeeting(id, user, 'meet');
    return this.service.cancel(id, user, reason);
  }
}
