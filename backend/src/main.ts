import { NestFactory } from '@nestjs/core';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { PrismaService } from './prisma/prisma.service';
import { ThesisAccessService } from './common/access/thesis-access.service';
import { startCollaborationServer } from './collaboration/collaboration.server';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['log', 'warn', 'error'],
  });

  // Un capítulo largo supera los 100 KB que Express acepta por defecto.
  app.useBodyParser('json', { limit: '5mb' });

  const configService = app.get(ConfigService);

  // Detrás de Nginx, la IP real llega en X-Forwarded-For. Sin proxy no se debe
  // confiar en esa cabecera: cualquiera podría falsificarla. Con más de un proxy
  // delante (Traefik y Nginx, por ejemplo) se indica cuántos son.
  const proxies = configService.get<string>('TRUST_PROXY', 'false');
  if (proxies === 'true' || Number(proxies) > 0) app.set('trust proxy', Number(proxies) || 1);
  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    next();
  });

  // En producción, rechazar el JWT_SECRET placeholder de desarrollo
  const nodeEnv = configService.get<string>('NODE_ENV', 'development');
  if (nodeEnv === 'production') {
    const jwtSecret = configService.get<string>('JWT_SECRET', '');
    const INSECURE_DEFAULTS = ['unphu-tesis-jwt-secret-dev-2024-change-in-production'];
    const refreshSecret = configService.get<string>('JWT_REFRESH_SECRET', '');
    for (const [name, value] of [['JWT_SECRET', jwtSecret], ['JWT_REFRESH_SECRET', refreshSecret]]) {
      if (value.length < 32 || INSECURE_DEFAULTS.includes(value) || value.startsWith('CHANGE_ME')) {
        throw new Error(`${name} es inseguro o no está configurado. Genera uno con: openssl rand -hex 32`);
      }
    }
    if (jwtSecret === refreshSecret) throw new Error('JWT_SECRET y JWT_REFRESH_SECRET deben ser distintos');
  }

  const port = configService.get<number>('PORT', 3001);
  const frontendUrl = configService.get<string>('FRONTEND_URL', 'http://localhost:3000');

  // CORS
  app.enableCors({
    origin: [frontendUrl],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  });

  // Prefijo global de API (health queda fuera: GET /health)
  app.setGlobalPrefix('api', { exclude: ['health'] });

  // Versionado
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  // Validación global
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // Swagger
  if (configService.get('NODE_ENV') !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('UNPHU – Gestión de Tesis API')
      .setDescription('API REST para la Plataforma de Gestión de Trabajos de Grado – Facultad de Ingeniería UNPHU')
      .setVersion('1.0')
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'JWT')
      .addTag('auth', 'Autenticación y autorización')
      .addTag('users', 'Gestión de usuarios')
      .addTag('students', 'Módulo de estudiantes')
      .addTag('advisors', 'Módulo de asesores')
      .addTag('thesis-works', 'Trabajos de grado')
      .addTag('payments', 'Módulo de pagos')
      .addTag('advances', 'Módulo de avances')
      .addTag('presentations', 'Presentaciones y calificaciones')
      .addTag('documents', 'Gestión de documentos')
      .addTag('repository', 'Repositorio público')
      .addTag('notifications', 'Notificaciones')
      .addTag('careers', 'Carreras académicas')
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });

    console.log(`📚 Swagger UI: http://localhost:${port}/api/docs`);
  }

  await app.listen(port);
  console.log(`🚀 Backend UNPHU Tesis corriendo en: http://localhost:${port}/api/v1`);

  // Collaboration WebSocket server (Yjs CRDT)
  const collabPort = configService.get<number>('COLLAB_PORT', 3002);
  startCollaborationServer(collabPort, {
    jwtSecret: configService.get<string>('JWT_SECRET'),
    prisma: app.get(PrismaService),
    access: app.get(ThesisAccessService),
  });
  console.log(`🤝 Collaboration server en: ws://localhost:${collabPort}`);
}

bootstrap();
