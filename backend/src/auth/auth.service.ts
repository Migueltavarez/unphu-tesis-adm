import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { addHours } from 'date-fns';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, RegisterDto, ForgotPasswordDto, ResetPasswordDto, ChangePasswordDto } from './dto/auth.dto';
import { UserRole, AuditAction, User } from '@prisma/client';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** Los enlaces de un solo uso viajan por correo; en la base solo queda su huella. */
const newToken = () => randomBytes(32).toString('hex');
const fingerprint = (token: string) => createHash('sha256').update(token).digest('hex');

type SessionUser = Pick<User, 'id' | 'email' | 'role' | 'tokenVersion'>;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async login(dto: LoginDto, ip?: string, userAgent?: string) {
    const user = await this.findByEmail(dto.email);

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const isPasswordValid = await bcrypt.compare(dto.password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLogin: new Date() },
    });

    await this.createAuditLog(user.id, AuditAction.LOGIN, 'User', user.id, ip, userAgent);

    const tokens = await this.generateTokens(user);

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
      ...tokens,
    };
  }

  async register(dto: RegisterDto) {
    const existingUser = await this.findByEmail(dto.email);
    if (existingUser) {
      throw new ConflictException('El correo ya está registrado');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);
    const verifyToken = newToken();

    const user = await this.prisma.user.create({
      data: {
        email: normalizeEmail(dto.email),
        password: hashedPassword,
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone: dto.phone,
        role: UserRole.STUDENT,
        emailVerifyToken: fingerprint(verifyToken),
      },
    });

    this.eventEmitter.emit('user.registered', { user, verifyToken });

    const tokens = await this.generateTokens(user);

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
      ...tokens,
    };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const user = await this.findByEmail(dto.email);
    if (!user?.isActive) return { message: 'Si el correo existe, recibirás un enlace de recuperación' };

    const resetToken = newToken();
    const resetExpires = addHours(new Date(), 2);

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        resetPasswordToken: fingerprint(resetToken),
        resetPasswordExpires: resetExpires,
      },
    });

    this.eventEmitter.emit('user.forgot-password', { user, resetToken });

    return { message: 'Si el correo existe, recibirás un enlace de recuperación' };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const user = await this.prisma.user.findFirst({
      where: {
        resetPasswordToken: fingerprint(dto.token),
        isActive: true,
        resetPasswordExpires: { gt: new Date() },
      },
    });

    if (!user) {
      throw new BadRequestException('Token inválido o expirado');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        resetPasswordToken: null,
        resetPasswordExpires: null,
        tokenVersion: { increment: 1 }, // cierra las sesiones abiertas
      },
    });
    await this.createAuditLog(user.id, AuditAction.UPDATE, 'User.password', user.id);

    return { message: 'Contraseña actualizada exitosamente' };
  }

  async refreshTokens(refreshToken: string) {
    try {
      const payload = await this.jwtService.verifyAsync(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });
      const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
      if (!user?.isActive || (payload.v ?? 0) !== user.tokenVersion) throw new UnauthorizedException('Sesión cerrada');
      return this.generateTokens(user);
    } catch {
      throw new UnauthorizedException('Refresh token inválido o expirado');
    }
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Usuario no encontrado');

    const isValid = await bcrypt.compare(dto.currentPassword, user.password);
    if (!isValid) throw new UnauthorizedException('Contraseña actual incorrecta');

    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);
    // Las demás sesiones se cierran; esta continúa con los tokens nuevos.
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword, tokenVersion: { increment: 1 } },
    });
    await this.createAuditLog(userId, AuditAction.UPDATE, 'User.password', userId);

    return { message: 'Contraseña actualizada exitosamente', ...(await this.generateTokens(updated)) };
  }

  /** Cierra la sesión en todos los dispositivos. */
  async logoutAll(userId: string, ip?: string, userAgent?: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
    await this.createAuditLog(userId, AuditAction.LOGOUT, 'User', userId, ip, userAgent);
    return { message: 'Se cerraron todas tus sesiones' };
  }

  async resendVerification(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Usuario no encontrado');
    if (user.emailVerified) throw new BadRequestException('Tu correo ya está verificado');
    const verifyToken = newToken();
    await this.prisma.user.update({ where: { id: userId }, data: { emailVerifyToken: fingerprint(verifyToken) } });
    this.eventEmitter.emit('user.verify-email', { user, verifyToken });
    return { message: 'Te enviamos un enlace nuevo a tu correo' };
  }

  async verifyEmail(token: string) {
    const user = await this.prisma.user.findFirst({
      // Los enlaces enviados antes de este cambio se guardaron sin huella.
      where: { emailVerifyToken: { in: [fingerprint(token), token] } },
    });

    if (!user) throw new BadRequestException('Token de verificación inválido');

    await this.prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true, emailVerifyToken: null },
    });

    return { message: 'Correo verificado exitosamente' };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        emailVerified: true,
        lastLogin: true,
        createdAt: true,
        student: {
          include: { career: true },
        },
        advisor: true,
      },
    });

    if (!user) throw new NotFoundException('Usuario no encontrado');
    return user;
  }

  /** Sin distinguir mayúsculas: hay cuentas creadas antes de normalizar el correo. */
  private findByEmail(email: string) {
    return this.prisma.user.findFirst({ where: { email: { equals: normalizeEmail(email), mode: 'insensitive' } } });
  }

  private async generateTokens(user: SessionUser) {
    const payload = { sub: user.id, email: user.email, role: user.role, v: user.tokenVersion };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: this.configService.get<string>('JWT_SECRET'),
        expiresIn: this.configService.get<JwtSignOptions['expiresIn']>('JWT_EXPIRES_IN', '30m'),
      }),
      this.jwtService.signAsync(payload, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.configService.get<JwtSignOptions['expiresIn']>('JWT_REFRESH_EXPIRES_IN', '30d'),
      }),
    ]);

    return { accessToken, refreshToken };
  }

  private async createAuditLog(
    userId: string,
    action: AuditAction,
    entity: string,
    entityId: string,
    ip?: string,
    userAgent?: string,
  ) {
    await this.prisma.auditLog.create({
      data: { userId, action, entity, entityId, ipAddress: ip, userAgent },
    });
  }
}
