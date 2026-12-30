import { ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createHash } from 'crypto';

/**
 * Límite de solicitudes. En la universidad muchas personas comparten la misma
 * IP: con sesión se cuenta por token, y en los formularios de acceso por IP y
 * correo, para que los intentos de una cuenta no bloqueen a las demás.
 */
@Injectable()
export class RateLimitGuard extends ThrottlerGuard {
  protected async shouldSkip(_context: ExecutionContext) {
    return process.env.NODE_ENV === 'test' && process.env.RATE_LIMIT_IN_TESTS !== 'true';
  }

  protected async getTracker(req: Record<string, any>) {
    const path: string = req.originalUrl ?? '';
    if (path.includes('/auth/')) {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      return `${req.ip}|${email}`;
    }
    const auth = req.headers?.authorization;
    return auth ? createHash('sha256').update(auth).digest('hex') : req.ip;
  }

  protected async throwThrottlingException(): Promise<void> {
    throw new HttpException('Demasiados intentos. Espera un minuto y vuelve a intentarlo', HttpStatus.TOO_MANY_REQUESTS);
  }
}
