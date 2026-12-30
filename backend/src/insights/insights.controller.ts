import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { IsDateString, IsOptional } from 'class-validator';
import { AccessUser, ThesisAccessService } from '../common/access/thesis-access.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { InsightsService } from './insights.service';

class AgendaQueryDto {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

@ApiTags('insights')
@ApiBearerAuth('JWT')
@Controller()
export class InsightsController {
  constructor(private readonly service: InsightsService, private readonly access: ThesisAccessService) {}

  @Get('thesis-works/:id/timeline')
  @ApiOperation({ summary: 'Todo lo ocurrido en el trabajo, en orden' })
  async timeline(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AccessUser) {
    await this.access.assertThesis(id, user, 'record');
    return this.service.timeline(id, user);
  }

  @Get('agenda')
  @ApiOperation({ summary: 'Reuniones, defensas y fechas límite de los trabajos del usuario' })
  agenda(@Query() { from, to }: AgendaQueryDto, @CurrentUser() user: AccessUser) {
    const start = from ? new Date(from) : new Date();
    const end = to ? new Date(to) : new Date(start.getTime() + 60 * 86_400_000);
    return this.service.agenda(user, start, end);
  }

  @Get('documents/pending-review')
  @ApiOperation({ summary: 'Documentos que esperan la revisión del usuario, los más antiguos primero' })
  pendingDocuments(@CurrentUser() user: AccessUser) {
    return this.service.pendingDocuments(user);
  }

  @Get('insights/process')
  @Roles(UserRole.ADMIN, UserRole.COORDINATOR, UserRole.DIRECTOR)
  @ApiOperation({ summary: 'Tiempo por etapa, cuellos de botella, carga de asesores y actividad reciente' })
  process() {
    return this.service.process();
  }
}
