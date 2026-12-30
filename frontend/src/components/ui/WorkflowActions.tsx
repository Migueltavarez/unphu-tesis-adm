'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { AlertCircle } from 'lucide-react';
import { thesisApi } from '@/lib/api';
import { apiErrorMessage } from '@/lib/utils';
import { ThesisStatus, Transition } from '@/types';
import Modal from './Modal';

const MIN_REASON = 10;
const BUTTON = { primary: 'btn-primary', warning: 'btn-secondary', danger: 'btn-secondary !text-red-700 !border-red-200 hover:!bg-red-50' };

interface Props {
  workId: string;
  status: ThesisStatus;
  invalidateKey: unknown[];
  /** Pasos que la página atiende con su propio formulario. */
  onAction?: Partial<Record<ThesisStatus, () => void>>;
}

/**
 * Decisiones disponibles para quien mira el trabajo. Las opciones, los
 * requisitos y los permisos vienen del servidor: aquí no se repite ninguna regla.
 */
export default function WorkflowActions({ workId, status, invalidateKey, onAction }: Props) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Transition | null>(null);
  const [notes, setNotes] = useState('');
  const [showExceptional, setShowExceptional] = useState(false);
  const { data = [] } = useQuery<Transition[]>({
    queryKey: ['transitions', workId, status], queryFn: () => thesisApi.transitions(workId),
  });
  const close = () => { setSelected(null); setNotes(''); change.reset(); };
  const change = useMutation({
    meta: { inlineError: true },
    mutationFn: (t: Transition) => thesisApi.updateStatus(workId, t.to, notes.trim() || undefined),
    onSuccess: () => {
      toast.success('Trabajo actualizado');
      queryClient.invalidateQueries({ queryKey: invalidateKey });
      queryClient.invalidateQueries({ queryKey: ['timeline', workId] });
      queryClient.invalidateQueries({ queryKey: ['documents', workId] });
      close();
    },
  });

  const own = data.filter((t) => !t.exceptional);
  const others = data.filter((t) => t.exceptional);
  if (!data.length) return null;
  const blocked = own.filter((t) => t.tone === 'primary' && t.missing.length > 0);

  const button = (t: Transition) => (
    <button
      key={t.to} disabled={t.missing.length > 0} className={`${BUTTON[t.tone]} text-sm`}
      onClick={() => (onAction?.[t.to] ? onAction[t.to]!() : setSelected(t))}
    >
      {t.label}
    </button>
  );

  return (
    <section className="card p-5" aria-label="Decisiones">
      <h2 className="font-semibold text-gray-900">{own.length ? 'Tu decisión' : 'Le corresponde a otra persona'}</h2>
      {own.length > 0 && <div className="flex flex-wrap gap-2 mt-3">{own.map(button)}</div>}
      {blocked.map((t) => (
        <div key={t.to} className="mt-3 text-sm text-amber-900 bg-amber-50 rounded-lg px-3 py-2.5">
          <p className="font-medium flex items-center gap-1.5"><AlertCircle className="w-4 h-4" aria-hidden /> Para «{t.label}» falta:</p>
          <ul className="list-disc pl-9 mt-1 space-y-0.5">{t.missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      ))}
      {others.length > 0 && (
        <div className="mt-3">
          <button onClick={() => setShowExceptional(!showExceptional)} aria-expanded={showExceptional} className="text-sm text-gray-600 hover:text-gray-900 underline underline-offset-2">
            Intervenir en nombre de otro rol
          </button>
          {showExceptional && (
            <>
              <p className="text-xs text-gray-500 mt-2">Úsalo solo para destrabar el expediente. Queda registrado con tu nombre.</p>
              <div className="flex flex-wrap gap-2 mt-2">{others.map(button)}</div>
              {others.filter((t) => t.missing.length).map((t) => <p key={t.to} className="text-xs text-gray-500 mt-2">«{t.label}»: {t.missing.join('. ')}.</p>)}
            </>
          )}
        </div>
      )}

      {selected && (
        <Modal
          open onClose={close} title={selected.label}
          description={selected.tone === 'danger' ? 'El trabajo quedará cerrado y el estudiante recibirá el motivo.' : 'Se avisará a las personas involucradas.'}
          footer={<>
            <button onClick={close} className="btn-secondary text-sm">Cancelar</button>
            <button
              onClick={() => change.mutate(selected)}
              disabled={change.isPending || (selected.requiresReason && notes.trim().length < MIN_REASON)}
              className={`${selected.tone === 'danger' ? 'btn-danger' : 'btn-primary'} text-sm`}
            >
              {change.isPending ? 'Guardando…' : 'Confirmar'}
            </button>
          </>}
        >
          <label className="label" htmlFor="workflow-notes">{selected.requiresReason ? 'Motivo' : 'Nota (opcional)'}</label>
          <textarea id="workflow-notes" className="input" rows={4} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          {selected.requiresReason && <p className="text-xs text-gray-500 mt-1">El estudiante lo leerá. Mínimo {MIN_REASON} caracteres.</p>}
          {change.isError && <p className="text-sm text-red-700 mt-2" role="alert">{apiErrorMessage(change.error, 'No se pudo cambiar el estado')}</p>}
        </Modal>
      )}
    </section>
  );
}
