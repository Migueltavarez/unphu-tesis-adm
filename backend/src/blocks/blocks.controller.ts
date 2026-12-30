import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards } from '@nestjs/common';
import { BlocksService } from './blocks.service';
import { CreateBlockDto, UpdateBlockDto, SaveVersionDto, ReorderBlocksDto } from './dto/block.dto';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AccessUser, ThesisAccessService } from '../common/access/thesis-access.service';

// ─── Blocks nested under /document-nodes/:nodeId/blocks ──────

@Controller({ path: 'document-nodes/:nodeId/blocks', version: '1' })
@UseGuards(JwtAuthGuard)
export class BlocksNodeController {
  constructor(
    private readonly service: BlocksService,
    private readonly access: ThesisAccessService,
  ) {}

  @Get()
  async findAll(@Param('nodeId') nodeId: string, @CurrentUser() user: AccessUser) {
    await this.access.assertNode(nodeId, user, 'read');
    return this.service.findByNode(nodeId);
  }

  @Post()
  async create(@Param('nodeId') nodeId: string, @Body() dto: CreateBlockDto, @CurrentUser() user: AccessUser) {
    await this.access.assertNode(nodeId, user, 'write');
    return this.service.create(nodeId, dto, user.id);
  }

  @Patch('reorder')
  async reorder(@Param('nodeId') nodeId: string, @Body() dto: ReorderBlocksDto, @CurrentUser() user: AccessUser) {
    await this.access.assertNode(nodeId, user, 'write');
    return this.service.reorder(nodeId, dto.items);
  }
}

// ─── Flat /blocks/:id ────────────────────────────────────────

@Controller({ path: 'blocks', version: '1' })
@UseGuards(JwtAuthGuard)
export class BlocksController {
  constructor(
    private readonly service: BlocksService,
    private readonly access: ThesisAccessService,
  ) {}

  @Get(':id')
  async findOne(@Param('id') id: string, @CurrentUser() user: AccessUser) {
    await this.access.assertBlock(id, user, 'read');
    return this.service.findOne(id);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateBlockDto, @CurrentUser() user: AccessUser) {
    await this.access.assertBlock(id, user, 'write');
    return this.service.update(id, dto, user.id);
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @CurrentUser() user: AccessUser) {
    await this.access.assertBlock(id, user, 'write');
    return this.service.softDelete(id, user.id);
  }

  @Get(':id/versions')
  async listVersions(@Param('id') id: string, @CurrentUser() user: AccessUser) {
    await this.access.assertBlock(id, user, 'read');
    return this.service.listVersions(id);
  }

  @Post(':id/versions')
  async saveVersion(@Param('id') id: string, @Body() dto: SaveVersionDto, @CurrentUser() user: AccessUser) {
    await this.access.assertBlock(id, user, 'write');
    return this.service.saveVersion(id, dto, user.id);
  }

  @Patch(':id/restore/:versionNum')
  async restore(@Param('id') id: string, @Param('versionNum') versionNum: string, @CurrentUser() user: AccessUser) {
    await this.access.assertBlock(id, user, 'write');
    return this.service.restoreVersion(id, parseInt(versionNum, 10), user.id);
  }
}
