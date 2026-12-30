'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays } from 'lucide-react';
import { agendaApi } from '@/lib/api';
import { formatDate, formatTime, workHref } from '@/lib/utils';
import { AgendaEvent } from '@/types';
import { useAuthStore } from '@/store/auth.store';
import { Empty, LoadError, Loading } from './States';

const DOT = { meeting: 'bg-unphu-600', defense: 'bg-gold-500', milestone: 'bg-gray-400' };

export function useAgenda(from: Date, to: Date) {
  const key = [from, to].map((d) => d.toISOString().slice(0, 10));
  return useQuery<AgendaEvent[]>({ queryKey: ['agenda', ...key], queryFn: () => agendaApi.list(from, to) });
}

export function AgendaEvents({ events }: { events: AgendaEvent[] }) {
  const { user } = useAuthStore();
  const days = new Map<string, AgendaEvent[]>();
  for (const e of events) {
    const day = formatDate(e.at, { weekday: 'long', day: 'numeric', month: 'long' });
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  return (
    <div className="divide-y divide-gray-100">
      {[...days].map(([day, list]) => (
        <div key={day} className="px-5 py-3">
          <h3 className="text-xs font-semibold text-gray-500 first-letter:uppercase">{day}</h3>
          <ul className="mt-1.5 space-y-2.5">
            {list.map((e) => (
              <li key={e.id} className="flex gap-3 text-sm">
                <span className="w-20 flex-shrink-0 whitespace-nowrap text-gray-600 tabular-nums">{e.allDay ? 'Fecha meta' : formatTime(e.at)}</span>
                <span className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${DOT[e.kind]}`} aria-hidden />
                <div className="min-w-0">
                  <p className={e.done ? 'text-gray-500' : 'font-medium text-gray-900'}>{e.title}{e.done && ' (realizada)'}</p>
                  <Link href={workHref(user?.role, e.thesisWorkId)} className="text-gray-600 hover:text-unphu-700 hover:underline block">
                    {user?.role === 'STUDENT' ? e.workTitle : `${e.student}: ${e.workTitle}`}
                  </Link>
                  {(e.location || e.link) && (
                    <p className="text-xs text-gray-500">
                      {e.location}{e.location && e.link && ' · '}
                      {e.link && /^https?:\/\//.test(e.link) && <a href={e.link} target="_blank" rel="noopener noreferrer" className="text-unphu-700 hover:underline">Abrir enlace</a>}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Próximas fechas, para los paneles. */
export default function AgendaList({ days = 30, limit = 5 }: { days?: number; limit?: number }) {
  const from = new Date();
  const { data = [], isLoading, isError, refetch } = useAgenda(from, new Date(from.getTime() + days * 86_400_000));
  return (
    <section className="card" aria-label="Próximas fechas">
      <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
        <h2 className="font-semibold text-gray-900">Próximas fechas</h2>
        <Link href="/dashboard/agenda" className="text-sm text-unphu-700 hover:underline">Ver agenda</Link>
      </div>
      {isLoading ? <Loading /> : isError ? <LoadError onRetry={refetch} />
        : data.length === 0 ? <Empty icon={CalendarDays} title={`Nada programado en los próximos ${days} días`} />
        : <AgendaEvents events={data.slice(0, limit)} />}
    </section>
  );
}
