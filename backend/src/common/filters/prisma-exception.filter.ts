import { ArgumentsHost, Catch, HttpStatus, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { Response } from 'express';

const KNOWN: Record<string, [HttpStatus, string]> = {
  P2002: [HttpStatus.CONFLICT, 'Ya existe un registro con esos datos'],
  P2003: [HttpStatus.CONFLICT, 'El registro está relacionado con otros datos o la referencia no existe'],
  P2023: [HttpStatus.BAD_REQUEST, 'El identificador no es válido'],
  P2025: [HttpStatus.NOT_FOUND, 'Registro no encontrado'],
};

/** Traduce los errores esperables de la base; lo demás se registra y sale como 500 sin detalles. */
@Catch(Prisma.PrismaClientKnownRequestError, Prisma.PrismaClientValidationError)
export class PrismaExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(error: Prisma.PrismaClientKnownRequestError | Prisma.PrismaClientValidationError, host: ArgumentsHost) {
    const known = 'code' in error ? KNOWN[error.code] : undefined;
    const [statusCode, message] = known ?? [HttpStatus.INTERNAL_SERVER_ERROR, 'Error interno del servidor'];
    if (!known) this.logger.error(error.message, error.stack);
    host.switchToHttp().getResponse<Response>().status(statusCode).json({ statusCode, message });
  }
}
