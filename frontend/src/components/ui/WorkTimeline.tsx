'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Calendar, Clock, FileText, Flag, History, Upload, UserCheck } from 'lucide-react';
import { thesisApi } from '@/lib/api';
import { cn, formatDateTime } from '@/lib/utils';
import { TimelineEvent } from '@/types';
import { Empty, LoadError, Loading } from './States';

const KIND: Record<TimelineEvent['kind'], { icon: typeof Flag; label: string }> = {
  status: { icon: Flag, label: 'Etapas' },
  document: { icon: FileText, label: 'Documentos' },
  advance: { icon: Upload, label: 'Avances' },
  meeting: { icon: Calendar, label: 'Reuniones' },
  defense: { icon: Calendar, label: 'Defensa' },
  payment: { icon: Flag, label: 'Pagos' },
  advisor: { icon: UserCheck, label: 'Asesor' },
  extension: { icon: Clock, label: 'Prórrogas' },
};
const PAGE = 12;

/** Historial completo del trabajo: etapas, documentos, avances, reuniones y prórrogas. */
export default function WorkTimeline({ workId }: { workId: string }) {
  const [kind, setKind] = useState<TimelineEvent['kind'] | ''>('');
  const [shown, setShown] = useState(PAGE);
  const { data = [], isLoading, isError, refetch } = useQuery<TimelineEvent[]>({
    queryKey: ['timeline', workId], queryFn: () => thesisApi.timeline(workId),
  });
  const kinds = [...new Set(data.map((e) => e.kind))];
  const events = kind ? data.filter((e) => e.kind === kind) : data;

  return (
    <section className="card" aria-label="Historial del trabajo">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-gray-100">
        <h2 className="font-semibold text-gray-900">Historial</h2>
        {kinds.length > 1 && (
          <select aria-label="Filtrar historial" className="input w-auto text-sm py-1" value={kind} onChange={(e) => { setKind(e.target.value as TimelineEvent['kind'] | ''); setShown(PAGE); }}>
            <option value="">Todo</option>
            {kinds.map((k) => <option key={k} value={k}>{KIND[k].label}</option>)}
          </select>
        )}
      </div>
      {isLoading ? <Loading /> : isError ? <LoadError onRetry={refetch} /> : events.length === 0 ? <Empty icon={History} title="Sin actividad registrada" /> : (
        <ol className="px-5 py-4 space-y-4">
          {events.slice(0, shown).map((e) => {
            const Icon = KIND[e.kind].icon;
            const future = new Date(e.at) > new Date();
            return (
              <li key={e.id} className="flex gap-3">
                <span className={cn('w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0', future ? 'bg-amber-100 text-amber-700' : 'bg-unphu-50 text-unphu-700')}>
                  <Icon className="w-3.5 h-3.5" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900">{e.title}</p>
                  <p className="text-xs text-gray-500">{formatDateTime(e.at)}{e.actor && ` · ${e.actor}`}</p>
                  {e.detail && <p className="text-sm text-gray-600 mt-0.5 break-words">{e.detail}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {events.length > shown && (
        <button onClick={() => setShown(shown + PAGE)} className="w-full py-3 text-sm font-medium text-unphu-700 hover:bg-gray-50 border-t border-gray-100">
          Ver más ({events.length - shown})
        </button>
      )}
    </section>
  );
}
