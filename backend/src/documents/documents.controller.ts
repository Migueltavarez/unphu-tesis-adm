import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DocumentReviewStatus, DocumentType } from '@prisma/client';
import { IsBoolean, IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AccessUser } from '../common/access/thesis-access.service';
import { DocumentsService, MAX_DOCUMENT_BYTES } from './documents.service';

class UploadDocumentDto {
  @IsEnum(DocumentType, { message: 'Tipo de documento no válido' }) type: DocumentType;
  @IsOptional() @IsUUID() replacesId?: string;
  @IsOptional() @IsString() @MaxLength(500) changeNote?: string;
  @IsOptional() @IsIn(['true', 'false']) isPublic?: string;
}

class ReviewDocumentDto {
  @IsEnum(DocumentReviewStatus) status: DocumentReviewStatus;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

class DocumentCommentDto {
  @IsString() @IsNotEmpty({ message: 'Escribe un comentario' }) @MaxLength(2000) content: string;
}

class DocumentVisibilityDto {
  @IsBoolean() isPublic: boolean;
}

@ApiTags('documents')
@ApiBearerAuth('JWT')
@Controller('thesis-works/:thesisWorkId/documents')
export class DocumentsController {
  constructor(private readonly service: DocumentsService) {}

  @Post()
  // El límite de multer corta archivos enormes antes de cargarlos en memoria.
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Subir un documento o una versión nueva' })
  upload(
    @Param('thesisWorkId', ParseUUIDPipe) thesisWorkId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: UploadDocumentDto,
    @CurrentUser() user: AccessUser,
  ) {
    return this.service.upload(thesisWorkId, file, { ...dto, isPublic: dto.isPublic === 'true' }, user);
  }

  @Get()
  @ApiOperation({ summary: 'Documentos vigentes, versiones anteriores y entregas pendientes' })
  findByThesis(@Param('thesisWorkId', ParseUUIDPipe) thesisWorkId: string, @CurrentUser() user: AccessUser) {
    return this.service.findByThesis(thesisWorkId, user);
  }

  @Get(':id/download')
  @ApiOperation({ summary: 'Obtener enlace temporal de descarga' })
  getDownloadUrl(
    @Param('thesisWorkId', ParseUUIDPipe) thesisWorkId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AccessUser,
  ) {
    return this.service.getSignedDownloadUrl(id, thesisWorkId, user);
  }

  @Patch(':id/review')
  @ApiOperation({ summary: 'Aprobar un documento o pedir cambios' })
  review(
    @Param('thesisWorkId', ParseUUIDPipe) thesisWorkId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDocumentDto,
    @CurrentUser() user: AccessUser,
  ) {
    return this.service.review(id, thesisWorkId, dto.status, dto.note, user);
  }

  @Get(':id/comments')
  @ApiOperation({ summary: 'Comentarios de todas las versiones del documento' })
  comments(
    @Param('thesisWorkId', ParseUUIDPipe) thesisWorkId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AccessUser,
  ) {
    return this.service.comments(id, thesisWorkId, user);
  }

  @Post(':id/comments')
  @ApiOperation({ summary: 'Comentar un documento' })
  comment(
    @Param('thesisWorkId', ParseUUIDPipe) thesisWorkId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DocumentCommentDto,
    @CurrentUser() user: AccessUser,
  ) {
    return this.service.comment(id, thesisWorkId, dto.content, user);
  }

  @Patch(':id/visibility')
  @ApiOperation({ summary: 'Hacer público o privado el trabajo final (Coordinación)' })
  visibility(
    @Param('thesisWorkId', ParseUUIDPipe) thesisWorkId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DocumentVisibilityDto,
    @CurrentUser() user: AccessUser,
  ) {
    return this.service.setVisibility(id, thesisWorkId, dto.isPublic, user);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Retirar un documento (se archiva, no se borra)' })
  archive(
    @Param('thesisWorkId', ParseUUIDPipe) thesisWorkId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AccessUser,
  ) {
    return this.service.archive(id, thesisWorkId, user);
  }
}
