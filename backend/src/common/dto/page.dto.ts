import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

/** Página y búsqueda de una lista. */
export class PageDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit: number = 25;
  @IsOptional() @IsString() search?: string;
}

export const pageArgs = ({ page, limit }: PageDto) => ({ skip: (page - 1) * limit, take: limit });

export const paged = <T>(data: T[], total: number, { page, limit }: PageDto) => ({
  data, total, page, limit, totalPages: Math.ceil(total / limit),
});
