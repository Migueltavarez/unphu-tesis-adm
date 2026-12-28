'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { insightsApi } from '@/lib/api';
import { cn, formatDateTime, ROLE_LABELS, STATUS_LABELS, workHref } from '@/lib/utils';
import { ProcessInsights as Insights } from '@/types';
import { useAuthStore } from '@/store/auth.store';
import { LoadError, Loading } from './States';

const days = (n: number | null) => (n == null ? '—' : n < 1 ? 'menos de 1 día' : `${Math.round(n)} día${Math.round(n) === 1 ? '' : 's'}`);

/** Dónde se detiene el proceso, cuánto tarda cada etapa y cómo está repartida la asesoría. */
export default function ProcessInsights({ show = ['stages', 'advisors', 'recent'] }: { show?: ('stages' | 'advisors' | 'recent')[] }) {
  const { user } = useAuthStore();
  const { data, isLoading, isError, refetch } = useQuery<Insights>({ queryKey: ['insights-process'], queryFn: insightsApi.process });
  if (isLoading) return <div className="card"><Loading /></div>;
  if (isError || !data) return <div className="card"><LoadError onRetry={refetch} /></div>;

  const current = data.stages.filter((s) => s.current > 0);
  const slowest = [...current].sort((a, b) => (b.oldestDays ?? 0) - (a.oldestDays ?? 0))[0];
  const cell = 'px-4 py-2.5';

  return (
    <>
      {show.includes('stages') && (
        <section className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100">
            <h2 className="font-semibold text-gray-900">Tiempo por etapa</h2>
            {slowest && (slowest.oldestDays ?? 0) >= 1 && (
              <p className="text-sm text-gray-600 mt-0.5">
                La espera más larga está en «{STATUS_LABELS[slowest.status]}»: {days(slowest.oldestDays)}.
              </p>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-gray-600">
                <tr>
                  <th className={cn(cell, 'font-medium')}>Etapa</th>
                  <th className={cn(cell, 'font-medium')}>Le toca a</th>
                  <th className={cn(cell, 'font-medium text-right')}>Ahora</th>
                  <th className={cn(cell, 'font-medium text-right')}>Espera más larga</th>
                  <th className={cn(cell, 'font-medium text-right')}>Promedio histórico</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.stages.map((s) => (
                  <tr key={s.status} className={s.current ? undefined : 'text-gray-500'}>
                    <td className={cn(cell, s.current > 0 && 'font-medium text-gray-900')}>{STATUS_LABELS[s.status]}</td>
                    <td className={cell}>{s.waitingOn.map((r) => ROLE_LABELS[r]).join(', ') || '—'}</td>
                    <td className={cn(cell, 'text-right tabular-nums')}>{s.current}</td>
                    <td className={cn(cell, 'text-right tabular-nums whitespace-nowrap')}>{days(s.oldestDays)}</td>
                    <td className={cn(cell, 'text-right tabular-nums whitespace-nowrap')}>{days(s.averageDays)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {show.includes('advisors') && (
        <section className="card overflow-hidden">
          <h2 className="font-semibold text-gray-900 px-5 py-4 border-b border-gray-100">Carga de los asesores</h2>
          {data.advisors.length === 0 ? <p className="text-sm text-gray-500 px-5 py-4">No hay asesores registrados.</p> : (
            <ul className="divide-y divide-gray-100">
              {data.advisors.map((a) => (
                <li key={a.id} className="px-5 py-3 grid sm:grid-cols-[1fr_10rem_12rem] gap-x-4 gap-y-1 items-center text-sm">
                  <span className="font-medium text-gray-900">{a.name}</span>
                  <span className="flex items-center gap-2">
                    <span className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden" aria-hidden>
                      <span className={cn('block h-full rounded-full', a.active >= a.max ? 'bg-red-600' : 'bg-unphu-600')} style={{ width: `${Math.min(100, (a.active / (a.max || 1)) * 100)}%` }} />
                    </span>
                    <span className="tabular-nums text-gray-700">{a.active} de {a.max}</span>
                  </span>
                  <span className="text-gray-600 sm:text-right">
                    {a.pendingReviews ? `${a.pendingReviews} por revisar, desde hace ${days(a.oldestPendingDays)}` : 'Sin revisiones pendientes'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {show.includes('recent') && (
        <section className="card overflow-hidden">
          <h2 className="font-semibold text-gray-900 px-5 py-4 border-b border-gray-100">Actividad reciente</h2>
          {data.recent.length === 0 ? <p className="text-sm text-gray-500 px-5 py-4">Aún no hay movimientos.</p> : (
            <ul className="divide-y divide-gray-100">
              {data.recent.map((r) => (
                <li key={r.id}>
                  <Link href={workHref(user?.role, r.thesisWorkId)} className="block px-5 py-3 hover:bg-gray-50">
                    <p className="text-sm text-gray-900"><span className="font-medium">{r.student}</span> pasó a {STATUS_LABELS[r.status]}</p>
                    <p className="text-xs text-gray-500 truncate">{formatDateTime(r.at)}{r.actor && ` · ${r.actor}`} · {r.title}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}
