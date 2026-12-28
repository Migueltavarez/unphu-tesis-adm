import { Controller, Get, Query, Param, UseGuards } from '@nestjs/common';
import { ThesisDocumentsService } from './thesis-documents.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AccessUser, ThesisAccessService } from '../common/access/thesis-access.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

@Controller({ path: 'thesis-works/:thesisWorkId/document', version: '1' })
@UseGuards(JwtAuthGuard)
export class ThesisDocumentsController {
  constructor(
    private readonly service: ThesisDocumentsService,
    private readonly access: ThesisAccessService,
  ) {}

  @Get()
  async findOrCreate(
    @Param('thesisWorkId') thesisWorkId: string,
    @CurrentUser() user: AccessUser,
    @Query('docType') docType?: string,
  ) {
    await this.access.assertThesis(thesisWorkId, user, 'read');
    return this.service.findOrCreate(thesisWorkId, user.id, docType ?? 'THESIS');
  }

  @Get('stats')
  async getStats(
    @Param('thesisWorkId') thesisWorkId: string,
    @CurrentUser() user: AccessUser,
    @Query('docType') docType?: string,
  ) {
    await this.access.assertThesis(thesisWorkId, user, 'read');
    return this.service.getStats(thesisWorkId, docType ?? 'THESIS');
  }

  @Get('list')
  async findAll(
    @Param('thesisWorkId') thesisWorkId: string,
    @CurrentUser() user: AccessUser,
    @Query('docType') docType?: string,
  ) {
    await this.access.assertThesis(thesisWorkId, user, 'read');
    return this.service.findByThesisWork(thesisWorkId, docType);
  }
}
