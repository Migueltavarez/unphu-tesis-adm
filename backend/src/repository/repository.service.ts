import { Injectable, NotFoundException } from '@nestjs/common';
import { IsInt, IsOptional, IsString, IsUUID, IsEnum, Max, Min } from 'class-validator';
import { DocumentReviewStatus, DocumentType, Prisma, ThesisStatus, WorkType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

export class RepositoryQueryDto {
  @IsOptional() @IsString() search?: string;
  @IsOptional() @IsString() author?: string;
  @IsOptional() @IsString() advisor?: string;
  @IsOptional() @IsUUID() careerId?: string;
  @IsOptional() @IsInt() year?: number;
  @IsOptional() @IsEnum(WorkType) type?: WorkType;
  @IsOptional() @IsInt() @Min(1) page?: number = 1;
  @IsOptional() @IsInt() @Min(1) @Max(50) limit?: number = 12;
}

/**
 * Lo único descargable: el trabajo final que Coordinación o el autor marcaron
 * como público, ya aprobado y en su versión vigente.
 */
const PUBLIC_DOCUMENT: Prisma.DocumentWhereInput = {
  isPublic: true, type: DocumentType.FINAL_WORK, archivedAt: null, reviewStatus: DocumentReviewStatus.APPROVED,
};
const NAME = { select: { firstName: true, lastName: true } } as const;

/** Datos públicos. Ni matrícula, ni correo, ni calificaciones: no hacen falta para citar el trabajo. */
const PUBLIC_FIELDS = {
  id: true, title: true, type: true, abstract: true, keywords: true, year: true, publishedAt: true,
  student: { select: { user: NAME } },
  career: { select: { id: true, name: true, code: true } },
  advisor: { select: { user: NAME } },
  documents: { where: PUBLIC_DOCUMENT, orderBy: { version: 'desc' }, take: 1, select: { id: true, name: true, fileSize: true } },
} satisfies Prisma.ThesisWorkSelect;

@Injectable()
export class RepositoryService {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService) {}

  /** Cada palabra debe estar en el nombre o el apellido: "Ana Martínez". */
  private named(text: string): Prisma.UserWhereInput {
    return {
      AND: text.trim().split(/\s+/).map((word) => ({
        OR: [
          { firstName: { contains: word, mode: 'insensitive' as const } },
          { lastName: { contains: word, mode: 'insensitive' as const } },
        ],
      })),
    };
  }

  async findPublished(query: RepositoryQueryDto) {
    const { careerId, year, type, page = 1, limit = 12 } = query;
    const search = query.search?.trim();
    const contains = { contains: search, mode: 'insensitive' as const };
    const where: Prisma.ThesisWorkWhereInput = {
      status: ThesisStatus.PUBLISHED,
      ...(careerId && { careerId }),
      ...(year && { year }),
      ...(type && { type }),
      ...(query.author?.trim() && { student: { user: this.named(query.author) } }),
      ...(query.advisor?.trim() && { advisor: { user: this.named(query.advisor) } }),
      ...(search && {
        OR: [
          { title: contains }, { abstract: contains },
          { keywords: { hasSome: [search, search.toLowerCase()] } },
          { student: { user: this.named(search) } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      this.prisma.thesisWork.findMany({
        where, select: PUBLIC_FIELDS, orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * limit, take: limit,
      }),
      this.prisma.thesisWork.count({ where }),
    ]);
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async findOnePublished(id: string) {
    const work = await this.prisma.thesisWork.findFirst({ where: { id, status: ThesisStatus.PUBLISHED }, select: PUBLIC_FIELDS });
    if (!work) throw new NotFoundException('Trabajo no encontrado o no publicado');
    return work;
  }

  /** Enlace temporal al trabajo final, solo si su autor y la institución lo hicieron público. */
  async downloadUrl(id: string) {
    const document = await this.prisma.document.findFirst({
      where: { ...PUBLIC_DOCUMENT, thesisWork: { id, status: ThesisStatus.PUBLISHED } },
      orderBy: { version: 'desc' },
      select: { fileKey: true, name: true },
    });
    if (!document?.fileKey) throw new NotFoundException('Este trabajo no tiene un documento disponible para descarga');
    return this.storage.signedUrl(document.fileKey, document.name).then((url) => (typeof url === 'string' ? { url } : url));
  }

  async getStats() {
    const [total, byCareer, byYear, byType] = await Promise.all([
      this.prisma.thesisWork.count({ where: { status: ThesisStatus.PUBLISHED } }),
      this.prisma.thesisWork.groupBy({
        by: ['careerId'],
        where: { status: ThesisStatus.PUBLISHED },
        _count: true,
      }),
      this.prisma.thesisWork.groupBy({
        by: ['year'],
        where: { status: ThesisStatus.PUBLISHED },
        _count: true,
        orderBy: { year: 'desc' },
      }),
      this.prisma.thesisWork.groupBy({
        by: ['type'],
        where: { status: ThesisStatus.PUBLISHED },
        _count: true,
      }),
    ]);

    return { total, byCareer, byYear, byType };
  }
}
