// ════════════════════════════════════════════════════════════════════════════
// PDF de los avances: se guarda, lo abre quien corresponde y, si el
// almacenamiento falla, no queda un avance sin su archivo.
//
// El almacenamiento está simulado: la prueba nunca escribe en R2.
// ════════════════════════════════════════════════════════════════════════════
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';
import * as request from 'supertest';
import { ThesisStatus } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { NotificationsService } from '../src/notifications/notifications.service';

// R2 ficticio: sin estas claves los archivos irían a la carpeta local.
process.env.R2_ACCOUNT_ID = 'cuenta-de-prueba';
process.env.R2_ACCESS_KEY_ID = 'x';
process.env.R2_SECRET_ACCESS_KEY = 'x';
jest.spyOn(NotificationsService.prototype, 'sendEmail').mockResolvedValue(undefined);
const s3Send = jest.spyOn(S3Client.prototype, 'send') as jest.SpyInstance;

const T0 = new Date();
const PDF = Buffer.from('%PDF-1.4\nprueba');
let app: INestApplication;
let prisma: PrismaService;
let workId: string;
let originalStatus: ThesisStatus;
let advanceId: string;
const tokens: Record<string, string> = {};

const api = () => request(app.getHttpServer());
const auth = (r: request.Test, who: string) => r.set('Authorization', `Bearer ${tokens[who]}`);
const url = (rest = '') => `/api/v1/thesis-works/${workId}/advances${rest}`;
const submit = () =>
  auth(api().post(url()), 'ana')
    .field('title', 'Avance con archivo')
    .field('description', 'Descripción del avance con el detalle suficiente para revisarlo.');
const countAdvances = () => prisma.advance.count({ where: { thesisWorkId: workId } });

beforeAll(async () => {
  const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleFixture.createNestApplication();
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true,
    transformOptions: { enableImplicitConversion: true },
  }));
  await app.init();
  prisma = app.get(PrismaService);

  const login = async (who: string, email: string, password: string) => {
    tokens[who] = (await api().post('/api/v1/auth/login').send({ email, password })).body.accessToken;
  };
  await login('ana', 'ana.martinez@estudiante.unphu.edu.do', 'Estudiante@2024');
  await login('maria', 'maria.perez@estudiante.unphu.edu.do', 'Estudiante@2024');
  await login('advisor', 'dr.garcia@unphu.edu.do', 'Asesor@UNPHU2024');

  const work = await prisma.thesisWork.findFirstOrThrow({
    where: { student: { user: { email: 'ana.martinez@estudiante.unphu.edu.do' } } },
    orderBy: { updatedAt: 'desc' },
  });
  workId = work.id;
  originalStatus = work.status;
}, 60000);

beforeEach(() => s3Send.mockReset().mockResolvedValue({}));

afterAll(async () => {
  try {
    await prisma.advance.deleteMany({ where: { thesisWorkId: workId, createdAt: { gte: T0 } } });
    await prisma.statusHistory.deleteMany({ where: { thesisWorkId: workId, createdAt: { gte: T0 } } });
    await prisma.notification.deleteMany({ where: { createdAt: { gte: T0 } } });
    await prisma.thesisWork.update({ where: { id: workId }, data: { status: originalStatus } });
  } finally {
    await app.close();
  }
});

describe('PDF de los avances', () => {
  it('guarda el contenido del PDF y conserva las tildes del nombre', async () => {
    const res = await submit().attach('file', PDF, { filename: 'Capítulo uno.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    expect(res.body.fileName).toBe('Capítulo uno.pdf');
    advanceId = res.body.id;

    expect(s3Send).toHaveBeenCalledTimes(1);
    const { input } = s3Send.mock.calls[0][0];
    expect(input.Body.equals(PDF)).toBe(true);
    expect(input.Key).toBe(res.body.fileUrl);
  });

  it('el estudiante y su asesor obtienen el enlace del archivo guardado', async () => {
    const { fileUrl } = await prisma.advance.findUniqueOrThrow({ where: { id: advanceId } });
    for (const who of ['ana', 'advisor']) {
      const res = await auth(api().get(url(`/${advanceId}/download`)), who);
      expect(res.status).toBe(200);
      expect(res.body.url).toContain(fileUrl);
    }
  });

  it('otro estudiante no puede obtenerlo → 403', async () => {
    expect((await auth(api().get(url(`/${advanceId}/download`)), 'maria')).status).toBe(403);
  });

  it('si el almacenamiento falla → 503 y no se registra el avance', async () => {
    s3Send.mockRejectedValue(new Error('sin conexión'));
    const before = await countAdvances();
    const res = await submit().attach('file', PDF, { filename: 'a.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(503);
    expect(await countAdvances()).toBe(before);
  });

  it('un archivo que no es PDF se rechaza aunque diga serlo → 400', async () => {
    const res = await submit().attach('file', Buffer.from('<html>'), { filename: 'a.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(400);
    expect(s3Send).not.toHaveBeenCalled();
  });

  it('un avance antiguo, cuyo archivo nunca se guardó, lo explica → 404', async () => {
    const old = await prisma.advance.create({
      data: { thesisWorkId: workId, version: 999, title: 'Antiguo', description: 'x', fileUrl: 'uploads/viejo.pdf', fileName: 'viejo.pdf' },
    });
    const res = await auth(api().get(url(`/${old.id}/download`)), 'ana');
    expect(res.status).toBe(404);
    expect(res.body.message).toContain('enviarlo de nuevo');
  });
});
