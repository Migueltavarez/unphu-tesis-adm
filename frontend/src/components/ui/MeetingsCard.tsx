'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar } from 'lucide-react';
import toast from 'react-hot-toast';
import { meetingsApi } from '@/lib/api';
import { apiErrorMessage, availabilityText, cn, formatDateTime, localToIso, toLocalInput } from '@/lib/utils';
import { AvailabilitySlot, Meeting } from '@/types';
import { useAuthStore } from '@/store/auth.store';
import Modal from './Modal';

const STATE: Record<Meeting['status'], [string, string]> = {
  REQUESTED: ['Por responder', 'bg-amber-100 text-amber-800'],
  CONFIRMED: ['Confirmada', 'bg-blue-100 text-blue-700'],
  DECLINED: ['No aceptada', 'bg-gray-100 text-gray-600'],
  CANCELLED: ['Cancelada', 'bg-gray-100 text-gray-600'],
};
const RECENT = 4;

type Action = { kind: 'create' } | { kind: 'accept' | 'decline' | 'cancel'; meeting: Meeting };

interface Props {
  workId: string;
  /** Sin asesor, el estudiante todavía no puede pedir reuniones. */
  advisor?: { availability?: AvailabilitySlot[] } | null;
}

/** Reuniones de un trabajo: el estudiante las pide y el asesor o la institución responde. */
export default function MeetingsCard({ workId, advisor }: Props) {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [action, setAction] = useState<Action | null>(null);
  const [showAll, setShowAll] = useState(false);
  const isStudent = user?.role === 'STUDENT';

  const { data: meetings = [] } = useQuery<Meeting[]>({
    queryKey: ['meetings', workId],
    queryFn: () => meetingsApi.list(workId),
  });
  const refresh = () => {
    for (const key of ['meetings', 'agenda', 'timeline']) queryClient.invalidateQueries({ queryKey: [key] });
  };
  const complete = useMutation({ mutationFn: (id: string) => meetingsApi.complete(id), onSuccess: refresh });

  const open = meetings.filter((m) => !m.completed && ['REQUESTED', 'CONFIRMED'].includes(m.status)).reverse();
  const closed = meetings.filter((m) => !open.includes(m));
  const visible = [...open, ...(showAll ? closed : closed.slice(0, Math.max(0, RECENT - open.length)))];
  const schedule = availabilityText(advisor?.availability);

  return (
    <section className="card overflow-hidden" aria-label="Reuniones">
      <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between gap-2">
        <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-2">
          <Calendar className="w-4 h-4 text-unphu-600" aria-hidden /> Reuniones
        </h3>
        {(!isStudent || advisor) && (
          <button onClick={() => setAction({ kind: 'create' })} className="text-sm font-medium text-unphu-700 hover:underline">
            {isStudent ? 'Pedir reunión' : 'Programar'}
          </button>
        )}
      </div>

      {isStudent && schedule && (
        <p className="px-5 py-2.5 text-xs text-gray-600 bg-gray-50 border-b border-gray-100">Tu asesor atiende: {schedule}</p>
      )}

      {visible.length === 0 ? (
        <p className="text-sm text-gray-500 text-center py-6 px-5">
          {isStudent && !advisor ? 'Podrás pedir reuniones cuando tengas asesor asignado.' : 'No hay reuniones.'}
        </p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {visible.map((m) => {
            const [label, color] = m.completed ? ['Realizada', 'bg-green-100 text-green-700'] : STATE[m.status];
            const pending = m.status === 'REQUESTED';
            const confirmed = m.status === 'CONFIRMED' && !m.completed;
            return (
              <li key={m.id} className="px-5 py-3 space-y-1.5 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium text-gray-900">{formatDateTime(m.scheduledAt)}</p>
                  <span className={cn('badge flex-shrink-0', color)}>{label}</span>
                </div>
                {m.agenda && <p className="text-gray-700 break-words">{m.agenda}</p>}
                {m.location && <p className="text-gray-500">{m.location}</p>}
                {confirmed && m.virtualLink && /^https?:\/\//.test(m.virtualLink) && (
                  <a href={m.virtualLink} target="_blank" rel="noopener noreferrer" className="text-unphu-700 hover:underline">Abrir enlace</a>
                )}
                {m.reply && <p className="text-gray-500 break-words">Respuesta: {m.reply}</p>}
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium empty:hidden">
                  {pending && !isStudent && (
                    <>
                      <button onClick={() => setAction({ kind: 'accept', meeting: m })} className="text-unphu-700 hover:underline">Aceptar</button>
                      <button onClick={() => setAction({ kind: 'decline', meeting: m })} className="text-red-600 hover:underline">No aceptar</button>
                    </>
                  )}
                  {confirmed && !isStudent && new Date(m.scheduledAt) <= new Date() && (
                    <button onClick={() => complete.mutate(m.id)} disabled={complete.isPending} className="text-unphu-700 hover:underline">Marcar realizada</button>
                  )}
                  {((pending && isStudent) || confirmed) && (
                    <button onClick={() => setAction({ kind: 'cancel', meeting: m })} className="text-red-600 hover:underline">
                      {pending ? 'Retirar solicitud' : 'Cancelar reunión'}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!showAll && open.length + closed.length > visible.length && (
        <button onClick={() => setShowAll(true)} className="w-full py-2.5 text-sm text-unphu-700 hover:bg-gray-50 border-t border-gray-100">Ver anteriores</button>
      )}

      {action && (
        <MeetingDialog workId={workId} action={action} isStudent={isStudent} schedule={schedule} onClose={() => setAction(null)} onDone={refresh} />
      )}
    </section>
  );
}

const COPY = {
  create: { title: 'Programar reunión', submit: 'Programar', done: 'Reunión programada' },
  request: { title: 'Pedir reunión', submit: 'Enviar solicitud', done: 'Solicitud enviada a tu asesor' },
  accept: { title: 'Aceptar reunión', submit: 'Aceptar', done: 'Reunión confirmada' },
  decline: { title: 'No aceptar la reunión', submit: 'Enviar respuesta', done: 'Respuesta enviada' },
  cancel: { title: 'Cancelar reunión', submit: 'Sí, cancelar', done: 'Reunión cancelada' },
  withdraw: { title: 'Retirar solicitud', submit: 'Retirar', done: 'Solicitud retirada' },
};

function MeetingDialog({ workId, action, isStudent, schedule, onClose, onDone }: {
  workId: string; action: Action; isStudent: boolean; schedule: string; onClose: () => void; onDone: () => void;
}) {
  const meeting = action.kind === 'create' ? null : action.meeting;
  const withdrawing = action.kind === 'cancel' && meeting!.status === 'REQUESTED';
  const copy = COPY[withdrawing ? 'withdraw' : action.kind === 'create' && isStudent ? 'request' : action.kind];
  const editsDate = action.kind === 'create' || action.kind === 'accept';
  const [form, setForm] = useState({
    scheduledAt: meeting ? toLocalInput(meeting.scheduledAt) : '',
    location: meeting?.location ?? '', virtualLink: meeting?.virtualLink ?? '', agenda: '', reply: '',
  });
  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [field]: e.target.value }));

  const save = useMutation({
    meta: { inlineError: true },
    mutationFn: () => {
      if (action.kind === 'cancel') return meetingsApi.cancel(meeting!.id, form.reply);
      if (action.kind === 'decline') return meetingsApi.respond(meeting!.id, { accept: false, reply: form.reply });
      const when = { scheduledAt: localToIso(form.scheduledAt), location: form.location, virtualLink: form.virtualLink };
      return action.kind === 'accept'
        ? meetingsApi.respond(meeting!.id, { accept: true, ...when })
        : meetingsApi.create(workId, { ...when, agenda: form.agenda });
    },
    onSuccess: () => { toast.success(copy.done); onDone(); onClose(); },
  });

  return (
    <Modal
      open onClose={onClose} title={copy.title}
      footer={<>
        <button type="button" onClick={onClose} className="btn-secondary text-sm">Volver</button>
        <button type="submit" form="meeting-form" disabled={save.isPending} className="btn-primary text-sm">{copy.submit}</button>
      </>}
    >
      <form id="meeting-form" className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {editsDate && (
          <>
            <div>
              <label htmlFor="meeting-date" className="label">Fecha y hora</label>
              <input id="meeting-date" type="datetime-local" required className="input" value={form.scheduledAt} min={toLocalInput(new Date())} onChange={set('scheduledAt')} />
              {isStudent && schedule && <p className="text-xs text-gray-500 mt-1">Tu asesor atiende: {schedule}</p>}
              {action.kind === 'accept' && <p className="text-xs text-gray-500 mt-1">Puedes cambiarla: el estudiante recibirá la fecha final.</p>}
            </div>
            {!isStudent && (
              <div>
                <label htmlFor="meeting-place" className="label">Lugar (opcional)</label>
                <input id="meeting-place" className="input" maxLength={200} value={form.location} onChange={set('location')} />
              </div>
            )}
            {!isStudent && (
              <div>
                <label htmlFor="meeting-link" className="label">Enlace (opcional)</label>
                <input id="meeting-link" type="url" className="input" placeholder="https://" value={form.virtualLink} onChange={set('virtualLink')} />
              </div>
            )}
          </>
        )}
        {action.kind === 'create' && (
          <div>
            <label htmlFor="meeting-agenda" className="label">{isStudent ? '¿Qué quieres tratar?' : 'Temas (opcional)'}</label>
            <textarea id="meeting-agenda" rows={3} className="input" maxLength={1000} required={isStudent} value={form.agenda} onChange={set('agenda')} />
          </div>
        )}
        {!editsDate && (
          <>
            <p className="text-sm text-gray-700">{formatDateTime(meeting!.scheduledAt)}</p>
            {!withdrawing && (
              <div>
                <label htmlFor="meeting-reply" className="label">
                  {action.kind === 'decline' ? 'Motivo u otra fecha que te convenga' : 'Motivo (opcional)'}
                </label>
                <textarea id="meeting-reply" rows={3} className="input" maxLength={500} required={action.kind === 'decline'} value={form.reply} onChange={set('reply')} />
              </div>
            )}
          </>
        )}
        {save.isError && <p role="alert" className="text-sm text-red-600">{apiErrorMessage(save.error, 'No se pudo guardar')}</p>}
      </form>
    </Modal>
  );
}
