import { ConfigService } from '@nestjs/config';
import { AiService } from './ai.service';
import { PrismaService } from '../prisma/prisma.service';

const delta = (text: string) => ({ type: 'content_block_delta', delta: { type: 'text_delta', text } });

/** Asistente con un proveedor simulado y una respuesta HTTP que solo anota lo que recibe. */
function setup(chunks: () => AsyncGenerator<unknown>) {
  const prisma = { documentNode: { findFirst: async () => ({ name: 'Introducción', blocks: [] }) } };
  const service = new AiService(prisma as unknown as PrismaService, new ConfigService({ ANTHROPIC_API_KEY: 'prueba' }));
  const abort = jest.fn();
  const stream = jest.fn(() => ({ [Symbol.asyncIterator]: chunks, abort }));
  Object.assign(service, { client: { messages: { stream } }, logger: { error: jest.fn() } });

  const sent: string[] = [];
  const listeners: Record<string, () => void> = {};
  const res = {
    destroyed: false,
    setHeader: jest.fn(), flushHeaders: jest.fn(), end: jest.fn(),
    write: (data: string) => sent.push(data),
    on: (event: string, listener: () => void) => { listeners[event] = listener; },
  };
  const run = (action = 'suggest') => service.streamNodeAi('n1', action as any, 'u1', res as any);
  return { run, sent, listeners, res, abort, stream };
}

describe('AiService', () => {
  it('envía el texto por partes y cierra con [DONE]', async () => {
    const t = setup(async function* () { yield delta('Hola '); yield delta('Ana'); });
    await t.run();
    expect(t.sent).toEqual(['data: {"text":"Hola "}\n\n', 'data: {"text":"Ana"}\n\n', 'data: [DONE]\n\n']);
    expect(t.res.end).toHaveBeenCalled();
  });

  it('si el proveedor falla, lo dice en vez de terminar en silencio', async () => {
    const t = setup(async function* () { yield delta('Hola'); throw new Error('529 Overloaded'); });
    await t.run();
    expect(JSON.parse(t.sent[1].slice(6)).error).toContain('no pudo responder');
    expect(t.sent).toHaveLength(2);
    expect(t.res.end).toHaveBeenCalled();
  });

  it('si la persona cierra la página, deja de generar', async () => {
    const t = setup(async function* () { yield delta('Hola'); });
    await t.run();
    t.listeners.close();
    expect(t.abort).toHaveBeenCalled();
  });

  it('rechaza acciones desconocidas sin llamar al proveedor', async () => {
    const t = setup(async function* () { yield delta(''); });
    await expect(t.run('constructor')).rejects.toThrow('no reconocida');
    expect(t.stream).not.toHaveBeenCalled();
  });
});
