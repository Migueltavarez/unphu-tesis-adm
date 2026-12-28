import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { AuditQueryDto, AuditService } from './audit.service';
import { Roles } from '../common/decorators/roles.decorator';

@ApiTags('audit')
@ApiBearerAuth('JWT')
@Controller('audit')
@Roles(UserRole.ADMIN)
export class AuditController {
  constructor(private readonly service: AuditService) {}

  @Get()
  @ApiOperation({ summary: 'Ver bitácora de auditoría (solo admin)' })
  findAll(@Query() query: AuditQueryDto) {
    return this.service.findAll(query);
  }
}
