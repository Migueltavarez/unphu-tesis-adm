'use client';
import { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { AgendaEvents, useAgenda } from '@/components/ui/AgendaList';
import { Empty, LoadError, Loading } from '@/components/ui/States';
import { cn, formatDate } from '@/lib/utils';

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

export default function AgendaPage() {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [day, setDay] = useState<Date | null>(null);
  const end = new Date(month.getFullYear(), month.getMonth() + 1, 0, 23, 59, 59);
  const { data = [], isLoading, isError, refetch } = useAgenda(month, end);

  const move = (step: number) => { setMonth(new Date(month.getFullYear(), month.getMonth() + step, 1)); setDay(null); };
  const blanks = (month.getDay() + 6) % 7;
  const dates = Array.from({ length: end.getDate() }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1));
  const visible = day ? data.filter((e) => sameDay(new Date(e.at), day)) : data;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Agenda</h1>
        <p className="text-gray-500 text-sm mt-1">Reuniones, defensas y fechas meta de tus trabajos</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-[20rem_minmax(0,1fr)] gap-6 items-start">
        <div className="card p-4">
          <div className="flex items-center justify-between mb-3">
            <button onClick={() => move(-1)} aria-label="Mes anterior" className="p-1.5 rounded hover:bg-gray-100"><ChevronLeft className="w-4 h-4" /></button>
            <h2 className="text-sm font-semibold text-gray-900 first-letter:uppercase" aria-live="polite">{formatDate(month, { month: 'long', year: 'numeric' })}</h2>
            <button onClick={() => move(1)} aria-label="Mes siguiente" className="p-1.5 rounded hover:bg-gray-100"><ChevronRight className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-7 text-center text-xs text-gray-500 mb-1">{WEEKDAYS.map((d) => <span key={d}>{d}</span>)}</div>
          <div className="grid grid-cols-7 gap-0.5">
            {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
            {dates.map((d) => {
              const count = data.filter((e) => sameDay(new Date(e.at), d)).length;
              const selected = !!day && sameDay(d, day);
              return (
                <button
                  key={d.getDate()} onClick={() => setDay(selected ? null : d)} aria-pressed={selected}
                  aria-label={`${d.getDate()}: ${count ? `${count} fecha${count === 1 ? '' : 's'}` : 'sin fechas'}`}
                  className={cn('aspect-square rounded-lg text-sm flex flex-col items-center justify-center', selected ? 'bg-unphu-800 text-white' : 'hover:bg-gray-100', !selected && sameDay(d, new Date()) && 'font-bold text-unphu-700')}
                >
                  {d.getDate()}
                  <span className={cn('w-1.5 h-1.5 rounded-full mt-0.5', count ? (selected ? 'bg-gold-400' : 'bg-unphu-600') : 'bg-transparent')} />
                </button>
              );
            })}
          </div>
        </div>
        <div className="card">
          {isLoading ? <Loading /> : isError ? <LoadError onRetry={refetch} />
            : visible.length === 0 ? <Empty icon={CalendarDays} title={day ? 'Nada programado ese día' : 'Nada programado este mes'} />
            : <AgendaEvents events={visible} />}
        </div>
      </div>
    </div>
  );
}
