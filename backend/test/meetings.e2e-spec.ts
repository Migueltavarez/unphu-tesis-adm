// ════════════════════════════════════════════════════════════════════════════
// Reuniones: solicitud, respuesta, cancelación y horario del asesor.
// ════════════════════════════════════════════════════════════════════════════
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { NotificationsService } from '../src/notifications/notifications.service';

const sendEmail = jest.spyOn(NotificationsService.prototype, 'sendEmail').mockResolvedValue(undefined);
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

let app: INestApplication;
let prisma: PrismaService;
let workId: string;
const tokens: Record<string, string> = {};

const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string, who: string, body?: object) =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set('Authorization', `Bearer ${tokens[who]}`).send(body);
const ask = (body: object = {}, who = 'ana') =>
  call('post', `thesis-works/${workId}/meetings`, who, { scheduledAt: inDays(3), agenda: 'Dudas del capítulo 2', ...body });
const agendaIds = async (who: string) => (await call('get', 'agenda', who)).body.map((e: { id: string }) => e.id);

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = module.createNestApplication();
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true },
  }));
  await app.init();
  prisma = app.get(PrismaService);
  const accounts = {
    ana: ['ana.martinez@estudiante.unphu.edu.do', 'Estudiante@2024'], maria: ['maria.perez@estudiante.unphu.edu.do', 'Estudiante@2024'],
    advisor: ['dr.garcia@unphu.edu.do', 'Asesor@UNPHU2024'], director: ['director.academico@unphu.edu.do', 'Director@UNPHU2024'],
    caja: ['caja@unphu.edu.do', 'Caja@UNPHU2024'],
  };
  for (const [who, [email, password]] of Object.entries(accounts)) {
    tokens[who] = (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password })).body.accessToken;
  }
  workId = (await prisma.thesisWork.findFirstOrThrow({ where: { student: { user: { email: accounts.ana[0] } } } })).id;
}, 60000);

afterAll(() => app.close());

describe('Solicitud del estudiante', () => {
  let id: string;

  it('exige tema, fecha futura y un enlace web', async () => {
    expect((await ask({ agenda: ' ' })).status).toBe(400);
    expect((await ask({ scheduledAt: inDays(-1) })).status).toBe(400);
    expect((await ask({ virtualLink: 'javascript:alert(1)' })).status).toBe(400);
  });

  it('queda por responder, avisa al asesor y no ocupa la agenda', async () => {
    sendEmail.mockClear();
    const res = await ask();
    expect(res.body).toMatchObject({ status: 'REQUESTED' });
    id = res.body.id;
    expect(await agendaIds('advisor')).not.toContain(id);
    await new Promise((r) => setTimeout(r, 200));
    expect(sendEmail.mock.calls.map(([to]) => to)).toEqual(['dr.garcia@unphu.edu.do']);
  });

  it('solo admite una solicitud abierta', async () => {
    expect((await ask()).status).toBe(409);
  });

  it('nadie ajeno pide, responde ni cancela, y el estudiante no se responde solo', async () => {
    for (const who of ['maria', 'caja']) {
      expect((await ask({}, who)).status).toBe(403);
      expect((await call('delete', `meetings/${id}`, who)).status).toBe(403);
    }
    expect((await call('patch', `meetings/${id}/respond`, 'ana', { accept: true })).status).toBe(403);
  });

  it('no se puede cerrar ni cancelar sin responderla antes', async () => {
    expect((await call('patch', `meetings/${id}/complete`, 'advisor', {})).status).toBe(400);
    expect((await call('delete', `meetings/${id}`, 'advisor')).status).toBe(403);
  });

  it('el asesor la acepta con otra fecha y entra en la agenda de los dos', async () => {
    const scheduledAt = inDays(5);
    const res = await call('patch', `meetings/${id}/respond`, 'advisor', { accept: true, scheduledAt, location: 'Oficina 4' });
    expect(res.body).toMatchObject({ status: 'CONFIRMED', scheduledAt, location: 'Oficina 4', agenda: 'Dudas del capítulo 2' });
    expect(await agendaIds('ana')).toContain(id);
    expect(await agendaIds('advisor')).toContain(id);
    expect((await call('patch', `meetings/${id}/respond`, 'advisor', { accept: true })).status).toBe(409);
  });

  it('cancelarla la saca de la agenda y conserva el motivo', async () => {
    expect((await call('delete', `meetings/${id}`, 'ana', { reason: 'Tengo examen' })).status).toBe(200);
    expect(await agendaIds('advisor')).not.toContain(id);
    expect(await prisma.meeting.findUnique({ where: { id } })).toMatchObject({ status: 'CANCELLED', reply: 'Tengo examen' });
    expect((await call('delete', `meetings/${id}`, 'ana')).status).toBe(400);
  });

  it('rechazarla exige un motivo', async () => {
    const { body } = await ask();
    expect((await call('patch', `meetings/${body.id}/respond`, 'advisor', { accept: false })).status).toBe(400);
    const res = await call('patch', `meetings/${body.id}/respond`, 'advisor', { accept: false, reply: 'Mejor el jueves' });
    expect(res.body).toMatchObject({ status: 'DECLINED', reply: 'Mejor el jueves' });
  });
});

it('Dirección programa una reunión ya confirmada', async () => {
  const res = await ask({ agenda: '', virtualLink: '' }, 'director');
  expect(res.body).toMatchObject({ status: 'CONFIRMED', virtualLink: null });
  expect((await call('patch', `meetings/${res.body.id}/complete`, 'advisor', {})).body.completed).toBe(true);
});

describe('Horario del asesor', () => {
  const slot = { day: 3, from: '14:00', to: '16:00' };
  let mine: string;
  let other: string;

  beforeAll(async () => {
    const advisors = await prisma.advisor.findMany({ include: { user: true } });
    mine = advisors.find((a) => a.user.email === 'dr.garcia@unphu.edu.do')!.id;
    const user = await prisma.user.create({
      data: { email: `otro.${Date.now()}@unphu.edu.do`, password: 'x', firstName: 'Otro', lastName: 'Asesor', role: 'ADVISOR', advisor: { create: {} } },
      include: { advisor: true },
    });
    other = user.advisor!.id;
  });

  it('se guarda y lo ve su estudiante', async () => {
    const res = await call('patch', `advisors/${mine}`, 'advisor', { availability: [slot, { day: 1, from: '09:00', to: '10:00' }] });
    expect(res.status).toBe(200);
    const { body } = await call('get', `thesis-works/${workId}`, 'ana');
    expect(body.advisor.availability).toEqual([{ day: 1, from: '09:00', to: '10:00' }, slot]);
  });

  it('rechaza horas y días imposibles', async () => {
    for (const change of [{ from: '17:00' }, { to: '25:00' }, { day: 8 }]) {
      expect((await call('patch', `advisors/${mine}`, 'advisor', { availability: [{ ...slot, ...change }] })).status).toBe(400);
    }
  });

  it('un asesor no cambia el perfil de otro', async () => {
    expect((await call('patch', `advisors/${other}`, 'advisor', { maxWorkload: 1 })).status).toBe(403);
  });
});
