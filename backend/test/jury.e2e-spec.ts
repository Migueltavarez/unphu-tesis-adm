/**
 * Jurado vinculado a cuentas: solo quien fue asignado a la presentación ve el
 * trabajo y puede calificarlo.
 */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { ThesisStatus, UserRole } from '@prisma/client';
import { readFileSync } from 'fs';
import { join } from 'path';
import { sign } from 'jsonwebtoken';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { NotificationsService } from '../src/notifications/notifications.service';

// Nunca enviar correos reales desde las pruebas.
jest.spyOn(NotificationsService.prototype, 'sendEmail').mockResolvedValue(undefined);

const TS = Date.now();
const mail = (who: string) => `${who}.jury.${TS}@unphu.edu.do`;

let app: INestApplication;
let prisma: PrismaService;
const ids: Record<string, string> = {};
const tokens: Record<string, string> = {};
let studentProfileId: string;
let workId: string;

const call = (method: 'get' | 'post' | 'patch', path: string, who: string, body?: any) => {
  const req = request(app.getHttpServer())[method](`/api/v1/${path}`).set('Authorization', `Bearer ${tokens[who]}`);
  return body === undefined ? req : req.send(body);
};
const schedule = (action: 'schedule' | 'reschedule', jury: string[]) =>
  call(action === 'schedule' ? 'post' : 'patch', `thesis-works/${workId}/presentation/${action}`, 'coordinator', {
    scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
    juryUserIds: jury.map((who) => ids[who]),
  });
const grade = (who: string, finalGrade: number) =>
  call('post', `thesis-works/${workId}/presentation/grades`, who, { finalGrade });
const status = async () => (await prisma.thesisWork.findUniqueOrThrow({ where: { id: workId } })).status;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true } }));
  await app.init();
  prisma = app.get(PrismaService);

  const people: [string, UserRole, boolean][] = [
    ['coordinator', UserRole.COORDINATOR, true],
    ['juror1', UserRole.JURADO, true],
    ['juror2', UserRole.JURADO, true],
    ['juror3', UserRole.EVALUATOR, true],
    ['outsider', UserRole.JURADO, true],
    ['inactive', UserRole.JURADO, false],
    ['student', UserRole.STUDENT, true],
  ];
  for (const [who, role, isActive] of people) {
    const user = await prisma.user.create({
      data: { email: mail(who), password: 'x', role, isActive, firstName: who, lastName: `Prueba${TS}`, emailVerified: true },
    });
    ids[who] = user.id;
    tokens[who] = sign({ sub: user.id, email: user.email, role }, process.env.JWT_SECRET, { expiresIn: '1h' });
  }
  const career = await prisma.career.findFirstOrThrow();
  const student = await prisma.student.create({ data: { userId: ids.student, careerId: career.id, matricula: `J${String(TS).slice(-9)}`, enrollmentYear: 2022 } });
  studentProfileId = student.id;
  const work = await prisma.thesisWork.create({
    data: { studentId: student.id, careerId: career.id, title: 'Trabajo de prueba del jurado', type: 'TESIS', status: ThesisStatus.WORK_COMPLETED },
  });
  workId = work.id;
}, 60000);

afterAll(async () => {
  try {
    if (workId) {
      await prisma.grade.deleteMany({ where: { thesisWorkId: workId } });
      await prisma.thesisWork.delete({ where: { id: workId } });
    }
    if (studentProfileId) await prisma.student.delete({ where: { id: studentProfileId } });
    const users = { in: Object.values(ids) };
    await prisma.notification.deleteMany({ where: { userId: users } });
    await prisma.user.deleteMany({ where: { id: users } });
  } finally {
    await app.close();
  }
}, 30000);

describe('Jurado vinculado a cuentas', () => {
  it('J1 – el jurado debe ser una cuenta activa con ese rol, y al menos una', async () => {
    expect((await schedule('schedule', [])).status).toBe(400);
    expect((await schedule('schedule', ['juror1', 'inactive'])).status).toBe(400);
    expect((await schedule('schedule', ['juror1', 'student'])).status).toBe(400);
    expect(await prisma.presentation.count({ where: { thesisWorkId: workId } })).toBe(0);
  });

  it('J2 – programar guarda las cuentas y muestra los nombres', async () => {
    const res = await schedule('schedule', ['juror1', 'juror2', 'juror3']);
    expect(res.status).toBe(201);
    expect(res.body.juryMembers).toEqual(['juror1', 'juror2', 'juror3'].map((w) => `${w} Prueba${TS}`));
  });

  it('J3 – solo el jurado asignado ve el trabajo', async () => {
    const paths = ['', '/document/list', '/presentation/grades', '/documents', '/advances', '/milestones', '/feedback', '/advisor-history'];
    for (const path of paths) {
      const mine = await call('get', `thesis-works/${workId}${path}`, 'juror1');
      const other = await call('get', `thesis-works/${workId}${path}`, 'outsider');
      expect({ path, mine: mine.status, other: other.status }).toEqual({ path, mine: 200, other: 403 });
    }
    expect((await call('get', 'thesis-works', 'juror1')).body.data.map((w: any) => w.id)).toEqual([workId]);
    expect((await call('get', 'thesis-works', 'juror3')).body.data.map((w: any) => w.id)).toEqual([workId]);
    expect((await call('get', 'thesis-works', 'outsider')).body.total).toBe(0);
  });

  it('J4 – no califica ni un jurado ajeno ni Coordinación; la nota va de 0 a 100', async () => {
    expect((await grade('outsider', 100)).status).toBe(403);
    expect((await grade('coordinator', 100)).status).toBe(403);
    expect((await grade('juror1', 101)).status).toBe(400);
    expect((await call('post', `thesis-works/${workId}/presentation/grades`, 'juror1', { writtenGrade: 90 })).status).toBe(400); // falta la nota final
    expect(await prisma.grade.count({ where: { thesisWorkId: workId } })).toBe(0);
  });

  it('J5 – con notas parciales queda en GRADED y el resto aún puede calificar', async () => {
    expect((await grade('juror1', 90)).status).toBe(201);
    expect(await status()).toBe(ThesisStatus.GRADED);
    expect((await grade('juror1', 90)).status).toBe(409);
    expect((await grade('juror2', 80)).status).toBe(201);
    expect(await status()).toBe(ThesisStatus.GRADED);
  });

  it('J6 – no se quita a quien ya calificó; quitar a quien faltaba completa el resultado', async () => {
    const res = await schedule('reschedule', ['juror2', 'juror3']);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/ya calificó/);
    expect((await schedule('reschedule', ['juror1', 'juror2'])).status).toBe(200);
    expect(await status()).toBe(ThesisStatus.APPROVED);
  });

  it('J7 – con el resultado cerrado ya no se califica', async () => {
    expect((await schedule('reschedule', ['juror1', 'juror2', 'juror3'])).status).toBe(200);
    expect((await grade('juror3', 0)).status).toBe(400);
    expect(await status()).toBe(ThesisStatus.APPROVED);
  });

  it('J8 – la migración vincula nombres con una única cuenta y deja el resto sin vincular', async () => {
    const sql = readFileSync(join(__dirname, '../prisma/migrations/20261228000000_presentation_jurors/migration.sql'), 'utf8');
    const backfill = sql.slice(sql.indexOf('INSERT INTO'));
    const presentation = await prisma.presentation.update({
      where: { thesisWorkId: workId },
      data: { juryMembers: [` JUROR1 Prueba${TS} `, 'Dr. Sin Cuenta'], jurors: { deleteMany: {} } },
    });
    await prisma.$executeRawUnsafe(backfill);
    const jurors = await prisma.presentationJuror.findMany({ where: { presentationId: presentation.id } });
    expect(jurors.map((j) => j.userId)).toEqual([ids.juror1]);
  });
});
