import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsString,
  IsEnum,
  IsOptional,
  IsUUID,
  IsArray,
  IsInt,
  MinLength,
  MaxLength,
} from 'class-validator';
import { WorkType, ThesisStatus } from '@prisma/client';

export class CreateThesisWorkDto {
  @ApiProperty({ example: 'Sistema de Gestión Académica con IA' })
  @IsString()
  @MinLength(10)
  @MaxLength(300)
  title: string;

  @ApiProperty({ enum: WorkType })
  @IsEnum(WorkType)
  type: WorkType;

  @ApiProperty({ example: 'uuid-de-la-carrera' })
  @IsUUID()
  careerId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  abstract?: string;

  @ApiPropertyOptional({ type: [String], example: ['IA', 'Machine Learning', 'Educación'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  keywords?: string[];
}

export class UpdateThesisWorkDto extends PartialType(CreateThesisWorkDto) {
  @ApiPropertyOptional({ description: 'Tema definitivo acordado en reunión con Director' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  definitiveTopic?: string;
}

export class SubmitProposalDto {
  @ApiProperty({ description: 'Firma del estudiante (nombre escrito)' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3, { message: 'Escribe tu nombre completo como firma' })
  @MaxLength(150)
  firma: string;
}

export class SubmitDraftDto {
  @ApiPropertyOptional({ description: 'Nota para Dirección' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class PublicationAuthorizationDto {
  @ApiProperty()
  @IsBoolean()
  authorized: boolean;
}

export class UpdateStatusDto {
  @ApiProperty({ enum: ThesisStatus })
  @IsEnum(ThesisStatus)
  status: ThesisStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  rejectionReason?: string;

  @ApiPropertyOptional({ description: 'Tema definitivo acordado con Dirección (al habilitar el anteproyecto)' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  definitiveTopic?: string;
}

export class AssignAdvisorDto {
  @ApiProperty()
  @IsUUID()
  advisorId: string;
}

export class ChangeAdvisorDto {
  @ApiProperty({ description: 'Nuevo asesor' })
  @IsUUID()
  advisorId: string;

  @ApiProperty({ description: 'Motivo del cambio (salida, año sabático, conflicto…)' })
  @IsString()
  @MinLength(10, { message: 'Indica el motivo del cambio (mínimo 10 caracteres)' })
  reason: string;
}

export class ThesisWorkQueryDto {
  @ApiPropertyOptional({ enum: ThesisStatus })
  @IsOptional()
  @IsEnum(ThesisStatus)
  status?: ThesisStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  careerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  year?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @IsInt()
  limit?: number = 20;
}
