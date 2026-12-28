'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import Link from 'next/link';
import { thesisApi } from '@/lib/api';
import { apiErrorMessage, formatDate } from '@/lib/utils';
import { Transition } from '@/types';
import Modal from './Modal';

const REFRESH = [['student-profile'], ['transitions'], ['timeline'], ['documents']];

/** Lo que el estudiante decide en su propio trabajo: enviar el anteproyecto y autorizar la publicación. */
export default function StudentStageCard({ work }: { work: any }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const draft = work.status === 'DRAFT_IN_PROGRESS';
  const approved = work.status === 'APPROVED';
  const authorized: string | null = work.publicationAuthorizedAt;
  const refresh = () => REFRESH.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));

  const { data: transitions } = useQuery<Transition[]>({
    queryKey: ['transitions', work.id, work.status], queryFn: () => thesisApi.transitions(work.id), enabled: draft, staleTime: 0,
  });
  const missing = transitions?.find((t) => t.to === 'DRAFT_UNDER_REVIEW')?.missing ?? [];
  const close = () => { setOpen(false); setNotes(''); };
  const submit = useMutation({
    meta: { inlineError: true },
    mutationFn: () => thesisApi.submitDraft(work.id, notes.trim() || undefined),
    onSuccess: () => { toast.success('Anteproyecto enviado a Dirección'); refresh(); close(); },
  });
  const authorize = useMutation({
    meta: { inlineError: true },
    mutationFn: (value: boolean) => thesisApi.authorizePublication(work.id, value),
    onSuccess: (_, value) => { toast.success(value ? 'Publicación autorizada' : 'Autorización retirada'); refresh(); close(); },
  });

  if (draft) {
    return (
      <section className="card p-5" aria-label="Enviar anteproyecto">
        <h2 className="font-semibold text-gray-900">Enviar el anteproyecto</h2>
        {missing.length > 0 ? (
          <p className="text-sm text-gray-600 mt-1">
            Primero súbelo en Documentos o <Link href="/dashboard/student/document" className="text-unphu-700 hover:underline">redáctalo en el editor</Link>.
          </p>
        ) : <p className="text-sm text-gray-600 mt-1">Ya puedes enviarlo. Dirección lo revisa y te responde por aquí.</p>}
        <button onClick={() => setOpen(true)} disabled={!transitions || missing.length > 0} className="btn-primary text-sm mt-3">Enviar a revisión</button>
        {open && (
          <Modal
            open onClose={close} title="Enviar el anteproyecto a revisión" description="Mientras Dirección lo revisa no podrás enviar otra versión."
            footer={<>
              <button onClick={close} className="btn-secondary text-sm">Cancelar</button>
              <button onClick={() => submit.mutate()} disabled={submit.isPending} className="btn-primary text-sm">{submit.isPending ? 'Enviando…' : 'Enviar'}</button>
            </>}
          >
            <label className="label" htmlFor="draft-notes">Mensaje para Dirección (opcional)</label>
            <textarea id="draft-notes" className="input" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            {submit.isError && <p className="text-sm text-red-700 mt-2" role="alert">{apiErrorMessage(submit.error, 'No se pudo enviar')}</p>}
          </Modal>
        )}
      </section>
    );
  }

  if (approved) {
    return (
      <section className="card p-5" aria-label="Autorizar publicación">
        <h2 className="font-semibold text-gray-900">Publicación en el repositorio</h2>
        <p className="text-sm text-gray-600 mt-1">
          {authorized ? `Autorizaste la publicación el ${formatDate(authorized)}. Coordinación hará la publicación.`
            : 'Tu trabajo solo se publica si lo autorizas. Se mostrarán el título, el resumen, tu nombre y el de tu asesor.'}
        </p>
        <button onClick={() => setOpen(true)} className={`${authorized ? 'btn-secondary' : 'btn-primary'} text-sm mt-3`}>
          {authorized ? 'Retirar autorización' : 'Autorizar publicación'}
        </button>
        {open && (
          <Modal
            open onClose={close} title={authorized ? 'Retirar la autorización' : 'Autorizar la publicación'}
            description={authorized ? 'Coordinación no podrá publicar el trabajo hasta que lo autorices de nuevo.' : 'Cualquier persona podrá consultar la ficha del trabajo. Coordinación decide si el PDF también se puede descargar.'}
            footer={<>
              <button onClick={close} className="btn-secondary text-sm">Cancelar</button>
              <button onClick={() => authorize.mutate(!authorized)} disabled={authorize.isPending} className="btn-primary text-sm">{authorized ? 'Retirar' : 'Autorizar'}</button>
            </>}
          >
            {authorize.isError ? <p className="text-sm text-red-700" role="alert">{apiErrorMessage(authorize.error, 'No se pudo guardar')}</p>
              : <p className="text-sm text-gray-600">Puedes cambiar esta decisión mientras el trabajo no esté publicado.</p>}
          </Modal>
        )}
      </section>
    );
  }
  return null;
}
