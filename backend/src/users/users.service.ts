import { BadRequestException, Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { IsString, IsOptional, IsBoolean, IsEnum, IsEmail, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AuditAction, Prisma, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { PageDto, pageArgs, paged } from '../common/dto/page.dto';
import { AuditService } from '../audit/audit.service';

export class ListUsersDto extends PageDto {
  @IsOptional() @IsEnum(UserRole) role?: UserRole;
}

export class UpdateUserDto {
  @ApiPropertyOptional() @IsOptional() @IsString() firstName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() lastName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
}

export class AdminUpdateUserDto extends UpdateUserDto {
  @ApiPropertyOptional({ enum: UserRole }) @IsOptional() @IsEnum(UserRole) role?: UserRole;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class AdminCreateUserDto {
  @ApiProperty() @IsEmail() email: string;
  @ApiProperty() @IsString() @MinLength(2) firstName: string;
  @ApiProperty() @IsString() @MinLength(2) lastName: string;
  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
  @ApiProperty() @IsString() @MinLength(8) password: string;
  @ApiProperty({ enum: UserRole }) @IsEnum(UserRole) role: UserRole;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(query: ListUsersDto) {
    const { role, search } = query;
    const where: Prisma.UserWhereInput = { role };
    if (search) {
      where.OR = [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [data, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true, email: true, firstName: true, lastName: true,
          phone: true, role: true, isActive: true, emailVerified: true,
          lastLogin: true, createdAt: true,
          student: { select: { matricula: true, career: { select: { name: true } } } },
          advisor: { select: { department: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.user.count({ where }),
    ]);
    return paged(data, total, query);
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true, email: true, firstName: true, lastName: true,
        phone: true, role: true, isActive: true, emailVerified: true,
        lastLogin: true, createdAt: true,
        student: { include: { career: true } },
        advisor: true,
      },
    });
    if (!user) throw new NotFoundException('Usuario no encontrado');
    return user;
  }

  async update(id: string, dto: UpdateUserDto) {
    await this.findOne(id);
    return this.prisma.user.update({
      where: { id },
      data: dto,
      select: { id: true, email: true, firstName: true, lastName: true, phone: true, role: true },
    });
  }

  async adminUpdate(id: string, dto: AdminUpdateUserDto, adminId: string) {
    const before = await this.findOne(id);
    const losesAccess = dto.isActive === false || (dto.role !== undefined && dto.role !== before.role);
    if (id === adminId && losesAccess) {
      throw new BadRequestException('No puedes desactivar ni cambiar el rol de tu propia cuenta');
    }
    const updated = await this.prisma.user.update({
      where: { id },
      data: { ...dto, ...(losesAccess && { tokenVersion: { increment: 1 } }) },
      select: { id: true, email: true, firstName: true, lastName: true, role: true, isActive: true },
    });
    const old = Object.fromEntries(Object.keys(dto).map((k) => [k, (before as any)[k] ?? null]));
    await this.audit.log(adminId, AuditAction.UPDATE, 'User', id, old, { ...dto });
    return updated;
  }

  async adminCreate(dto: AdminCreateUserDto, adminId: string) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
    if (existing) throw new ConflictException('El correo ya está registrado');
    const hashed = await bcrypt.hash(dto.password, 10);
    const user = await this.prisma.user.create({
      data: {
        email,
        password: hashed,
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone: dto.phone,
        role: dto.role,
        emailVerified: true,
      },
      select: { id: true, email: true, firstName: true, lastName: true, role: true, isActive: true },
    });
    await this.audit.log(adminId, AuditAction.CREATE, 'User', user.id, null, { email, role: dto.role });
    return user;
  }
}
