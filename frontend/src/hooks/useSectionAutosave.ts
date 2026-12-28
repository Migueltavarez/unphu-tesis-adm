'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { blocksApi } from '@/lib/api';

export type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

interface Draft {
  content: Record<string, any>;
  wordCount: number;
}

const RETRY_MS = 10_000;

function saveErrorMessage(e: any) {
  if (e?.response?.status === 413) return 'La sección es demasiado grande para guardarse. Divídela en subsecciones.';
  if (!e?.response) return 'No hay conexión con el servidor. Tu texto sigue en esta página; no la cierres.';
  const m = e.response.status < 500 ? e.response.data?.message : undefined;
  return (Array.isArray(m) ? m[0] : m) ?? 'No se pudo guardar. Tu texto sigue en esta página; no la cierres.';
}

/**
 * Guardado de una sección sin perder lo que se escribe:
 * - un solo guardado a la vez; lo escrito mientras tanto se guarda al terminar;
 * - si falla, el texto queda pendiente y se reintenta;
 * - al salir de la página se guarda lo que falte.
 */
export function useSectionAutosave(nodeId: string, blockId?: string) {
  const qc = useQueryClient();
  const [state, setState] = useState<SaveState>('idle');
  const [error, setError] = useState('');

  const pending = useRef<Draft | null>(null);
  const running = useRef<Promise<boolean> | null>(null);
  const blockIdRef = useRef(blockId);
  const createFailed = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  if (blockId) blockIdRef.current = blockId;

  const save = useCallback(async ({ content, wordCount }: Draft) => {
    if (!blockIdRef.current && createFailed.current) {
      // El intento anterior pudo llegar al servidor aunque aquí fallara: no crear otro bloque.
      blockIdRef.current = (await blocksApi.list(nodeId))[0]?.id;
    }
    let saved: any;
    if (blockIdRef.current) {
      saved = await blocksApi.update(blockIdRef.current, { content, wordCount });
    } else {
      try {
        saved = await blocksApi.create(nodeId, { content, wordCount, type: 'PARAGRAPH' });
      } catch (e) {
        createFailed.current = true;
        throw e;
      }
      blockIdRef.current = saved.id;
    }
    // Una lectura en curso puede traer el texto anterior; se descarta.
    await qc.cancelQueries({ queryKey: ['document-node', nodeId] });
    qc.setQueryData(['document-node', nodeId], (node: any) =>
      node && { ...node, blocks: [{ ...node.blocks?.[0], ...saved }, ...(node.blocks ?? []).slice(1)] });
  }, [nodeId, qc]);

  /** Guarda todo lo pendiente. Devuelve false si algo quedó sin guardar. */
  const flush = useCallback((): Promise<boolean> => {
    if (running.current) return running.current;
    if (!pending.current) return Promise.resolve(true);
    if (retryTimer.current) clearTimeout(retryTimer.current);

    const run = (async () => {
      while (pending.current) {
        const draft = pending.current;
        pending.current = null;
        setState('saving');
        try {
          await save(draft);
        } catch (e: any) {
          pending.current ??= draft;
          const message = saveErrorMessage(e);
          setError(message);
          setState('error');
          if (!mounted.current) {
            toast.error(`Los últimos cambios no se guardaron. ${message}`);
          } else if (!e?.response || e.response.status >= 500) {
            retryTimer.current = setTimeout(() => flushRef.current(), RETRY_MS);
          }
          return false;
        }
      }
      setState('saved');
      return true;
    })().finally(() => {
      running.current = null;
      qc.invalidateQueries({ queryKey: ['document-node', nodeId] });
    });
    running.current = run;
    return run;
  }, [nodeId, qc, save]);

  const flushRef = useRef(flush);
  flushRef.current = flush;

  const change = useCallback((content: Record<string, any>, wordCount: number) => {
    pending.current = { content, wordCount };
    if (!running.current) setState((s) => (s === 'error' ? s : 'pending'));
  }, []);

  const hasUnsaved = useCallback(() => !!pending.current || !!running.current, []);

  useEffect(() => {
    mounted.current = true;
    const onHide = () => { if (document.visibilityState === 'hidden') flushRef.current(); };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!pending.current && !running.current) return;
      flushRef.current();
      e.preventDefault();
      e.returnValue = '';
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      mounted.current = false;
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (retryTimer.current) clearTimeout(retryTimer.current);
      flushRef.current();
    };
  }, []);

  return { state, error, change, flush, hasUnsaved };
}
