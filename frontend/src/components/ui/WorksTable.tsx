'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { ArrowDown, ArrowUp, Bell, Download, FileText, Search, X } from 'lucide-react';
import { advisorsApi, careersApi, thesisApi } from '@/lib/api';
import { apiErrorMessage, cn, formatDate, STATUS_LABELS, workHref } from '@/lib/utils';
import { ThesisStatus, Transition } from '@/types';
import { useAuthStore } from '@/store/auth.store';
import Modal from './Modal';
import RiskBadge, { RISK_META, RISK_ORDER } from './RiskBadge';
import { Empty, LoadError, Loading } from './States';
import StatusBadge from './StatusBadge';

const PAGE_SIZE = 20;
const COLUMNS: { key?: string; label: string }[] = [
  { key: 'title', label: 'Título' }, { key: 'student', label: 'Estudiante' }, { label: 'Carrera' }, { key: 'status', label: 'Estado' },
  { label: 'Seguimiento' }, { label: 'Asesor' }, { key: 'updatedAt', label: 'Actualizado' },
];
const EMPTY = { search: '', status: '', risk: '', careerId: '', advisorId: '', type: '', year: '' };
type Filters = typeof EMPTY;

export default function WorksTable(props: { title: string }) {
  return <Suspense fallback={<Loading />}><Works {...props} /></Suspense>;
}

function Works({ title }: { title: string }) {
  const { user } = useAuthStore();
  const params = useSearchParams();
  // Los paneles enlazan aquí con un filtro puesto: ?status=…, ?risk=…
  const [filters, setFilters] = useState<Filters>(() =>
    Object.fromEntries(Object.keys(EMPTY).map((k) => [k, params.get(k) ?? ''])) as Filters);
  const [search, setSearch] = useState(filters.search);
  const [sort, setSort] = useState({ sort: 'updatedAt', order: 'desc' });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Map<string, ThesisStatus>>(new Map());
  const [dialog, setDialog] = useState<Transition | 'reminder' | null>(null);

  const set = (patch: Partial<Filters>) => { setFilters((f) => ({ ...f, ...patch })); setPage(1); setSelected(new Map()); };
  useEffect(() => {
    if (search === filters.search) return;
    const timer = setTimeout(() => set({ search }), 350);
    return () => clearTimeout(timer);
  }, [search, filters.search]);

  const active = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['works', active, sort, page],
    queryFn: () => thesisApi.list({ ...active, ...sort, page, limit: PAGE_SIZE }),
    placeholderData: (previous: any) => previous,
  });
  const { data: careers = [] } = useQuery<any[]>({ queryKey: ['careers'], queryFn: careersApi.list });
  const { data: advisors = [] } = useQuery<any[]>({ queryKey: ['advisors'], queryFn: () => advisorsApi.list() });
  const exportCsv = useMutation({ mutationFn: () => thesisApi.exportCsv({ ...active, ...sort }) });

  const works: any[] = data?.data ?? [];
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const allSelected = works.length > 0 && works.every((w) => selected.has(w.id));
  const toggle = (list: any[], on: boolean) => {
    const next = new Map(selected);
    list.forEach((w) => (on ? next.set(w.id, w.status) : next.delete(w.id)));
    setSelected(next);
  };
  const canDecide = user?.role === 'COORDINATOR' || user?.role === 'ADMIN';
  const statuses = new Set(selected.values());
  const [first] = selected.keys();

  // Con todos en la misma etapa se ofrecen sus pasos; el servidor valida cada trabajo.
  const { data: transitions = [] } = useQuery<Transition[]>({
    queryKey: ['transitions', first, [...statuses][0]], queryFn: () => thesisApi.transitions(first), enabled: canDecide && statuses.size === 1,
  });
  const steps = transitions.filter((t) => !t.exceptional && !['ADVISOR_ASSIGNED', 'PRESENTATION_SCHEDULED'].includes(t.to));

  const select = (name: keyof Filters, label: string, options: [string, string][]) => (
    <select aria-label={label} value={filters[name]} onChange={(e) => set({ [name]: e.target.value })} className="input w-auto max-w-[14rem]">
      <option value="">{label}</option>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  );
  const year = new Date().getFullYear();

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
          <p className="text-gray-500 text-sm mt-1" aria-live="polite">{data?.total ?? 0} resultado{data?.total === 1 ? '' : 's'}</p>
        </div>
        <button onClick={() => exportCsv.mutate()} disabled={exportCsv.isPending} className="btn-secondary text-sm inline-flex items-center gap-2">
          <Download className="w-4 h-4" /> Exportar a Excel (CSV)
        </button>
      </div>

      <div className="card p-4 flex flex-wrap gap-2.5">
        <div className="relative flex-1 min-w-[14rem]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" aria-hidden />
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar" placeholder="Título, estudiante o matrícula" className="input pl-9" />
        </div>
        {select('status', 'Todos los estados', Object.entries(STATUS_LABELS))}
        {select('risk', 'Todo el seguimiento', RISK_ORDER.map((r) => [r, RISK_META[r].label]))}
        {select('careerId', 'Todas las carreras', careers.map((c) => [c.id, c.name]))}
        {select('advisorId', 'Todos los asesores', [['none', 'Sin asesor'], ...advisors.map((a): [string, string] => [a.id, `${a.user?.firstName} ${a.user?.lastName}`])])}
        {select('type', 'Tesis y monográficos', [['TESIS', 'Tesis'], ['MONOGRAFICO', 'Monográfico']])}
        {select('year', 'Todos los años', Array.from({ length: 6 }, (_, i) => [String(year - i), String(year - i)]))}
        {Object.keys(active).length > 0 && (
          <button onClick={() => { setSearch(''); set(EMPTY); }} className="text-sm text-gray-600 hover:text-gray-900 inline-flex items-center gap-1 px-2">
            <X className="w-4 h-4" /> Limpiar
          </button>
        )}
      </div>

      {selected.size > 0 && (
        <div className="card px-4 py-3 flex flex-wrap items-center gap-2 bg-unphu-50 border-unphu-200" role="region" aria-label="Acciones en lote">
          <span className="text-sm font-medium text-gray-900 mr-2">{selected.size} seleccionado{selected.size === 1 ? '' : 's'}</span>
          <button onClick={() => setDialog('reminder')} className="btn-secondary text-sm py-1.5 inline-flex items-center gap-1.5"><Bell className="w-4 h-4" /> Enviar recordatorio</button>
          {steps.map((t) => <button key={t.to} onClick={() => setDialog(t)} className="btn-secondary text-sm py-1.5">{t.label}</button>)}
          {canDecide && statuses.size > 1 && <span className="text-sm text-gray-600">Para cambiar el estado, elige trabajos de una misma etapa.</span>}
          <button onClick={() => setSelected(new Map())} className="text-sm text-gray-600 hover:text-gray-900 ml-auto">Quitar selección</button>
        </div>
      )}

      <div className="card overflow-hidden">
        {isLoading ? <Loading /> : isError ? <LoadError onRetry={refetch} /> : works.length === 0 ? (
          <Empty icon={FileText} title="No se encontraron trabajos" hint={Object.keys(active).length ? 'Prueba con menos filtros.' : undefined} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  <th className="pl-4 py-3 w-8"><input type="checkbox" aria-label="Seleccionar la página" checked={allSelected} onChange={(e) => toggle(works, e.target.checked)} /></th>
                  {COLUMNS.map(({ key, label }) => (
                    <th key={label} className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap" aria-sort={sort.sort === key ? (sort.order === 'asc' ? 'ascending' : 'descending') : undefined}>
                      {key ? (
                        <button className="inline-flex items-center gap-1 hover:text-gray-900" onClick={() => { setSort({ sort: key, order: sort.sort === key && sort.order === 'asc' ? 'desc' : 'asc' }); setPage(1); }}>
                          {label}{sort.sort === key && (sort.order === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                        </button>
                      ) : label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {works.map((w) => (
                  <tr key={w.id} className={cn('hover:bg-gray-50', selected.has(w.id) && 'bg-unphu-50/60')}>
                    <td className="pl-4 py-3"><input type="checkbox" aria-label={`Seleccionar ${w.title}`} checked={selected.has(w.id)} onChange={(e) => toggle([w], e.target.checked)} /></td>
                    <td className="px-4 py-3 min-w-[14rem]">
                      <Link href={workHref(user?.role, w.id)} className="font-medium text-gray-900 hover:text-unphu-700 line-clamp-2">{w.title}</Link>
                      <p className="text-xs text-gray-500 mt-0.5">{w.type === 'TESIS' ? 'Tesis' : 'Monográfico'} · {w.year}</p>
                    </td>
                    <td className="px-4 py-3 text-gray-700 whitespace-nowrap">
                      {w.student?.user?.firstName} {w.student?.user?.lastName}
                      <p className="text-xs text-gray-500">{w.student?.matricula}</p>
                    </td>
                    <td className="px-4 py-3 text-gray-600" title={w.career?.name}>{w.career?.code || '—'}</td>
                    <td className="px-4 py-3"><StatusBadge status={w.status} /></td>
                    <td className="px-4 py-3">
                      {w.risk ? <RiskBadge risk={w.risk} /> : <span className="text-xs text-gray-500">Cerrada</span>}
                      {w.risk?.reasons?.[0] && <p className="text-xs text-gray-500 mt-1 max-w-[14rem] line-clamp-2">{w.risk.reasons[0]}</p>}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{w.advisor ? `${w.advisor.user?.firstName} ${w.advisor.user?.lastName}` : 'Sin asignar'}</td>
                    <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">{formatDate(w.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100">
            <p className="text-sm text-gray-600">Página {page} de {pages}</p>
            <div className="flex gap-2">
              <button onClick={() => setPage(page - 1)} disabled={page === 1} className="btn-secondary text-sm py-1 disabled:opacity-50">Anterior</button>
              <button onClick={() => setPage(page + 1)} disabled={page >= pages} className="btn-secondary text-sm py-1 disabled:opacity-50">Siguiente</button>
            </div>
          </div>
        )}
      </div>

      {dialog && (
        <BulkDialog
          action={dialog} ids={[...selected.keys()]} titles={new Map(works.map((w) => [w.id, w.title]))}
          onClose={(changed) => { setDialog(null); if (changed) setSelected(new Map()); }}
        />
      )}
    </div>
  );
}

interface BulkResult { id: string; ok: boolean; message?: string }

function BulkDialog({ action, ids, titles, onClose }: {
  action: Transition | 'reminder'; ids: string[]; titles: Map<string, string>; onClose: (changed: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [failed, setFailed] = useState<BulkResult[] | null>(null);
  const reminder = action === 'reminder';
  const needsText = reminder || action.requiresReason;
  const run = useMutation({
    meta: { inlineError: true },
    mutationFn: async (): Promise<BulkResult[]> => {
      if (reminder) {
        const { sent } = await thesisApi.bulkReminder(ids, text.trim());
        toast.success(`Recordatorio enviado a ${sent} estudiante${sent === 1 ? '' : 's'}`);
        return [];
      }
      const { updated, results } = await thesisApi.bulkStatus(ids, action.to, text.trim() || undefined);
      if (updated) toast.success(`${updated} trabajo${updated === 1 ? '' : 's'} actualizado${updated === 1 ? '' : 's'}`);
      return results.filter((r: BulkResult) => !r.ok);
    },
    onSuccess: (errors) => {
      queryClient.invalidateQueries({ queryKey: ['works'] });
      if (errors.length) setFailed(errors);
      else onClose(true);
    },
  });

  if (failed) {
    return (
      <Modal open onClose={() => onClose(true)} title="Algunos trabajos no cambiaron" footer={<button onClick={() => onClose(true)} className="btn-primary text-sm">Entendido</button>}>
        <ul className="space-y-3 text-sm">
          {failed.map((r) => <li key={r.id}><p className="font-medium text-gray-900">{titles.get(r.id) ?? 'Trabajo'}</p><p className="text-gray-600">{r.message}</p></li>)}
        </ul>
      </Modal>
    );
  }
  const count = `${ids.length} trabajo${ids.length === 1 ? '' : 's'}`;
  return (
    <Modal
      open onClose={() => onClose(false)} title={reminder ? 'Enviar recordatorio' : action.label}
      description={reminder ? `Lo recibirán los estudiantes de ${count}, en la plataforma y por correo.` : `Se aplicará a ${count}. Los que no cumplan los requisitos quedarán igual.`}
      footer={<>
        <button onClick={() => onClose(false)} className="btn-secondary text-sm">Cancelar</button>
        <button onClick={() => run.mutate()} disabled={run.isPending || (needsText && text.trim().length < 10)} className={cn(!reminder && action.tone === 'danger' ? 'btn-danger' : 'btn-primary', 'text-sm')}>
          {run.isPending ? 'Enviando…' : 'Confirmar'}
        </button>
      </>}
    >
      <label className="label" htmlFor="bulk-text">{reminder ? 'Mensaje' : action.requiresReason ? 'Motivo' : 'Nota (opcional)'}</label>
      <textarea id="bulk-text" className="input" rows={4} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
      {needsText && <p className="text-xs text-gray-500 mt-1">Mínimo 10 caracteres.</p>}
      {run.isError && <p className="text-sm text-red-700 mt-2" role="alert">{apiErrorMessage(run.error, 'No se pudo completar')}</p>}
    </Modal>
  );
}
