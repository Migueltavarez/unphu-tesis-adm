// ════════════════════════════════════════════════════════════════════════════
// Sesiones, límite de intentos, documentos, repositorio, agenda, línea de
// tiempo, filtros y acciones en lote.
// ════════════════════════════════════════════════════════════════════════════
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import * as request from 'supertest';
import { ThesisStatus } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { RiskService } from '../src/risk/risk.service';

const sendEmail = jest.spyOn(NotificationsService.prototype, 'sendEmail').mockResolvedValue(undefined);
const PDF = Buffer.from('%PDF-1.4\nprueba');
const EMAIL = `plataforma.${Date.now()}@estudiante.unphu.edu.do`;
const PASSWORD = 'Inicial@2026';

let app: INestApplication;
let prisma: PrismaService;
let workId: string;
const tokens: Record<string, string> = {};

const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string, who?: string, body?: object) => {
  const r = request(app.getHttpServer())[method](`/api/v1/${path}`);
  if (who) r.set('Authorization', `Bearer ${tokens[who] ?? who}`);
  return body ? r.send(body) : r;
};
const upload = (type: string, who: string, file = PDF, extra: Record<string, string> = {}) => {
  const r = call('post', `thesis-works/${workId}/documents`, who).field('type', type);
  Object.entries(extra).forEach(([k, v]) => r.field(k, v));
  return r.attach('file', file, { filename: 'Capítulo ñ.pdf', contentType: 'application/pdf' });
};
const setStatus = (status: ThesisStatus) => prisma.thesisWork.update({ where: { id: workId }, data: { status } });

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
  const accounts: [string, string, string][] = [
    ['admin', 'admin@unphu.edu.do', 'Admin@UNPHU2024'], ['coord', 'coordinacion.tesis@unphu.edu.do', 'Coord@UNPHU2024'],
    ['advisor', 'dr.garcia@unphu.edu.do', 'Asesor@UNPHU2024'], ['caja', 'caja@unphu.edu.do', 'Caja@UNPHU2024'],
    ['ana', 'ana.martinez@estudiante.unphu.edu.do', 'Estudiante@2024'], ['maria', 'maria.perez@estudiante.unphu.edu.do', 'Estudiante@2024'],
  ];
  for (const [who, email, password] of accounts) {
    tokens[who] = (await call('post', 'auth/login', undefined, { email, password })).body.accessToken;
  }
  workId = (await prisma.thesisWork.findFirstOrThrow({ where: { student: { user: { email: 'ana.martinez@estudiante.unphu.edu.do' } } } })).id;
}, 60000);

afterAll(() => app.close());

describe('Sesiones', () => {
  const login = (password: string, email = EMAIL) => call('post', 'auth/login', undefined, { email, password });

  it('el correo no distingue mayúsculas ni permite cuentas duplicadas', async () => {
    const res = await call('post', 'auth/register', undefined, { email: EMAIL, password: PASSWORD, firstName: 'Nueva', lastName: 'Cuenta' });
    expect(res.status).toBe(201);
    expect((await login(PASSWORD, EMAIL.toUpperCase())).status).toBe(200);
    expect((await call('post', 'auth/register', undefined, { email: EMAIL.toUpperCase(), password: PASSWORD, firstName: 'X', lastName: 'Y' })).status).toBe(409);
  });

  it('cambiar la contraseña cierra las demás sesiones y mantiene la actual', async () => {
    const other = (await login(PASSWORD)).body;
    const mine = (await login(PASSWORD)).body;
    const res = await call('post', 'auth/change-password', mine.accessToken, { currentPassword: PASSWORD, newPassword: 'Cambiada@2026' });
    expect(res.status).toBe(200);
    expect((await call('get', 'auth/me', other.accessToken)).status).toBe(401);
    expect((await call('post', 'auth/refresh', undefined, { refreshToken: other.refreshToken })).status).toBe(401);
    expect((await call('get', 'auth/me', res.body.accessToken)).status).toBe(200);
  });

  it('recuperar la contraseña: el enlace llega por correo, la base solo guarda su huella y sirve una vez', async () => {
    const before = (await login('Cambiada@2026')).body.accessToken;
    sendEmail.mockClear();
    await call('post', 'auth/forgot-password', undefined, { email: EMAIL });
    const token = /token=([0-9a-f]+)/.exec(sendEmail.mock.calls[0][2])![1];
    const user = await prisma.user.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(user.resetPasswordToken).not.toBe(token);
    expect((await call('post', 'auth/reset-password', undefined, { token: user.resetPasswordToken, password: 'Robada@2026' })).status).toBe(400);
    expect((await call('post', 'auth/reset-password', undefined, { token, password: 'Recuperada@2026' })).status).toBe(200);
    expect((await call('post', 'auth/reset-password', undefined, { token, password: 'Otra@20266' })).status).toBe(400);
    expect((await call('get', 'auth/me', before)).status).toBe(401);
  });

  it('cerrar todas las sesiones', async () => {
    const { accessToken } = (await login('Recuperada@2026')).body;
    expect((await call('post', 'auth/logout-all', accessToken)).status).toBe(200);
    expect((await call('get', 'auth/me', accessToken)).status).toBe(401);
  });

  it('ADMIN no puede quitarse el acceso a sí mismo', async () => {
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@unphu.edu.do' } });
    expect((await call('patch', `users/${id}`, 'admin', { isActive: false })).status).toBe(400);
  });

  it('limita los intentos por cuenta sin bloquear a las demás que comparten la red', async () => {
    process.env.RATE_LIMIT_IN_TESTS = 'true';
    try {
      const codes: number[] = [];
      for (let i = 0; i < 6; i++) codes.push((await login('incorrecta', 'victima@unphu.edu.do')).status);
      expect(codes).toEqual([401, 401, 401, 401, 401, 429]);
      expect((await login('Recuperada@2026')).status).toBe(200);
    } finally {
      delete process.env.RATE_LIMIT_IN_TESTS;
    }
  });
});

describe('Documentos', () => {
  let first: any;
  let second: any;

  it('rechaza un archivo cuyo contenido no es lo que dice', async () => {
    expect((await upload('OTHER', 'ana', Buffer.from('<html><script>alert(1)</script>'))).status).toBe(400);
  });

  it('una entrega nueva crea la versión 2 y conserva la 1', async () => {
    await setStatus(ThesisStatus.WORK_COMPLETED);
    first = (await upload('FINAL_WORK', 'ana')).body;
    const bad = await call('patch', `thesis-works/${workId}/documents/${first.id}/review`, 'advisor', { status: 'CHANGES_REQUESTED', note: 'no' });
    expect(bad.status).toBe(400);
    expect((await call('patch', `thesis-works/${workId}/documents/${first.id}/review`, 'advisor', { status: 'CHANGES_REQUESTED', note: 'Corrige las referencias' })).status).toBe(200);

    second = (await upload('FINAL_WORK', 'ana', PDF, { changeNote: 'Referencias corregidas' })).body;
    expect([second.version, second.seriesId]).toEqual([2, first.seriesId]);
    expect((await call('patch', `thesis-works/${workId}/documents/${first.id}/review`, 'advisor', { status: 'APPROVED' })).status).toBe(400); // versión vieja
    const { items, required } = (await call('get', `thesis-works/${workId}/documents`, 'ana')).body;
    const work = items.find((d: any) => d.id === second.id);
    expect(work.previous.map((v: any) => v.version)).toContain(1);
    expect(required.find((r: any) => r.type === 'FINAL_WORK').state).toBe('IN_REVIEW');
  });

  it('se descarga con un enlace firmado; alterarlo no sirve', async () => {
    const { url } = (await call('get', `thesis-works/${workId}/documents/${second.id}/download`, 'ana')).body;
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    const ok = await request(app.getHttpServer()).get(path).buffer();
    expect(ok.status).toBe(200);
    expect(ok.headers['x-content-type-options']).toBe('nosniff');
    expect((await request(app.getHttpServer()).get(path.replace(/signature=./, 'signature=z'))).status).toBe(404);
  });

  it('comentarios: participan estudiante y asesor, no otra estudiante ni Caja', async () => {
    const path = `thesis-works/${workId}/documents/${second.id}/comments`;
    expect((await call('post', path, 'advisor', { content: 'Revisa la página 12' })).status).toBe(201);
    expect((await call('get', path, 'ana')).body).toHaveLength(1);
    expect((await call('get', path, 'maria')).status).toBe(403);
    expect([403, 404]).toContain((await call('get', path, 'caja')).status);
  });

  it('"eliminar" archiva: deja de mostrarse y sigue en la base', async () => {
    const doc = (await upload('OTHER', 'ana')).body;
    expect((await call('delete', `thesis-works/${workId}/documents/${doc.id}`, 'ana')).status).toBe(200);
    expect((await call('get', `thesis-works/${workId}/documents`, 'ana')).body.items.some((d: any) => d.id === doc.id)).toBe(false);
    expect((await prisma.document.findUniqueOrThrow({ where: { id: doc.id } })).archivedAt).toBeTruthy();
  });

  it('repositorio: solo se descarga lo publicado, aprobado, público y autorizado; sin datos personales', async () => {
    const publish = (who: string) => call('patch', `thesis-works/${workId}/documents/${second.id}/visibility`, who, { isPublic: true });
    expect((await publish('ana')).status).toBe(403);
    expect((await publish('coord')).status).toBe(400); // aún sin aprobar ni autorizar

    await call('patch', `thesis-works/${workId}/documents/${second.id}/review`, 'advisor', { status: 'APPROVED' });
    await setStatus(ThesisStatus.APPROVED);
    await call('patch', `thesis-works/${workId}/publication-authorization`, 'ana', { authorized: true });
    expect((await call('get', `repository/${workId}/download`)).status).toBe(404);
    expect((await publish('coord')).status).toBe(200);
    expect((await call('patch', `thesis-works/${workId}/status`, 'coord', { status: 'PUBLISHED' })).status).toBe(200);

    expect((await call('get', `repository/${workId}/download`)).body.url).toContain('/files?');
    const list = (await call('get', 'repository?author=Ana%20Martínez')).body;
    expect(list.data.map((w: any) => w.id)).toEqual([workId]);
    expect(JSON.stringify(list)).not.toMatch(/matricula|fileUrl|fileKey|finalGrade|@estudiante/);
    expect((await call('get', 'repository?author=Nadie')).body.total).toBe(0);
  });
});

describe('Seguimiento', () => {
  it('línea de tiempo: el estudiante ve todo lo suyo; Caja no ve lo académico; otra estudiante, nada', async () => {
    const mine = (await call('get', `thesis-works/${workId}/timeline`, 'ana')).body;
    expect(mine.map((e: any) => e.kind)).toEqual(expect.arrayContaining(['status', 'document']));
    expect(mine.map((e: any) => e.at)).toEqual([...mine.map((e: any) => e.at)].sort().reverse());
    const caja = (await call('get', `thesis-works/${workId}/timeline`, 'caja')).body;
    expect(caja.some((e: any) => ['advance', 'meeting', 'document'].includes(e.kind))).toBe(false);
    expect((await call('get', `thesis-works/${workId}/timeline`, 'maria')).status).toBe(403);
  });

  it('agenda: cada quien ve sus fechas y se recuerda una sola vez por evento', async () => {
    const other = await prisma.thesisWork.findFirstOrThrow({ where: { student: { user: { email: 'maria.perez@estudiante.unphu.edu.do' } } } });
    const at = new Date(Date.now() + 24 * 3600_000);
    const meeting = await prisma.meeting.create({ data: { thesisWorkId: other.id, scheduledAt: at, location: 'Oficina 4' } });
    expect((await call('get', 'agenda', 'maria')).body.map((e: any) => e.id)).toContain(meeting.id);
    expect((await call('get', 'agenda', 'ana')).body.map((e: any) => e.id)).not.toContain(meeting.id);
    expect((await call('get', 'agenda', 'caja')).body).toEqual([]);

    const risk = app.get(RiskService);
    expect((await risk.runAlerts()).eventReminders).toBeGreaterThan(0);
    expect((await risk.runAlerts()).eventReminders).toBe(0);
  });

  it('bandeja de documentos: el asesor ve los suyos, Caja solo comprobantes y nadie lo ya revisado', async () => {
    await setStatus(ThesisStatus.IN_DEVELOPMENT);
    await prisma.payment.updateMany({ where: { thesisWorkId: workId }, data: { status: 'SUBMITTED' } });
    const receipt = (await upload('RECEIPT', 'ana')).body;
    const other = (await upload('OTHER', 'ana')).body;
    const ids = async (who: string) => (await call('get', 'documents/pending-review', who)).body.map((d: any) => d.id);
    expect(await ids('caja')).toContain(receipt.id);
    expect(await ids('caja')).not.toContain(other.id);
    expect(await ids('advisor')).toContain(other.id);
    expect(await ids('ana')).toEqual([]);
    await call('patch', `thesis-works/${workId}/documents/${receipt.id}/review`, 'caja', { status: 'APPROVED' });
    expect(await ids('caja')).not.toContain(receipt.id);
  });

  it('proceso: tiempos por etapa y carga, solo para Coordinación, Dirección y Administración', async () => {
    const res = await call('get', 'insights/process', 'coord');
    expect(res.status).toBe(200);
    expect(res.body.stages.length).toBeGreaterThan(0);
    expect(res.body.advisors[0]).toHaveProperty('pendingReviews');
    expect((await call('get', 'insights/process', 'advisor')).status).toBe(403);
  });

  it('lista: varios estados, orden, riesgo, sin asesor y límites', async () => {
    const q = async (query: string) => (await call('get', `thesis-works?${query}`, 'coord'));
    const many = (await q('status=PRESENTATION_SCHEDULED,ADVANCES_SUBMITTED&sort=title&order=asc')).body.data;
    expect(new Set(many.map((w: any) => w.status))).toEqual(new Set(['PRESENTATION_SCHEDULED', 'ADVANCES_SUBMITTED']));
    expect(many.map((w: any) => w.title)).toEqual([...many.map((w: any) => w.title)].sort((a, b) => a.localeCompare(b)));
    expect((await q('advisorId=none')).body.data.every((w: any) => !w.advisor)).toBe(true);
    expect((await q('risk=GREEN')).body.data.every((w: any) => w.risk.level === 'GREEN')).toBe(true);
    expect((await q('search=Ana%20Martínez')).body.data.map((w: any) => w.id)).toContain(workId);
    expect((await q('status=INVENTADO')).status).toBe(400);
    expect((await q('limit=100000')).status).toBe(400);
  });

  it('acciones en lote: cada trabajo valida lo suyo y se explica lo que no pasó', async () => {
    const works = await prisma.thesisWork.findMany({ where: { status: { not: 'PUBLISHED' } }, select: { id: true } });
    const res = await call('post', 'thesis-works/bulk/status', 'admin', { ids: [workId, ...works.map((w) => w.id)], status: 'PUBLISHED', notes: 'Publicación de fin de período' });
    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(0);
    expect(res.body.results.every((r: any) => r.message)).toBe(true);
    expect((await call('post', 'thesis-works/bulk/status', 'ana', { ids: [workId], status: 'APPROVED' })).status).toBe(403);
    expect((await call('post', 'thesis-works/bulk/reminder', 'coord', { ids: [workId], message: 'Entrega tu comprobante' })).body.sent).toBe(1);
  });

  it('auditoría: filtros y paginación válidos; valores raros dan 400, no 500', async () => {
    const res = await call('get', 'audit?entity=User&limit=5&page=1', 'admin');
    expect(res.status).toBe(200);
    expect(res.body.data.every((l: any) => l.entity.startsWith('User'))).toBe(true);
    expect((await call('get', 'audit?page=abc', 'admin')).status).toBe(400);
  });
});

describe('Editor', () => {
  it('reordena secciones, reenvía una devuelta sin cambios y protege lo ya revisado', async () => {
    const doc = await prisma.thesisDocument.findFirstOrThrow({ where: { thesisWorkId: workId } });
    const make = async (name: string) => (await call('post', `thesis-documents/${doc.id}/nodes`, 'ana', { name })).body.id;
    const [a, b] = [await make('Anexo A'), await make('Anexo B')];
    const items = [{ id: b, order: 900 }, { id: a, order: 910 }];
    expect((await call('patch', `thesis-documents/${doc.id}/nodes/reorder`, 'ana', { items })).status).toBe(200);
    expect((await prisma.documentNode.findUniqueOrThrow({ where: { id: a } })).order).toBe(910);
    expect((await call('patch', `thesis-documents/${doc.id}/nodes/reorder`, 'ana', { items: [{ id: 'x', order: 1 }] })).status).toBe(400);

    await prisma.documentNode.update({ where: { id: a }, data: { status: 'IN_PROGRESS' } });
    expect((await call('patch', `document-nodes/${a}/submit`, 'ana', {})).body.status).toBe('PENDING_REVIEW');
    expect((await call('patch', `document-nodes/${a}/return`, 'advisor', { notes: 'Falta la fuente' })).body.status).toBe('RETURNED');
    expect((await call('patch', `document-nodes/${a}/submit`, 'ana', {})).body.status).toBe('PENDING_REVIEW');
    expect((await call('delete', `document-nodes/${a}`, 'ana')).status).toBe(400);
    expect((await call('delete', `document-nodes/${b}`, 'ana')).status).toBe(200);
  });
});

describe('Usuarios y estudiantes por páginas', () => {
  it('recorre todas las cuentas sin repetir ninguna', async () => {
    const first = (await call('get', 'users?limit=5', 'admin')).body;
    const ids: string[] = first.data.map((u: any) => u.id);
    for (let page = 2; page <= first.totalPages; page++) {
      ids.push(...(await call('get', `users?limit=5&page=${page}`, 'admin')).body.data.map((u: any) => u.id));
    }
    expect(first.data).toHaveLength(5);
    expect(new Set(ids).size).toBe(first.total);
  });

  it('filtra estudiantes por elegibilidad', async () => {
    const [all, yes, no] = await Promise.all(['', '&eligible=true', '&eligible=false'].map(
      async (filter) => (await call('get', `students?limit=200${filter}`, 'coord')).body,
    ));
    expect(yes.data.every((s: any) => s.isEligible)).toBe(true);
    expect(yes.total + no.total).toBe(all.total);
  });

  it('rechaza páginas y tamaños fuera de rango', async () => {
    for (const query of ['page=0', 'limit=1000']) expect((await call('get', `users?${query}`, 'admin')).status).toBe(400);
  });
});
