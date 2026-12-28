'use client';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { thesisApi } from '@/lib/api';
import { apiErrorMessage } from '@/lib/utils';
import Modal from './Modal';

interface Props { work: { id: string; abstract?: string | null; keywords?: string[] }; editable?: boolean; invalidateKey: unknown[] }

/** Resumen y palabras clave: lo que se publica en el repositorio junto al título. */
export default function AbstractCard({ work, editable, invalidateKey }: Props) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<{ abstract: string; keywords: string } | null>(null);
  const save = useMutation({
    meta: { inlineError: true },
    mutationFn: () => thesisApi.update(work.id, {
      abstract: form!.abstract.trim(), keywords: form!.keywords.split(',').map((k) => k.trim()).filter(Boolean),
    }),
    onSuccess: () => {
      toast.success('Resumen guardado');
      queryClient.invalidateQueries({ queryKey: invalidateKey });
      queryClient.invalidateQueries({ queryKey: ['transitions', work.id] });
      setForm(null);
    },
  });
  if (!work.abstract && !editable) return null;

  return (
    <section className="card p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold text-gray-900">Resumen</h2>
        {editable && (
          <button onClick={() => setForm({ abstract: work.abstract ?? '', keywords: (work.keywords ?? []).join(', ') })} className="text-sm text-unphu-700 hover:underline">
            {work.abstract ? 'Editar' : 'Añadir'}
          </button>
        )}
      </div>
      <p className="text-sm text-gray-700 mt-2 whitespace-pre-line max-w-prose">{work.abstract || 'Todavía no hay resumen. Hace falta para publicar el trabajo.'}</p>
      {!!work.keywords?.length && (
        <div className="flex flex-wrap gap-2 mt-3">{work.keywords.map((k) => <span key={k} className="badge bg-unphu-50 text-unphu-700">{k}</span>)}</div>
      )}
      {form && (
        <Modal
          open onClose={() => setForm(null)} title="Resumen y palabras clave" description="Se muestran en el repositorio cuando el trabajo se publica."
          footer={<>
            <button onClick={() => setForm(null)} className="btn-secondary text-sm">Cancelar</button>
            <button onClick={() => save.mutate()} disabled={save.isPending || !form.abstract.trim()} className="btn-primary text-sm">Guardar</button>
          </>}
        >
          <label className="label" htmlFor="work-abstract">Resumen</label>
          <textarea id="work-abstract" className="input" rows={8} value={form.abstract} onChange={(e) => setForm({ ...form, abstract: e.target.value })} />
          <label className="label mt-4" htmlFor="work-keywords">Palabras clave, separadas por comas</label>
          <input id="work-keywords" className="input" value={form.keywords} onChange={(e) => setForm({ ...form, keywords: e.target.value })} />
          {save.isError && <p className="text-sm text-red-700 mt-2" role="alert">{apiErrorMessage(save.error, 'No se pudo guardar')}</p>}
        </Modal>
      )}
    </section>
  );
}
