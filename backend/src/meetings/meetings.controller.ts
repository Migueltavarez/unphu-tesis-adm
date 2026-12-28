import { Controller, Get, Post, Patch, Delete, Param, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { MeetingsService, CreateMeetingDto } from './meetings.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AccessUser, ThesisAccessService } from '../common/access/thesis-access.service';
import { UserRole } from '@prisma/client';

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
  @Roles(UserRole.ADVISOR, UserRole.COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'Programar una reunión' })
  async create(
    @Param('thesisWorkId') thesisWorkId: string,
    @Body() dto: CreateMeetingDto,
    @CurrentUser() user: AccessUser,
  ) {
    await this.access.assertThesis(thesisWorkId, user, 'advise');
    return this.service.create(thesisWorkId, dto);
  }

  @Get('thesis-works/:thesisWorkId/meetings')
  @ApiOperation({ summary: 'Listar reuniones de un trabajo' })
  async list(@Param('thesisWorkId') thesisWorkId: string, @CurrentUser() user: AccessUser) {
    await this.access.assertThesis(thesisWorkId, user, 'record');
    return this.service.list(thesisWorkId);
  }

  @Patch('meetings/:id/complete')
  @Roles(UserRole.ADVISOR, UserRole.COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'Marcar reunión como completada' })
  async complete(@Param('id') id: string, @CurrentUser() user: AccessUser, @Body('notes') notes?: string) {
    await this.access.assertMeeting(id, user, 'advise');
    return this.service.complete(id, notes);
  }

  @Delete('meetings/:id')
  @Roles(UserRole.ADVISOR, UserRole.COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'Cancelar reunión' })
  async cancel(@Param('id') id: string, @CurrentUser() user: AccessUser) {
    await this.access.assertMeeting(id, user, 'advise');
    return this.service.cancel(id);
  }
}
