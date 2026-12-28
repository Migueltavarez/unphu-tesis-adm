import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, ValidateNested } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';

export class CreateDocumentNodeDto {
  @IsString()
  name: string;

  @IsString()
  @IsOptional()
  nodeType?: string;

  @IsString()
  @IsOptional()
  parentId?: string;

  @IsNumber()
  @IsOptional()
  order?: number;

  @IsBoolean()
  @IsOptional()
  isRequired?: boolean;

  @IsBoolean()
  @IsOptional()
  isOptional?: boolean;

  @IsObject()
  @IsOptional()
  metadata?: Record<string, any>;
}

export class UpdateDocumentNodeDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  nodeType?: string;

  @IsBoolean()
  @IsOptional()
  isRequired?: boolean;

  @IsBoolean()
  @IsOptional()
  isOptional?: boolean;

  @IsObject()
  @IsOptional()
  metadata?: Record<string, any>;
}

export class MoveNodeDto {
  @IsString()
  @IsOptional()
  parentId?: string | null;

  @IsNumber()
  order: number;
}

class ReorderNodeItemDto {
  @IsUUID() id: string;
  @IsInt() order: number;
}

export class ReorderNodesDto {
  @ApiProperty({ type: [ReorderNodeItemDto] })
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ReorderNodeItemDto)
  items: ReorderNodeItemDto[];
}

export class AddCommentDto {
  @IsString()
  content: string;

  @IsString()
  @IsOptional()
  blockId?: string;

  @IsString()
  @IsOptional()
  parentId?: string;

  @IsString()
  @IsOptional()
  priority?: string;
}

export class TransitionDto {
  @IsString()
  @IsOptional()
  notes?: string;
}

export class SaveNodeVersionDto {
  @IsString()
  @IsOptional()
  label?: string;
}
