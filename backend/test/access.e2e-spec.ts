/**
 * Control de acceso al contenido de la tesis: solo quien participa en el
 * trabajo puede leerlo, comentarlo o modificarlo, por API y en la edición en vivo.
 */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { sign } from 'jsonwebtoken';
import * as request from 'supertest';
import * as WebSocket from 'ws';
import { AddressInfo } from 'net';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { ThesisAccessService } from '../src/common/access/thesis-access.service';
import { isReadOnlyMessage, startCollaborationServer } from '../src/collaboration/collaboration.server';

// Nunca enviar correos reales desde las pruebas.
jest.spyOn(NotificationsService.prototype, 'sendEmail').mockResolvedValue(undefined);

const TS = Date.now();
const OTHER_ADVISOR = `asesor.ajeno.${TS}@unphu.edu.do`;
const PW = 'TestPass@2024!';

let app: INestApplication;
let prisma: PrismaService;
let wss: WebSocket.Server;
let wsBase: string;
const tokens: Record<string, string> = {};
let workId: string;
let foreignWorkId: string;
let documentId: string;
let foreignDocumentId: string;
let nodeId: string;
let foreignNodeId: string;
let blockId: string;
let commentId: string;
let meetingId: string;

const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string, who: string, body?: any) => {
  const req = request(app.getHttpServer())[method](`/api/v1/${path}`).set('Authorization', `Bearer ${tokens[who]}`);
  return body === undefined ? req : req.send(body);
};

const DOC = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true } }));
  await app.init();
  prisma = app.get(PrismaService);

  await prisma.user.create({
    data: { email: OTHER_ADVISOR, password: await bcrypt.hash(PW, 4), role: UserRole.ADVISOR, firstName: 'Asesor', lastName: 'Ajeno', emailVerified: true },
  });

  const logins: Record<string, [string, string]> = {
    owner: ['ana.martinez@estudiante.unphu.edu.do', 'Estudiante@2024'],
    otherStudent: ['luis.santos@estudiante.unphu.edu.do', 'Estudiante@2024'],
    otherAdvisor: [OTHER_ADVISOR, PW],
    coordinator: ['coordinacion.tesis@unphu.edu.do', 'Coord@UNPHU2024'],
    director: ['director.academico@unphu.edu.do', 'Director@UNPHU2024'],
    cobros: ['cobros@unphu.edu.do', 'Cobros@UNPHU2024'],
  };
  await Promise.all(Object.entries(logins).map(async ([who, [email, password]]) => {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password });
    tokens[who] = res.body.accessToken;
  }));

  const workOf = (email: string) => prisma.thesisWork.findFirstOrThrow({
    where: { student: { user: { email } } },
    include: { advisor: { include: { user: true } } },
    orderBy: { createdAt: 'desc' },
  });
  const work = await workOf(logins.owner[0]);
  const foreign = await workOf(logins.otherStudent[0]);
  workId = work.id;
  foreignWorkId = foreign.id;
  // Token del asesor asignado, sin depender de quién lo sea en el seed.
  const advisor = work.advisor.user;
  tokens.advisor = sign({ sub: advisor.id, email: advisor.email, role: advisor.role }, process.env.JWT_SECRET, { expiresIn: '1h' });

  // Documentos propios de la prueba: el contenido del seed no se toca.
  const mkDoc = async (thesisWorkId: string) => prisma.thesisDocument.create({
    data: { thesisWorkId, docType: `E2E_${TS}`, title: 'Documento de prueba', nodes: { create: { name: 'Sección', nodeType: 'section' } } },
    include: { nodes: true },
  });
  const doc = await mkDoc(workId);
  const foreignDoc = await mkDoc(foreignWorkId);
  documentId = doc.id;
  nodeId = doc.nodes[0].id;
  foreignDocumentId = foreignDoc.id;
  foreignNodeId = foreignDoc.nodes[0].id;
  meetingId = (await prisma.meeting.create({ data: { thesisWorkId: workId, scheduledAt: new Date(), attendees: [] } })).id;

  wss = startCollaborationServer(0, { jwtSecret: process.env.JWT_SECRET, prisma, access: app.get(ThesisAccessService) });
  await new Promise<void>((resolve) => wss.once('listening', () => resolve()));
  wsBase = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}`;
}, 60000);

afterAll(async () => {
  try {
    wss?.clients.forEach((c) => c.terminate());
    await new Promise<void>((resolve) => (wss ? wss.close(() => resolve()) : resolve()));
    await prisma.meeting.deleteMany({ where: { id: meetingId } });
    await prisma.thesisDocument.deleteMany({ where: { id: { in: [documentId, foreignDocumentId].filter(Boolean) } } });
    await prisma.user.deleteMany({ where: { email: OTHER_ADVISOR } });
  } finally {
    await app.close();
  }
}, 30000);

describe('Editor de tesis por API', () => {
  it('A1 – la dueña crea y edita un bloque', async () => {
    const created = await call('post', `document-nodes/${nodeId}/blocks`, 'owner', { content: DOC('original') });
    expect(created.status).toBe(201);
    blockId = created.body.id;
    expect((await call('patch', `blocks/${blockId}`, 'owner', { content: DOC('v2') })).status).toBe(200);
  });

  it('A2 – otra estudiante, un asesor no asignado y Cobros no leen el contenido', async () => {
    for (const who of ['otherStudent', 'otherAdvisor', 'cobros']) {
      for (const path of [
        `blocks/${blockId}`, `blocks/${blockId}/versions`,
        `document-nodes/${nodeId}`, `document-nodes/${nodeId}/blocks`, `document-nodes/${nodeId}/versions`,
        `thesis-documents/${documentId}/nodes`,
        `thesis-works/${workId}/document`, `thesis-works/${workId}/document/list`, `thesis-works/${workId}/document/stats`,
      ]) {
        const res = await call('get', path, who);
        expect({ who, path, status: res.status }).toEqual({ who, path, status: 403 });
      }
    }
  });

  it('A3 – otra estudiante no modifica nada', async () => {
    const attempts: [any, string, any][] = [
      ['patch', `blocks/${blockId}`, { content: DOC('intruso') }],
      ['delete', `blocks/${blockId}`, undefined],
      ['post', `blocks/${blockId}/versions`, {}],
      ['patch', `blocks/${blockId}/restore/1`, {}],
      ['post', `document-nodes/${nodeId}/blocks`, { content: DOC('intruso') }],
      ['patch', `document-nodes/${nodeId}`, { name: 'Intruso' }],
      ['patch', `document-nodes/${nodeId}/move`, { order: 1 }],
      ['delete', `document-nodes/${nodeId}`, undefined],
      ['patch', `document-nodes/${nodeId}/submit`, {}],
      ['post', `document-nodes/${nodeId}/comments`, { content: 'Intruso' }],
      ['post', `document-nodes/${nodeId}/versions`, {}],
      ['post', `document-nodes/${nodeId}/ai/suggest`, {}],
      ['post', `thesis-documents/${documentId}/nodes`, { name: 'Intruso' }],
    ];
    for (const [method, path, body] of attempts) {
      const res = await call(method, path, 'otherStudent', body);
      expect({ method, path, status: res.status }).toEqual({ method, path, status: 403 });
    }
    const block = await prisma.block.findUniqueOrThrow({ where: { id: blockId } });
    expect(block.content).toEqual(DOC('v2'));
    expect(block.isDeleted).toBe(false);
  });

  it('A4 – el asesor asignado lee, comenta y revisa, pero no reescribe', async () => {
    expect((await call('get', `blocks/${blockId}`, 'advisor')).status).toBe(200);
    const comment = await call('post', `document-nodes/${nodeId}/comments`, 'advisor', { content: 'Falta la fuente' });
    expect(comment.status).toBe(201);
    commentId = comment.body.id;
    expect((await call('patch', `blocks/${blockId}`, 'advisor', { content: DOC('asesor') })).status).toBe(403);
    expect((await call('patch', `document-nodes/${nodeId}/submit`, 'owner', {})).status).toBe(200);
    expect((await call('patch', `document-nodes/${nodeId}/approve`, 'otherAdvisor', {})).status).toBe(403);
    expect((await call('patch', `document-nodes/${nodeId}/return`, 'advisor', { notes: 'Revisar' })).status).toBe(200);
  });

  it('A5 – solo quien participa resuelve un comentario, y las respuestas no cruzan de tesis', async () => {
    expect((await call('patch', `document-nodes/comments/${commentId}/resolve`, 'otherStudent', {})).status).toBe(403);
    expect((await call('post', `document-nodes/${foreignNodeId}/comments`, 'otherStudent', { content: 'x', parentId: commentId })).status).toBe(400);
    expect((await call('patch', `document-nodes/comments/${commentId}/resolve`, 'owner', {})).status).toBe(200);
  });

  it('A6 – una sección no se puede mover a la tesis de otra persona', async () => {
    const res = await call('patch', `document-nodes/${nodeId}/move`, 'owner', { parentId: foreignNodeId, order: 1 });
    expect(res.status).toBe(400);
  });

  it('A7 – Dirección lee sin escribir; Coordinación puede ambas', async () => {
    expect((await call('get', `blocks/${blockId}`, 'director')).status).toBe(200);
    expect((await call('patch', `blocks/${blockId}`, 'director', { content: DOC('x') })).status).toBe(403);
    expect((await call('patch', `blocks/${blockId}`, 'coordinator', { content: DOC('v2') })).status).toBe(200);
  });
});

describe('Expediente del trabajo', () => {
  it('B1 – otra estudiante y un asesor no asignado no ven pago, presentación, notas ni reuniones', async () => {
    for (const who of ['otherStudent', 'otherAdvisor']) {
      for (const path of ['payment', 'presentation', 'presentation/grades', 'meetings']) {
        const res = await call('get', `thesis-works/${workId}/${path}`, who);
        expect({ who, path, status: res.status }).toEqual({ who, path, status: 403 });
      }
    }
    expect((await call('get', `thesis-works/${workId}/payment`, 'cobros')).status).toBe(200);
    expect((await call('get', `thesis-works/${workId}/meetings`, 'owner')).status).toBe(200);
  });

  it('B2 – un asesor no asignado no programa, completa ni cancela reuniones', async () => {
    expect((await call('post', `thesis-works/${workId}/meetings`, 'otherAdvisor', { scheduledAt: new Date().toISOString() })).status).toBe(403);
    expect((await call('patch', `meetings/${meetingId}/complete`, 'otherAdvisor', {})).status).toBe(403);
    expect((await call('delete', `meetings/${meetingId}`, 'otherAdvisor')).status).toBe(403);
    expect((await call('patch', `meetings/${meetingId}/complete`, 'advisor', {})).status).toBe(200);
  });

  it('B3 – Cobros no cambia los datos del trabajo', async () => {
    const res = await call('patch', `thesis-works/${workId}`, 'cobros', { abstract: 'Texto cambiado por alguien ajeno al trabajo' });
    expect(res.status).toBe(403);
  });
});

describe('Edición en vivo', () => {
  /** Devuelve el socket abierto o el código HTTP con el que se rechazó. */
  const connect = (protocols: string[], room = `block-${blockId}`) =>
    new Promise<WebSocket | number>((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/${room}`, protocols);
      ws.once('open', () => resolve(ws));
      ws.once('unexpected-response', (_req, res) => { res.resume(); resolve(res.statusCode); });
      ws.once('error', reject);
    });
  const as = (who: string, room?: string) => connect(['unphu-collab', tokens[who]], room);
  const next = (ws: WebSocket) => new Promise<Buffer>((resolve) => ws.once('message', (d: Buffer) => resolve(d)));

  it('C1 – sin token, con token inválido o vencido → 401', async () => {
    const owner = await prisma.user.findFirstOrThrow({ where: { email: 'ana.martinez@estudiante.unphu.edu.do' } });
    expect(await connect([])).toBe(401);
    expect(await connect(['unphu-collab'])).toBe(401);
    expect(await connect(['unphu-collab', 'no.es.valido'])).toBe(401);
    expect(await connect(['unphu-collab', sign({ sub: owner.id }, 'otro-secreto')])).toBe(401);
    expect(await connect(['unphu-collab', sign({ sub: owner.id }, process.env.JWT_SECRET, { expiresIn: -10 })])).toBe(401);
  });

  it('C2 – sin permiso sobre el trabajo o sala inexistente → 403', async () => {
    expect(await as('otherStudent')).toBe(403);
    expect(await as('otherAdvisor')).toBe(403);
    expect(await as('cobros')).toBe(403);
    expect(await as('owner', 'cualquier-sala')).toBe(403);
    expect(await as('owner', 'block-00000000-0000-0000-0000-000000000000')).toBe(403);
  });

  it('C3 – la dueña y el asesor se conectan; lo que escribe el asesor no se reenvía', async () => {
    const owner = (await as('owner')) as WebSocket;
    const advisor = (await as('advisor', `ws/block-${blockId}`)) as WebSocket; // ruta detrás de Nginx
    expect(owner.protocol).toBe('unphu-collab');

    const received = next(advisor);
    owner.send(Buffer.from([0, 2, 42]));
    expect([...(await received)]).toEqual([0, 2, 42]);

    // Contenido (0,2) y (0,1), y un tipo 0 codificado en dos bytes: descartados.
    const toOwner = next(owner);
    advisor.send(Buffer.from([0, 2, 7]));
    advisor.send(Buffer.from([0, 1, 7]));
    advisor.send(Buffer.from([0x80, 0, 2, 7]));
    advisor.send(Buffer.from([1, 9])); // presencia: sí pasa
    expect([...(await toOwner)]).toEqual([1, 9]);
    owner.close();
    advisor.close();
  });

  it('C4 – clasificación de mensajes de solo lectura', () => {
    expect(isReadOnlyMessage(Buffer.from([0, 0]))).toBe(true);
    expect(isReadOnlyMessage(Buffer.from([3]))).toBe(true);
    expect(isReadOnlyMessage(Buffer.from([0, 2]))).toBe(false);
    expect(isReadOnlyMessage(Buffer.from([]))).toBe(false);
  });
});
