'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, Download } from 'lucide-react';
import { repositoryApi } from '@/lib/api';
import { formatDate, formatFileSize, openInNewTab } from '@/lib/utils';
import { Empty, LoadError, Loading } from '@/components/ui/States';

const name = (person?: { user?: { firstName: string; lastName: string } } | null) => (person?.user ? `${person.user.firstName} ${person.user.lastName}` : null);

export default function PublishedWorkPage() {
  const { id } = useParams<{ id: string }>();
  const { data: work, isLoading, error, refetch } = useQuery({
    queryKey: ['repository', id], queryFn: () => repositoryApi.get(id), retry: false,
  });

  const back = <Link href="/repository" className="inline-flex items-center gap-2 text-unphu-200 hover:text-white text-sm"><ArrowLeft className="w-4 h-4" /> Repositorio</Link>;
  if (!work) {
    const missing = [400, 404].includes((error as any)?.response?.status);
    return (
      <main className="min-h-screen bg-gray-50">
        <div className="bg-unphu-800 px-6 py-5"><div className="max-w-4xl mx-auto">{back}</div></div>
        {isLoading ? <Loading /> : missing ? <Empty icon={BookOpen} title="Este trabajo no existe o no está publicado" /> : <LoadError onRetry={refetch} />}
      </main>
    );
  }

  const [document] = work.documents ?? [];
  const facts: [string, string | null][] = [
    ['Autor', name(work.student)], ['Asesor', name(work.advisor)], ['Carrera', work.career?.name],
    ['Tipo', work.type === 'TESIS' ? 'Tesis' : 'Monográfico'], ['Año', String(work.year)], ['Publicado', work.publishedAt ? formatDate(work.publishedAt, { dateStyle: 'long' }) : null],
  ];
  return (
    <main className="min-h-screen bg-gray-50">
      <header className="bg-unphu-800 text-white px-6 pt-5 pb-10">
        <div className="max-w-4xl mx-auto">
          {back}
          <h1 className="text-2xl md:text-3xl font-bold mt-6 text-balance">{work.title}</h1>
          <p className="text-unphu-200 mt-2">{name(work.student)} · {work.career?.name} · {work.year}</p>
        </div>
      </header>
      <div className="max-w-4xl mx-auto px-6 py-8 grid md:grid-cols-3 gap-6 items-start">
        <div className="md:col-span-2 card p-6">
          <h2 className="font-semibold text-gray-900">Resumen</h2>
          <p className="text-gray-700 mt-2 whitespace-pre-line leading-relaxed">{work.abstract}</p>
          {work.keywords?.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-5" aria-label="Palabras clave">
              {work.keywords.map((k: string) => (
                <Link key={k} href={`/repository?search=${encodeURIComponent(k)}`} className="badge bg-unphu-50 text-unphu-800 hover:bg-unphu-100">{k}</Link>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-4">
          <div className="card p-5">
            <dl className="space-y-3 text-sm">
              {facts.filter(([, value]) => value).map(([label, value]) => (
                <div key={label}><dt className="text-gray-500">{label}</dt><dd className="font-medium text-gray-900">{value}</dd></div>
              ))}
            </dl>
          </div>
          {document ? (
            <button onClick={() => openInNewTab(() => repositoryApi.download(work.id), 'No se pudo abrir el documento')} className="btn-primary w-full inline-flex items-center justify-center gap-2">
              <Download className="w-4 h-4" /> Descargar PDF{document.fileSize ? ` (${formatFileSize(document.fileSize)})` : ''}
            </button>
          ) : <p className="text-sm text-gray-600">El texto completo no está disponible para descarga.</p>}
        </div>
      </div>
    </main>
  );
}
