import * as WebSocket from 'ws';
import { IncomingMessage } from 'http';
import { verify } from 'jsonwebtoken';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ThesisAccessService } from '../common/access/thesis-access.service';

const logger = new Logger('CollaborationServer');

/** Subprotocolo: el cliente envía ['unphu-collab', <accessToken>]. El token no va en la URL para que no quede en los logs. */
export const COLLAB_PROTOCOL = 'unphu-collab';
const MAX_MESSAGE_BYTES = 5 * 1024 * 1024;
const ROOM_PATTERN = /(?:^|\/)block-([0-9a-f-]{36})$/i;

export interface CollaborationDeps {
  jwtSecret: string;
  prisma: PrismaService;
  access: ThesisAccessService;
}

type Session = { userId: string; room: string; canWrite: boolean };

/**
 * Protocolo de y-websocket: el primer byte es el tipo (0 sync, 1 presencia,
 * 3 consulta de presencia) y, en sync, el segundo distingue la consulta (0)
 * de los mensajes que llevan contenido (1 y 2). Quien solo lee no puede
 * enviar contenido; lo desconocido se descarta.
 */
export function isReadOnlyMessage(data: Buffer): boolean {
  return data[0] === 1 || data[0] === 3 || (data[0] === 0 && data[1] === 0);
}

async function authorize(req: IncomingMessage, deps: CollaborationDeps): Promise<Session | 401 | 403> {
  const [protocol, token] = String(req.headers['sec-websocket-protocol'] ?? '').split(',').map((p) => p.trim());
  if (protocol !== COLLAB_PROTOCOL || !token || !deps.jwtSecret) return 401;

  let userId: string;
  let version = 0;
  try {
    const payload = verify(token, deps.jwtSecret) as { sub?: string; v?: number };
    userId = payload.sub;
    version = payload.v ?? 0;
  } catch {
    return 401;
  }
  if (!userId) return 401;

  const user = await deps.prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isActive: true, tokenVersion: true },
  });
  if (!user?.isActive || user.tokenVersion !== version) return 401;

  const blockId = ROOM_PATTERN.exec((req.url ?? '').split('?')[0])?.[1];
  if (!blockId) return 403;
  const permissions = await deps.access.blockPermissions(blockId, user);
  if (!permissions) return 403;
  return { userId, room: blockId.toLowerCase(), canWrite: permissions.canWrite };
}

export function startCollaborationServer(port: number, deps: CollaborationDeps) {
  const rooms = new Map<string, Set<WebSocket>>();
  const sessions = new WeakMap<IncomingMessage, Session>();

  const wss = new WebSocket.Server({
    port,
    maxPayload: MAX_MESSAGE_BYTES,
    handleProtocols: () => COLLAB_PROTOCOL,
    verifyClient: ({ req }, done) => {
      authorize(req, deps)
        .then((result) => {
          if (typeof result === 'number') return done(false, result);
          sessions.set(req, result);
          done(true);
        })
        .catch((err) => {
          logger.error(`No se pudo autorizar la conexión: ${err.message}`);
          done(false, 500);
        });
    },
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const { userId, room: roomName, canWrite } = sessions.get(req);
    const room = rooms.get(roomName) ?? new Set<WebSocket>();
    rooms.set(roomName, room);
    room.add(ws);
    logger.log(`Usuario ${userId} entró al bloque ${roomName} (${room.size} conectados)`);

    ws.on('message', (data: Buffer) => {
      if (!canWrite && !isReadOnlyMessage(data)) return;
      room.forEach((client) => {
        if (client !== ws && client.readyState === WebSocket.OPEN) client.send(data);
      });
    });

    ws.on('close', () => {
      room.delete(ws);
      if (room.size === 0 && rooms.get(roomName) === room) rooms.delete(roomName);
    });

    ws.on('error', (err) => logger.error(`Error en el bloque ${roomName}: ${err.message}`));
  });

  wss.on('listening', () => logger.log(`Edición en vivo escuchando en el puerto ${port}`));
  wss.on('error', (err) => logger.error(`Error del servidor de edición en vivo: ${err.message}`));

  return wss;
}
