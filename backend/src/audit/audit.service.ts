import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction, Prisma } from '@prisma/client';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

export class AuditQueryDto {
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @IsString() entity?: string;
  @IsOptional() @IsString() entityId?: string;
  @IsOptional() @IsEnum(AuditAction) action?: AuditAction;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsInt() @Min(1) page?: number = 1;
  @IsOptional() @IsInt() @Min(1) @Max(200) limit?: number = 50;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll({ userId, entity, entityId, action, from, to, page = 1, limit = 50 }: AuditQueryDto) {
    const where: Prisma.AuditLogWhereInput = {
      ...(userId && { userId }),
      // "ThesisWork" incluye sus partes: ThesisWork.advisor, ThesisWork.status…
      ...(entity && { OR: [{ entity }, { entity: { startsWith: `${entity}.` } }] }),
      ...(entityId && { entityId }),
      ...(action && { action }),
      ...((from || to) && { createdAt: { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) } }),
    };

    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: {
          user: { select: { firstName: true, lastName: true, email: true, role: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return { data, total, page, limit };
  }

  async log(
    userId: string | null,
    action: AuditAction,
    entity: string,
    entityId?: string,
    oldValues?: any,
    newValues?: any,
    ip?: string,
    userAgent?: string,
  ) {
    return this.prisma.auditLog.create({
      data: { userId, action, entity, entityId, oldValues, newValues, ipAddress: ip, userAgent },
    });
  }
}
