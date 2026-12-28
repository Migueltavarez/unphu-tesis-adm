'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, Search } from 'lucide-react';
import { careersApi, repositoryApi } from '@/lib/api';
import { Empty, LoadError, Loading } from '@/components/ui/States';

const EMPTY = { search: '', author: '', advisor: '', careerId: '', year: '', type: '' };
type Filters = typeof EMPTY;

export default function RepositoryPage() {
  return <Suspense fallback={<Loading />}><Repository /></Suspense>;
}

function Repository() {
  const params = useSearchParams();
  const [form, setForm] = useState<Filters>({ ...EMPTY, search: params.get('search') ?? '' });
  const [filters, setFilters] = useState(form);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => { setFilters(form); setPage(1); }, 350);
    return () => clearTimeout(timer);
  }, [form]);

  const active = Object.fromEntries(Object.entries(filters).filter(([, v]) => v.trim()));
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['repository', active, page], queryFn: () => repositoryApi.list({ ...active, page, limit: 12 } as any), placeholderData: (previous: any) => previous,
  });
  const { data: careers = [] } = useQuery<any[]>({ queryKey: ['careers'], queryFn: careersApi.list });
  const { data: stats } = useQuery({ queryKey: ['repo-stats'], queryFn: repositoryApi.stats });
  const field = (name: keyof Filters) => ({
    id: `repo-${name}`, className: 'input', value: form[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [name]: e.target.value }),
  });
  const works: any[] = data?.data ?? [];

  return (
    <main className="min-h-screen bg-gray-50">
      <header className="bg-unphu-800 text-white px-6 pt-5 pb-10">
        <div className="max-w-5xl mx-auto">
          <Link href="/" className="inline-flex items-center gap-2 text-unphu-200 hover:text-white text-sm"><ArrowLeft className="w-4 h-4" /> Inicio</Link>
          <h1 className="text-3xl font-bold mt-6">Repositorio de trabajos de grado</h1>
          <p className="text-unphu-200 mt-2">Trabajos aprobados por la UNPHU y publicados con autorización de sus autores.</p>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-6 py-8">
        <form className="card p-5 grid sm:grid-cols-6 gap-4" role="search" onSubmit={(e) => e.preventDefault()}>
          <div className="sm:col-span-6">
            <label className="label" htmlFor="repo-search">Título, resumen o palabra clave</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" aria-hidden />
              <input {...field('search')} type="search" className="input pl-9" />
            </div>
          </div>
          <div className="sm:col-span-3"><label className="label" htmlFor="repo-author">Autor</label><input {...field('author')} /></div>
          <div className="sm:col-span-3"><label className="label" htmlFor="repo-advisor">Asesor</label><input {...field('advisor')} /></div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="repo-careerId">Carrera</label>
            <select {...field('careerId')}><option value="">Todas</option>{careers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="repo-year">Año</label>
            <select {...field('year')}><option value="">Todos</option>{(stats?.byYear ?? []).map((y: any) => <option key={y.year} value={y.year}>{y.year}</option>)}</select>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="repo-type">Tipo</label>
            <select {...field('type')}><option value="">Todos</option><option value="TESIS">Tesis</option><option value="MONOGRAFICO">Monográfico</option></select>
          </div>
        </form>

        <div className="flex items-center justify-between mt-6 mb-3 text-sm">
          <p className="text-gray-600" aria-live="polite">{data ? `${data.total} trabajo${data.total === 1 ? '' : 's'}` : ''}</p>
          {Object.keys(active).length > 0 && <button onClick={() => setForm(EMPTY)} className="text-unphu-700 hover:underline">Limpiar filtros</button>}
        </div>

        <div className="card">
          {isLoading ? <Loading /> : isError ? <LoadError onRetry={refetch} /> : works.length === 0 ? (
            <Empty icon={BookOpen} title={Object.keys(active).length ? 'Ningún trabajo coincide con la búsqueda' : 'Todavía no hay trabajos publicados'} hint={Object.keys(active).length ? 'Prueba con menos filtros.' : undefined} />
          ) : (
            <ul className="divide-y divide-gray-100">
              {works.map((w) => (
                <li key={w.id}>
                  <Link href={`/repository/${w.id}`} className="block px-6 py-5 hover:bg-gray-50">
                    <h2 className="font-semibold text-gray-900">{w.title}</h2>
                    <p className="text-sm text-gray-600 mt-1">
                      {w.student?.user?.firstName} {w.student?.user?.lastName} · {w.career?.name} · {w.year} · {w.type === 'TESIS' ? 'Tesis' : 'Monográfico'}
                    </p>
                    {w.abstract && <p className="text-sm text-gray-600 mt-2 line-clamp-2 max-w-prose">{w.abstract}</p>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        {data?.totalPages > 1 && (
          <div className="flex items-center justify-center gap-3 mt-6 text-sm">
            <button onClick={() => setPage(page - 1)} disabled={page === 1} className="btn-secondary disabled:opacity-50">Anterior</button>
            <span className="text-gray-600">Página {page} de {data.totalPages}</span>
            <button onClick={() => setPage(page + 1)} disabled={page >= data.totalPages} className="btn-secondary disabled:opacity-50">Siguiente</button>
          </div>
        )}
      </div>
    </main>
  );
}
