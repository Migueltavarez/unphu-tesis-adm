'use client';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { thesisApi, advisorsApi } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import StatusBadge from '@/components/ui/StatusBadge';
import ProcessTimeline from '@/components/ui/ProcessTimeline';
import MeetingsCard from '@/components/ui/MeetingsCard';
import MilestonesCard from '@/components/ui/MilestonesCard';
import FeedbackChecklist from '@/components/ui/FeedbackChecklist';
import ExtensionsCard from '@/components/ui/ExtensionsCard';
import AdvisorChangePanel from '@/components/ui/AdvisorChangePanel';
import AbstractCard from '@/components/ui/AbstractCard';
import DefenseDialog from '@/components/ui/DefenseDialog';
import DocumentsCard from '@/components/ui/DocumentsCard';
import WorkflowActions from '@/components/ui/WorkflowActions';
import WorkTimeline from '@/components/ui/WorkTimeline';
import ChatPanel from '@/components/ui/ChatPanel';
import { ArrowLeft, User, FileText, CalendarDays, Star } from 'lucide-react';

export default function CoordinatorWorkDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [selectedAdvisor, setSelectedAdvisor] = useState('');

  const { data: work, isLoading } = useQuery({
    queryKey: ['work', id],
    queryFn: () => thesisApi.getById(id),
    enabled: !!id,
  });

  const { data: advisors } = useQuery({
    queryKey: ['advisors'],
    queryFn: () => advisorsApi.list(),
  });

  const advisorMutation = useMutation({
    mutationFn: (advisorId: string) => thesisApi.assignAdvisor(id, advisorId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['work', id] });
      setSelectedAdvisor('');
    },
  });

  const [defenseOpen, setDefenseOpen] = useState(false);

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
        <Link href="/dashboard/coordinator/works" className="btn-secondary mt-4 inline-flex items-center gap-2">
          <ArrowLeft className="w-4 h-4" /> Volver
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start gap-3">
        <Link href="/dashboard/coordinator/works" className="text-gray-400 hover:text-gray-600 mt-1">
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: info + actions */}
        <div className="lg:col-span-2 space-y-6">
          <WorkflowActions
            workId={work.id} status={work.status} invalidateKey={['work', id]}
            onAction={{
              PRESENTATION_SCHEDULED: () => setDefenseOpen(true),
              ADVISOR_ASSIGNED: () => document.getElementById('advisor')?.scrollIntoView({ behavior: 'smooth' }),
            }}
          />

          {/* Student info */}
          <div className="card p-6">
            <h2 className="font-semibold text-gray-900 mb-4">Información del estudiante</h2>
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

          {/* Proposal form review (visible when coordinator is reviewing) */}
          {(['PROPOSAL_REVIEW', 'PROPOSAL_APPROVED', 'REGISTRO_PROCESSING'] as string[]).includes(work.status) && (
            <div className="card p-6 border-l-4 border-amber-400">
              <h2 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
                <FileText className="w-4 h-4 text-amber-600" /> Formulario de propuesta enviado
              </h2>
              <div className="space-y-3 text-sm">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-gray-500 mb-0.5">Estudiante</p>
                    <p className="font-medium text-gray-900">{work.student?.user?.firstName} {work.student?.user?.lastName}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 mb-0.5">Matrícula</p>
                    <p className="font-medium text-gray-900">{work.student?.matricula}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 mb-0.5">Carrera</p>
                    <p className="font-medium text-gray-900">{work.career?.name}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 mb-0.5">Tema propuesto</p>
                    <p className="font-medium text-gray-900">{work.title}</p>
                  </div>
                </div>
                {work.firma && (
                  <div className="pt-2 border-t border-gray-100">
                    <p className="text-xs text-gray-500 mb-1">Firma del estudiante</p>
                    <p className="text-gray-800 italic text-lg" style={{ fontFamily: 'cursive' }}>{work.firma}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          <AbstractCard work={work} editable={work.status !== 'REJECTED'} invalidateKey={['work', id]} />

          <DocumentsCard workId={work.id} invalidateKey={['work', id]} />

          {/* Assign advisor */}
          <div id="advisor" className="card p-6">
            <h2 className="font-semibold text-gray-900 mb-4">
              {work.advisor ? 'Asesor asignado' : 'Asignar asesor'}
            </h2>
            {work.advisor ? (
              <AdvisorChangePanel
                workId={work.id}
                advisor={work.advisor}
                canChange={!['PUBLISHED', 'REJECTED'].includes(work.status)}
                invalidateKey={['work', id]}
              />
            ) : (
              <div className="flex gap-3">
                <select
                  value={selectedAdvisor}
                  onChange={(e) => setSelectedAdvisor(e.target.value)}
                  className="input flex-1 text-sm"
                >
                  <option value="">-- Seleccionar asesor --</option>
                  {advisors?.map((a: any) => (
                    <option key={a.id} value={a.id} disabled={(a.activeWorks ?? 0) >= a.maxWorkload}>
                      {a.user?.firstName} {a.user?.lastName} — {a.activeWorks ?? 0}/{a.maxWorkload} trabajos activos
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => selectedAdvisor && advisorMutation.mutate(selectedAdvisor)}
                  disabled={!selectedAdvisor || advisorMutation.isPending}
                  className="btn-primary text-sm px-4"
                >
                  {advisorMutation.isPending ? 'Asignando...' : 'Asignar'}
                </button>
              </div>
            )}
          </div>

          {work.status === 'WORK_COMPLETED' && !work.presentation && (
            <div className="card p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-gray-900">Defensa</h2>
                <p className="text-sm text-gray-600">El asesor dio el trabajo por completado. Falta fijar la fecha y el jurado.</p>
              </div>
              <button onClick={() => setDefenseOpen(true)} className="btn-primary text-sm">Programar defensa</button>
            </div>
          )}

          {/* Presentation info (if already scheduled) */}
          {work.presentation && (
            <div className="card p-6 border-l-4 border-purple-400">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-semibold text-gray-900 flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-purple-600" /> Presentación programada
                </h2>
                {!work.presentation.completed && (
                  <button
                    onClick={() => setDefenseOpen(true)}
                    className="text-xs text-purple-600 hover:text-purple-800 font-medium border border-purple-200 hover:border-purple-400 rounded-lg px-3 py-1.5 transition-colors"
                  >
                    Reagendar
                  </button>
                )}
              </div>
              <div className="space-y-1 text-sm text-gray-600">
                <p><span className="font-medium">Fecha:</span> {formatDate(work.presentation.scheduledAt, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
                {work.presentation.location && <p><span className="font-medium">Lugar:</span> {work.presentation.location}</p>}
                {work.presentation.virtualLink && (
                  <p><span className="font-medium">Enlace:</span>{' '}
                    <a href={work.presentation.virtualLink} target="_blank" rel="noopener noreferrer" className="text-unphu-600 hover:underline">
                      {work.presentation.virtualLink}
                    </a>
                  </p>
                )}
                {work.presentation.juryMembers?.length > 0 && (
                  <p><span className="font-medium">Jurado:</span> {work.presentation.juryMembers.join(', ')}</p>
                )}
              </div>
            </div>
          )}

          {/* Jury grades (when available) */}
          {work.grades?.length > 0 && (
            <div className="card p-6">
              <h2 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-500" /> Calificaciones del jurado
              </h2>
              <div className="space-y-3">
                {work.grades.map((grade: any) => {
                  const fg = grade.finalGrade;
                  return (
                    <div key={grade.id} className="flex items-start gap-4 p-3 bg-gray-50 dark:bg-gray-700/40 rounded-xl border border-gray-100 dark:border-gray-700">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm text-gray-900 dark:text-white">{grade.evaluatorName}</p>
                        {grade.observations && (
                          <p className="text-xs text-gray-500 mt-0.5 italic">«{grade.observations}»</p>
                        )}
                        <div className="flex gap-3 mt-1 text-xs text-gray-400">
                          {grade.writtenGrade != null && <span>Escrito: <strong>{grade.writtenGrade}</strong></span>}
                          {grade.oralGrade != null && <span>Oral: <strong>{grade.oralGrade}</strong></span>}
                        </div>
                      </div>
                      {fg != null && (
                        <div className={`text-center shrink-0 px-3 py-2 rounded-lg ${fg >= 70 ? 'bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300' : 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300'}`}>
                          <p className="text-xl font-bold">{fg}</p>
                          <p className="text-xs">{fg >= 70 ? 'Aprobado' : 'No aprobado'}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {work.grades.length > 0 && (() => {
                const gradesWithFinal = work.grades.filter((g: any) => g.finalGrade != null);
                if (gradesWithFinal.length === 0) return null;
                const avg = Math.round((gradesWithFinal.reduce((s: number, g: any) => s + g.finalGrade, 0) / gradesWithFinal.length) * 10) / 10;
                return (
                  <div className={`mt-4 text-center p-4 rounded-xl ${avg >= 70 ? 'bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800' : 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800'}`}>
                    <p className={`text-3xl font-bold ${avg >= 70 ? 'text-green-700 dark:text-green-300' : 'text-red-700 dark:text-red-300'}`}>{avg}</p>
                    <p className={`text-sm font-medium mt-1 ${avg >= 70 ? 'text-green-600' : 'text-red-600'}`}>
                      Promedio final · {avg >= 70 ? 'Aprobado' : 'No aprobado'} · {gradesWithFinal.length} de {Math.max(work.presentation?.juryMembers?.length ?? 0, gradesWithFinal.length)} jurados calificaron
                    </p>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Chat asesor-estudiante */}
          <div>
            <h2 className="font-semibold text-gray-900 mb-3">Conversación asesor – estudiante</h2>
            <ChatPanel
              thesisWorkId={id}
              title="Historial de mensajes"
            />
          </div>

          <WorkTimeline workId={work.id} />
        </div>

        {/* Right: timeline + docs */}
        <div className="space-y-6">
          <div className="card p-5">
            <h3 className="font-semibold text-gray-900 mb-4 text-sm">Progreso del proceso</h3>
            <ProcessTimeline currentStatus={work.status} />
          </div>

          <MilestonesCard workId={work.id} />

          <FeedbackChecklist workId={work.id} />

          <ExtensionsCard workId={work.id} />

          <MeetingsCard workId={work.id} advisor={work.advisor} />

        </div>
      </div>

      {defenseOpen && (
        <DefenseDialog workId={work.id} presentation={work.presentation} invalidateKey={['work', id]} onClose={() => setDefenseOpen(false)} />
      )}
    </div>
  );
}
