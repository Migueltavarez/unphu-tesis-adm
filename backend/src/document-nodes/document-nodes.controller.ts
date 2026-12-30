import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { DocumentNodesService } from './document-nodes.service';
import { Throttle } from '@nestjs/throttler';
import { AiService } from '../ai/ai.service';
import {
  CreateDocumentNodeDto,
  UpdateDocumentNodeDto,
  MoveNodeDto,
  ReorderNodesDto,
  AddCommentDto,
  TransitionDto,
  SaveNodeVersionDto,
} from './dto/document-node.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AccessUser, ThesisAccessService } from '../common/access/thesis-access.service';
import { NodeStatus, UserRole } from '@prisma/client';

// ─── Nested under /thesis-documents/:documentId/nodes ────────

@Controller({ path: 'thesis-documents/:documentId/nodes', version: '1' })
@UseGuards(JwtAuthGuard, RolesGuard)
export class DocumentNodesDocumentController {
  constructor(
    private readonly service: DocumentNodesService,
    private readonly access: ThesisAccessService,
  ) {}

  @Get()
  async getTree(@Param('documentId') documentId: string, @CurrentUser() user: AccessUser) {
    await this.access.assertDocument(documentId, user, 'read');
    return this.service.findTree(documentId);
  }

  @Post()
  async create(
    @Param('documentId') documentId: string,
    @Body() dto: CreateDocumentNodeDto,
    @CurrentUser() user: AccessUser,
  ) {
    await this.access.assertDocument(documentId, user, 'write');
    return this.service.create(documentId, dto, user.id);
  }

  @Patch('reorder')
  async reorder(
    @Param('documentId') documentId: string,
    @Body() dto: ReorderNodesDto,
    @CurrentUser() user: AccessUser,
  ) {
    await this.access.assertDocument(documentId, user, 'write');
    return this.service.reorder(documentId, dto.items);
  }
}

// ─── Flat /document-nodes/:id ────────────────────────────────

@Controller({ path: 'document-nodes', version: '1' })
@UseGuards(JwtAuthGuard, RolesGuard)
export class DocumentNodesController {
  constructor(
    private readonly service: DocumentNodesService,
    private readonly aiService: AiService,
    private readonly access: ThesisAccessService,
  ) {}

  @Get(':id')
  async findOne(@Param('id') id: string, @CurrentUser() user: AccessUser) {
    await this.access.assertNode(id, user, 'read');
    return this.service.findOne(id);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateDocumentNodeDto, @CurrentUser() user: AccessUser) {
    await this.access.assertNode(id, user, 'write');
    return this.service.update(id, dto);
  }

  @Patch(':id/move')
  async move(@Param('id') id: string, @Body() dto: MoveNodeDto, @CurrentUser() user: AccessUser) {
    await this.access.assertNode(id, user, 'write');
    return this.service.move(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @CurrentUser() user: AccessUser) {
    await this.access.assertNode(id, user, 'write');
    return this.service.remove(id);
  }

  // ─── State transitions ──────────────────────────────────────

  @Patch(':id/start')
  async start(@Param('id') id: string, @CurrentUser() user: AccessUser) {
    await this.access.assertNode(id, user, 'review');
    return this.service.transition(id, NodeStatus.IN_PROGRESS, user.id, user.role);
  }

  @Patch(':id/submit')
  async submit(@Param('id') id: string, @CurrentUser() user: AccessUser, @Body() dto: TransitionDto) {
    await this.access.assertNode(id, user, 'review');
    return this.service.transition(id, NodeStatus.PENDING_REVIEW, user.id, user.role, dto.notes);
  }

  @Patch(':id/approve')
  @Roles(UserRole.ADVISOR, UserRole.COORDINATOR, UserRole.ADMIN)
  async approve(@Param('id') id: string, @CurrentUser() user: AccessUser, @Body() dto: TransitionDto) {
    await this.access.assertNode(id, user, 'review');
    return this.service.transition(id, NodeStatus.APPROVED, user.id, user.role, dto.notes);
  }

  @Patch(':id/return')
  @Roles(UserRole.ADVISOR, UserRole.COORDINATOR, UserRole.ADMIN)
  async returnNode(@Param('id') id: string, @CurrentUser() user: AccessUser, @Body() dto: TransitionDto) {
    await this.access.assertNode(id, user, 'review');
    return this.service.transition(id, NodeStatus.RETURNED, user.id, user.role, dto.notes);
  }

  // ─── Comments ───────────────────────────────────────────────

  @Post(':id/comments')
  async addComment(@Param('id') id: string, @Body() dto: AddCommentDto, @CurrentUser() user: any) {
    await this.access.assertNode(id, user, 'review');
    const authorName = `${user.firstName} ${user.lastName}`.trim();
    return this.service.addComment(id, dto, user.id, authorName);
  }

  @Patch('comments/:commentId/resolve')
  async resolveComment(@Param('commentId') commentId: string, @CurrentUser() user: AccessUser) {
    await this.access.assertComment(commentId, user, 'review');
    return this.service.resolveComment(commentId, user.id);
  }

  // ─── Versions ───────────────────────────────────────────────

  @Get(':id/versions')
  async listVersions(@Param('id') id: string, @CurrentUser() user: AccessUser) {
    await this.access.assertNode(id, user, 'read');
    return this.service.listVersions(id);
  }

  @Post(':id/versions')
  async saveVersion(@Param('id') id: string, @Body() dto: SaveNodeVersionDto, @CurrentUser() user: AccessUser) {
    await this.access.assertNode(id, user, 'write');
    return this.service.saveVersion(id, dto, user.id);
  }

  // ─── AI assistance ──────────────────────────────────────────

  // Cada respuesta tiene costo.
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post(':id/ai/:action')
  async streamAi(
    @Param('id') nodeId: string,
    @Param('action') action: string,
    @CurrentUser() user: AccessUser,
    @Res() res: Response,
  ) {
    await this.access.assertNode(nodeId, user, 'write');
    return this.aiService.streamNodeAi(nodeId, action as any, user.id, res);
  }
}
