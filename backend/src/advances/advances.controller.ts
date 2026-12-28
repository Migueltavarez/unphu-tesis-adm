import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiConsumes } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { AdvancesService } from './advances.service';
import { CreateAdvanceDto, CreateAdvanceCommentDto, ReviewAdvanceDto } from './dto/advance.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';

@ApiTags('advances')
@ApiBearerAuth('JWT')
@Controller('thesis-works/:thesisWorkId/advances')
export class AdvancesController {
  constructor(private readonly advancesService: AdvancesService) {}

  @Post()
  @Roles(UserRole.STUDENT)
  // El servicio comprueba que el contenido sea un PDF.
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Enviar un nuevo avance' })
  create(
    @Param('thesisWorkId') thesisWorkId: string,
    @Body() dto: CreateAdvanceDto,
    @CurrentUser('id') userId: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.advancesService.create(thesisWorkId, dto, userId, file);
  }

  @Get()
  @ApiOperation({ summary: 'Listar avances del trabajo de grado' })
  findAll(
    @Param('thesisWorkId') thesisWorkId: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: UserRole,
  ) {
    return this.advancesService.findByThesisWork(thesisWorkId, userId, role);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener detalle de un avance' })
  findOne(
    @Param('thesisWorkId') thesisWorkId: string,
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: UserRole,
  ) {
    return this.advancesService.findOne(id, thesisWorkId, userId, role);
  }

  @Get(':id/download')
  @ApiOperation({ summary: 'Obtener URL temporal del PDF del avance' })
  getFileUrl(
    @Param('thesisWorkId') thesisWorkId: string,
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: UserRole,
  ) {
    return this.advancesService.getFileUrl(id, thesisWorkId, userId, role);
  }

  @Patch(':id/review')
  @Roles(UserRole.ADVISOR, UserRole.COORDINATOR)
  @ApiOperation({ summary: 'Revisar y aprobar/rechazar avance' })
  review(
    @Param('thesisWorkId') thesisWorkId: string,
    @Param('id') id: string,
    @Body() dto: ReviewAdvanceDto,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: UserRole,
  ) {
    return this.advancesService.review(id, thesisWorkId, dto, userId, role);
  }

  @Post(':id/comments')
  @ApiOperation({ summary: 'Agregar comentario a un avance' })
  addComment(
    @Param('id') id: string,
    @Body() dto: CreateAdvanceCommentDto,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: UserRole,
  ) {
    return this.advancesService.addComment(id, dto, userId, role);
  }
}
