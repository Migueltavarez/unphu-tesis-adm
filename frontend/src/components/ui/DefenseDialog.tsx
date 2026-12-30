'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { presentationsApi, usersApi } from '@/lib/api';
import { apiErrorMessage, localToIso, toLocalInput } from '@/lib/utils';
import JuryPicker from './JuryPicker';
import Modal from './Modal';

interface Props {
  workId: string;
  /** Con una defensa ya programada, el diálogo la reagenda. */
  presentation?: any;
  invalidateKey: unknown[];
  onClose: () => void;
}

export default function DefenseDialog({ workId, presentation, invalidateKey, onClose }: Props) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    scheduledAt: presentation ? toLocalInput(presentation.scheduledAt) : '',
    location: presentation?.location ?? '',
    virtualLink: presentation?.virtualLink ?? '',
    juryUserIds: (presentation?.jurors ?? []).map((j: any) => j.userId) as string[],
  });
  const { data: jurors = [] } = useQuery({
    queryKey: ['jurado-users'],
    queryFn: async () => (await Promise.all(['JURADO', 'EVALUATOR'].map((role) => usersApi.list({ role, limit: 200 })))).flatMap((r) => r.data),
  });
  const save = useMutation({
    meta: { inlineError: true },
    mutationFn: () => {
      const data = {
        scheduledAt: localToIso(form.scheduledAt), location: form.location.trim() || undefined,
        virtualLink: form.virtualLink.trim() || undefined, juryUserIds: form.juryUserIds,
      };
      return presentation ? presentationsApi.reschedule(workId, data) : presentationsApi.schedule(workId, data);
    },
    onSuccess: () => {
      toast.success(presentation ? 'Defensa reagendada' : 'Defensa programada');
      queryClient.invalidateQueries({ queryKey: invalidateKey });
      queryClient.invalidateQueries({ queryKey: ['transitions', workId] });
      queryClient.invalidateQueries({ queryKey: ['timeline', workId] });
      onClose();
    },
  });
  const field = (key: 'scheduledAt' | 'location' | 'virtualLink') => ({
    id: `defense-${key}`, className: 'input', value: form[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }),
  });

  return (
    <Modal
      open onClose={onClose} title={presentation ? 'Reagendar defensa' : 'Programar defensa'} description="El estudiante, el asesor y el jurado recibirán el aviso."
      footer={<>
        <button onClick={onClose} className="btn-secondary text-sm">Cancelar</button>
        <button onClick={() => save.mutate()} disabled={!form.scheduledAt || !form.juryUserIds.length || save.isPending} className="btn-primary text-sm">{save.isPending ? 'Guardando…' : 'Guardar'}</button>
      </>}
    >
      <div className="space-y-4">
        <div><label className="label" htmlFor="defense-scheduledAt">Fecha y hora</label><input type="datetime-local" min={toLocalInput(new Date())} {...field('scheduledAt')} /></div>
        <div><label className="label" htmlFor="defense-location">Lugar</label><input placeholder="Ej.: Aula B-204" {...field('location')} /></div>
        <div><label className="label" htmlFor="defense-virtualLink">Enlace virtual (opcional)</label><input type="url" placeholder="https://" {...field('virtualLink')} /></div>
        <fieldset>
          <legend className="label">Jurado</legend>
          <JuryPicker users={jurors} selected={form.juryUserIds} onChange={(juryUserIds) => setForm({ ...form, juryUserIds })} />
        </fieldset>
        {save.isError && <p className="text-sm text-red-700" role="alert">{apiErrorMessage(save.error, 'No se pudo guardar la defensa')}</p>}
      </div>
    </Modal>
  );
}
