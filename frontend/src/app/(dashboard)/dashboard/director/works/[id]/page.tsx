'use client';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { thesisApi } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import StatusBadge from '@/components/ui/StatusBadge';
import ProcessTimeline from '@/components/ui/ProcessTimeline';
import MeetingsCard from '@/components/ui/MeetingsCard';
import MilestonesCard from '@/components/ui/MilestonesCard';
import FeedbackChecklist from '@/components/ui/FeedbackChecklist';
import AbstractCard from '@/components/ui/AbstractCard';
import DocumentsCard from '@/components/ui/DocumentsCard';
import WorkflowActions from '@/components/ui/WorkflowActions';
import WorkTimeline from '@/components/ui/WorkTimeline';
import ExtensionsCard from '@/components/ui/ExtensionsCard';
import { ArrowLeft, User, Upload } from 'lucide-react';

export default function DirectorWorkDetailPage() {
  const { id } = useParams<{ id: string }>();

  const { data: work, isLoading } = useQuery({
    queryKey: ['director-work', id],
    queryFn: () => thesisApi.getById(id),
    enabled: !!id,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin w-8 h-8 border-2 border-unphu-600 border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!work) {
    return (
      <div className="text-center py-16">
        <p className="text-gray-500">Trabajo no encontrado.</p>
        <Link href="/dashboard/director/works" className="btn-secondary mt-4 inline-flex items-center gap-2">
          <ArrowLeft className="w-4 h-4" /> Volver
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex items-start gap-3">
        <Link href="/dashboard/director/works" className="text-gray-400 hover:text-gray-600 mt-1">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div className="flex-1">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">{work.title}</h1>
              <p className="text-gray-500 text-sm mt-1">
                {work.career?.name} · {work.type === 'TESIS' ? 'Tesis' : 'Monográfico'} · {work.year}
              </p>
            </div>
            <StatusBadge status={work.status} />
          </div>
        </div>
      </div>

      <WorkflowActions workId={work.id} status={work.status} invalidateKey={['director-work', id]} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Student */}
          <div className="card p-6">
            <h2 className="font-semibold text-gray-900 mb-4">Estudiante</h2>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-unphu-100 flex items-center justify-center">
                <User className="w-5 h-5 text-unphu-600" />
              </div>
              <div>
                <p className="font-medium text-gray-900">
                  {work.student?.user?.firstName} {work.student?.user?.lastName}
                </p>
                <p className="text-sm text-gray-500">
                  Matrícula: {work.student?.matricula} · {work.student?.user?.email}
                </p>
              </div>
            </div>
          </div>

          {/* Advisor */}
          {work.advisor && (
            <div className="card p-6">
              <h2 className="font-semibold text-gray-900 mb-4">Asesor</h2>
              <div className="flex items-center gap-3 p-3 bg-blue-50 rounded-lg border border-blue-100">
                <div className="w-9 h-9 rounded-full bg-blue-600 flex items-center justify-center text-white text-sm font-bold">
                  {work.advisor.user?.firstName?.[0]}{work.advisor.user?.lastName?.[0]}
                </div>
                <div>
                  <p className="font-medium text-gray-900">
                    {work.advisor.user?.firstName} {work.advisor.user?.lastName}
                  </p>
                  <p className="text-sm text-gray-500">{work.advisor.user?.email}</p>
                </div>
              </div>
            </div>
          )}

          <AbstractCard work={work} invalidateKey={['director-work', id]} />

          <DocumentsCard workId={work.id} invalidateKey={['director-work', id]} />

          {/* Avances summary */}
          {work.advances?.length > 0 && (
            <div className="card p-6">
              <h2 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
                <Upload className="w-4 h-4" /> Avances ({work.advances.length})
              </h2>
              <div className="space-y-2">
                {work.advances.map((adv: any) => (
                  <div key={adv.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                    <div>
                      <p className="text-sm font-medium text-gray-900">{adv.title}</p>
                      <p className="text-xs text-gray-400">{formatDate(adv.createdAt)}</p>
                    </div>
                    <span className={`badge text-xs ${
                      adv.status === 'APPROVED' ? 'bg-green-100 text-green-700' :
                      adv.status === 'NEEDS_REVISION' ? 'bg-red-100 text-red-700' :
                      'bg-yellow-100 text-yellow-700'
                    }`}>
                      {adv.status === 'APPROVED' ? 'Aprobado' : adv.status === 'NEEDS_REVISION' ? 'Necesita revisión' : 'Pendiente'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <WorkTimeline workId={work.id} />
        </div>

        <div className="space-y-6">
          <div className="card p-5">
            <h3 className="font-semibold text-gray-900 mb-4 text-sm">Progreso del proceso</h3>
            <ProcessTimeline currentStatus={work.status} />
          </div>

          <MilestonesCard workId={work.id} />

          <FeedbackChecklist workId={work.id} />

          <ExtensionsCard workId={work.id} />

          <MeetingsCard workId={work.id} advisor={work.advisor} />

          <div className="card p-5 space-y-3">
            <h3 className="font-semibold text-gray-900 text-sm">Detalles</h3>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">Tipo</span>
                <span className="text-gray-900">{work.type === 'TESIS' ? 'Tesis' : 'Monográfico'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Año</span>
                <span className="text-gray-900">{work.year}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Carrera</span>
                <span className="text-gray-900 text-right">{work.career?.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Avances</span>
                <span className="text-gray-900">{work.advances?.length ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Documentos</span>
                <span className="text-gray-900">{work.documents?.length ?? 0}</span>
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
