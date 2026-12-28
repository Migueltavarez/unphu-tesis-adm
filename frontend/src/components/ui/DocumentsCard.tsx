'use client';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Archive, CheckCircle2, ChevronDown, FileText, Globe, MessageSquare, Upload } from 'lucide-react';
import { documentsApi } from '@/lib/api';
import { apiErrorMessage, cn, DOCUMENT_LABELS, formatDate, formatFileSize, openInNewTab, ROLE_LABELS } from '@/lib/utils';
import { DocumentType, WorkDocument, WorkDocuments } from '@/types';
import { useAuthStore } from '@/store/auth.store';
import Modal from './Modal';
import { Empty, LoadError, Loading } from './States';

const REVIEW: Record<string, { label: string; pill: string }> = {
  PENDING:           { label: 'En revisión',  pill: 'bg-amber-50 text-amber-800' },
  APPROVED:          { label: 'Aprobado',     pill: 'bg-emerald-50 text-emerald-800' },
  CHANGES_REQUESTED: { label: 'Por corregir', pill: 'bg-red-50 text-red-800' },
};
const REQUIREMENT: Record<string, { label: string; pill: string }> = {
  UPCOMING:          { label: 'Más adelante', pill: 'bg-gray-100 text-gray-600' },
  MISSING:           { label: 'Pendiente',    pill: 'bg-orange-50 text-orange-800' },
  IN_REVIEW:         REVIEW.PENDING,
  CHANGES_REQUESTED: REVIEW.CHANGES_REQUESTED,
  DONE:              { label: 'Listo',        pill: 'bg-emerald-50 text-emerald-800' },
};
const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.pptx,.png,.jpg,.jpeg,.webp';
const MAX_BYTES = 25 * 1024 * 1024;

type Dialog =
  | { kind: 'upload'; type?: DocumentType; replaces?: WorkDocument }
  | { kind: 'review'; doc: WorkDocument }
  | { kind: 'comments'; doc: WorkDocument }
  | { kind: 'archive'; doc: WorkDocument };

/** Expediente documental del trabajo: entregas, versiones, revisión y comentarios. */
export default function DocumentsCard({ workId, invalidateKey }: { workId: string; invalidateKey?: unknown[] }) {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [openVersions, setOpenVersions] = useState<string | null>(null);
  const { data, isLoading, isError, refetch } = useQuery<WorkDocuments>({
    queryKey: ['documents', workId], queryFn: () => documentsApi.list(workId),
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['documents', workId] });
    queryClient.invalidateQueries({ queryKey: ['transitions', workId] });
    queryClient.invalidateQueries({ queryKey: ['timeline', workId] });
    if (invalidateKey) queryClient.invalidateQueries({ queryKey: invalidateKey });
  };
  const open = (doc: WorkDocument) => openInNewTab(() => documentsApi.download(workId, doc.id), 'No se pudo abrir el documento');
  const visibility = useMutation({
    meta: { inlineError: true },
    mutationFn: (doc: WorkDocument) => documentsApi.setVisibility(workId, doc.id, !doc.isPublic),
    onSuccess: (doc) => { refresh(); toast.success(doc.isPublic ? 'Se podrá descargar desde el repositorio' : 'Ya no se descarga desde el repositorio'); },
    onError: (e) => toast.error(apiErrorMessage(e, 'No se pudo cambiar')),
  });

  if (isLoading) return <div className="card"><Loading label="Cargando documentos" /></div>;
  if (isError || !data) return <div className="card"><LoadError onRetry={refetch} /></div>;

  const manager = user?.role === 'COORDINATOR' || user?.role === 'ADMIN';
  const canUpload = (type: DocumentType) => data.uploadTypes.includes(type);

  return (
    <section className="card" aria-label="Documentos">
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gray-100">
        <h2 className="font-semibold text-gray-900">Documentos</h2>
        {data.uploadTypes.length > 0 && (
          <button onClick={() => setDialog({ kind: 'upload' })} className="btn-secondary text-sm py-1.5 inline-flex items-center gap-1.5">
            <Upload className="w-4 h-4" /> Subir
          </button>
        )}
      </div>

      {data.required.length > 0 && (
        <ul className="px-5 py-3 space-y-2 border-b border-gray-100 bg-gray-50/60">
          {data.required.map((r) => (
            <li key={r.type} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div className="flex-1 min-w-[12rem]">
                <p className="text-sm font-medium text-gray-900">{r.label}</p>
                <p className="text-xs text-gray-500">{r.hint}</p>
              </div>
              <span className={cn('badge', REQUIREMENT[r.state].pill)}>{REQUIREMENT[r.state].label}</span>
              {['MISSING', 'CHANGES_REQUESTED'].includes(r.state) && canUpload(r.type) && (
                <button onClick={() => setDialog({ kind: 'upload', type: r.type })} className="text-sm font-medium text-unphu-700 hover:underline">
                  {r.state === 'MISSING' ? 'Subir' : 'Subir corrección'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {data.items.length === 0 ? (
        <Empty icon={FileText} title="Aún no hay documentos" />
      ) : (
        <ul className="divide-y divide-gray-100">
          {data.items.map((doc) => (
            <li key={doc.id} className="px-5 py-3.5">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                <FileText className="w-4 h-4 text-gray-400 mt-0.5 flex-shrink-0" aria-hidden />
                <div className="flex-1 min-w-[12rem]">
                  <button onClick={() => open(doc)} className="text-sm font-medium text-gray-900 hover:text-unphu-700 hover:underline text-left break-words">{doc.name}</button>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {DOCUMENT_LABELS[doc.type]} · Versión {doc.version} · {formatDate(doc.createdAt)}
                    {doc.uploadedBy && ` · ${doc.uploadedBy.firstName} ${doc.uploadedBy.lastName}`}
                    {doc.fileSize ? ` · ${formatFileSize(doc.fileSize)}` : ''}
                  </p>
                  {doc.changeNote && <p className="text-xs text-gray-600 mt-1">Cambios: {doc.changeNote}</p>}
                  {doc.reviewNote && (
                    <p className={cn('text-sm mt-1.5 rounded px-2.5 py-1.5', doc.reviewStatus === 'CHANGES_REQUESTED' ? 'bg-red-50 text-red-900' : 'bg-gray-50 text-gray-700')}>
                      {doc.reviewedBy && <span className="font-medium">{doc.reviewedBy.firstName} {doc.reviewedBy.lastName}: </span>}{doc.reviewNote}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {doc.isPublic && <span className="badge bg-unphu-50 text-unphu-800">Público</span>}
                  <span className={cn('badge', REVIEW[doc.reviewStatus].pill)}>{REVIEW[doc.reviewStatus].label}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 pl-7 text-xs font-medium text-gray-600">
                <button onClick={() => setDialog({ kind: 'comments', doc })} className="inline-flex items-center gap-1 hover:text-unphu-700">
                  <MessageSquare className="w-3.5 h-3.5" /> Comentarios{doc.commentCount ? ` (${doc.commentCount})` : ''}
                </button>
                {doc.previous.length > 0 && (
                  <button onClick={() => setOpenVersions(openVersions === doc.id ? null : doc.id)} aria-expanded={openVersions === doc.id} className="inline-flex items-center gap-1 hover:text-unphu-700">
                    <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', openVersions === doc.id && 'rotate-180')} /> Versiones anteriores ({doc.previous.length})
                  </button>
                )}
                {canUpload(doc.type) && (
                  <button onClick={() => setDialog({ kind: 'upload', type: doc.type, replaces: doc })} className="inline-flex items-center gap-1 hover:text-unphu-700">
                    <Upload className="w-3.5 h-3.5" /> Nueva versión
                  </button>
                )}
                {doc.canReview && (
                  <button onClick={() => setDialog({ kind: 'review', doc })} className="inline-flex items-center gap-1 text-unphu-700 hover:underline">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Revisar
                  </button>
                )}
                {manager && doc.type === 'FINAL_WORK' && doc.reviewStatus === 'APPROVED' && (
                  <button onClick={() => visibility.mutate(doc)} disabled={visibility.isPending} className="inline-flex items-center gap-1 hover:text-unphu-700">
                    <Globe className="w-3.5 h-3.5" /> {doc.isPublic ? 'Quitar del repositorio' : 'Permitir descarga pública'}
                  </button>
                )}
                {(manager || (doc.uploadedById === user?.id && doc.reviewStatus === 'PENDING')) && !doc.isPublic && (
                  <button onClick={() => setDialog({ kind: 'archive', doc })} className="inline-flex items-center gap-1 hover:text-red-700">
                    <Archive className="w-3.5 h-3.5" /> Archivar
                  </button>
                )}
              </div>
              {openVersions === doc.id && (
                <ul className="mt-2 ml-7 border-l-2 border-gray-100 pl-3 space-y-1.5">
                  {doc.previous.map((v) => (
                    <li key={v.id} className="text-xs text-gray-600">
                      <button onClick={() => open(v)} className="font-medium text-gray-800 hover:underline">Versión {v.version}</button>
                      {' · '}{formatDate(v.createdAt)} · {REVIEW[v.reviewStatus].label}
                      {v.reviewNote && <span className="block text-gray-500">{v.reviewNote}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      {dialog?.kind === 'upload' && (
        <UploadDialog workId={workId} types={data.uploadTypes} type={dialog.type} replaces={dialog.replaces} onClose={() => setDialog(null)} onDone={refresh} />
      )}
      {dialog?.kind === 'review' && <ReviewDialog workId={workId} doc={dialog.doc} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog?.kind === 'comments' && <CommentsDialog workId={workId} doc={dialog.doc} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog?.kind === 'archive' && <ArchiveDialog workId={workId} doc={dialog.doc} onClose={() => setDialog(null)} onDone={refresh} />}
    </section>
  );
}

interface DialogProps { workId: string; onClose: () => void; onDone: () => void }

function UploadDialog({ workId, types, type, replaces, onClose, onDone }: DialogProps & { types: DocumentType[]; type?: DocumentType; replaces?: WorkDocument }) {
  const [selected, setSelected] = useState<DocumentType>(type ?? types[0]);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const final = selected === 'FINAL_WORK';

  const pick = (next: File | null) => {
    setError(next && next.size > MAX_BYTES ? 'El archivo supera el máximo de 25 MB' : final && next && !/\.pdf$/i.test(next.name) ? 'El trabajo final se entrega en PDF' : '');
    setFile(next);
  };
  const upload = useMutation({
    meta: { inlineError: true },
    mutationFn: () => {
      const data = new FormData();
      data.append('type', selected);
      if (replaces) data.append('replacesId', replaces.id);
      if (note.trim()) data.append('changeNote', note.trim());
      data.append('file', file as File);
      return documentsApi.upload(workId, data);
    },
    onSuccess: (doc) => { toast.success(`Documento guardado (versión ${doc.version})`); onDone(); onClose(); },
    onError: (e) => setError(apiErrorMessage(e, 'No se pudo subir el documento')),
  });

  return (
    <Modal
      open onClose={onClose}
      title={replaces ? 'Subir una versión nueva' : 'Subir documento'}
      description={replaces ? `Reemplaza a "${replaces.name}". La versión anterior queda en el historial.` : undefined}
      footer={<>
        <button onClick={onClose} className="btn-secondary text-sm">Cancelar</button>
        <button onClick={() => upload.mutate()} disabled={!file || !!error || upload.isPending} className="btn-primary text-sm">{upload.isPending ? 'Subiendo…' : 'Subir'}</button>
      </>}
    >
      <div className="space-y-4">
        {!replaces && (
          <div>
            <label className="label" htmlFor="doc-type">Tipo de documento</label>
            <select id="doc-type" className="input" value={selected} onChange={(e) => { setSelected(e.target.value as DocumentType); pick(null); if (input.current) input.current.value = ''; }}>
              {types.map((t) => <option key={t} value={t}>{DOCUMENT_LABELS[t]}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className="label" htmlFor="doc-file">Archivo</label>
          <input ref={input} id="doc-file" type="file" accept={final ? '.pdf' : ACCEPT} className="input text-sm" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          <p className="text-xs text-gray-500 mt-1">{final ? 'PDF' : 'PDF, Word, Excel, PowerPoint o imagen'}, hasta 25 MB.</p>
        </div>
        <div>
          <label className="label" htmlFor="doc-note">Qué cambió (opcional)</label>
          <input id="doc-note" className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: corregí las referencias del capítulo 2" />
        </div>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}

function ReviewDialog({ workId, doc, onClose, onDone }: DialogProps & { doc: WorkDocument }) {
  const [note, setNote] = useState('');
  const review = useMutation({
    meta: { inlineError: true },
    mutationFn: (status: 'APPROVED' | 'CHANGES_REQUESTED') => documentsApi.review(workId, doc.id, status, note.trim() || undefined),
    onSuccess: (d) => { toast.success(d.reviewStatus === 'APPROVED' ? 'Documento aprobado' : 'Se pidieron las correcciones'); onDone(); onClose(); },
  });
  return (
    <Modal
      open onClose={onClose} title="Revisar documento" description={`${DOCUMENT_LABELS[doc.type]}, versión ${doc.version}: ${doc.name}`}
      footer={<>
        <button onClick={() => review.mutate('CHANGES_REQUESTED')} disabled={note.trim().length < 10 || review.isPending} className="btn-secondary text-sm">Pedir correcciones</button>
        <button onClick={() => review.mutate('APPROVED')} disabled={review.isPending} className="btn-primary text-sm">Aprobar</button>
      </>}
    >
      <label className="label" htmlFor="review-note">Observaciones</label>
      <textarea id="review-note" className="input" rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="text-xs text-gray-500 mt-1">Para pedir correcciones, explica qué debe cambiar (mínimo 10 caracteres).</p>
      {review.isError && <p className="text-sm text-red-700 mt-2" role="alert">{apiErrorMessage(review.error, 'No se pudo guardar la revisión')}</p>}
    </Modal>
  );
}

function CommentsDialog({ workId, doc, onClose, onDone }: DialogProps & { doc: WorkDocument }) {
  const [text, setText] = useState('');
  const key = ['document-comments', doc.id];
  const queryClient = useQueryClient();
  const { data = [], isLoading } = useQuery<any[]>({ queryKey: key, queryFn: () => documentsApi.comments(workId, doc.id) });
  const add = useMutation({
    meta: { inlineError: true },
    mutationFn: () => documentsApi.addComment(workId, doc.id, text.trim()),
    onSuccess: () => { setText(''); queryClient.invalidateQueries({ queryKey: key }); onDone(); },
  });
  return (
    <Modal open onClose={onClose} title="Comentarios" description={doc.name}>
      {isLoading ? <Loading /> : data.length === 0 ? <p className="text-sm text-gray-500">Todavía no hay comentarios.</p> : (
        <ul className="space-y-3">
          {data.map((c) => (
            <li key={c.id} className="text-sm">
              <p className="text-xs text-gray-500">
                <span className="font-medium text-gray-800">{c.author.firstName} {c.author.lastName}</span> · {ROLE_LABELS[c.author.role]} · {formatDate(c.createdAt)} · versión {c.version}
              </p>
              <p className="text-gray-800 whitespace-pre-line mt-0.5">{c.content}</p>
            </li>
          ))}
        </ul>
      )}
      <form className="mt-4 space-y-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate(); }}>
        <label className="label" htmlFor="doc-comment">Nuevo comentario</label>
        <textarea id="doc-comment" className="input" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
        {add.isError && <p className="text-sm text-red-700" role="alert">{apiErrorMessage(add.error, 'No se pudo comentar')}</p>}
        <button className="btn-primary text-sm" disabled={!text.trim() || add.isPending}>Comentar</button>
      </form>
    </Modal>
  );
}

function ArchiveDialog({ workId, doc, onClose, onDone }: DialogProps & { doc: WorkDocument }) {
  const archive = useMutation({
    meta: { inlineError: true },
    mutationFn: () => documentsApi.archive(workId, doc.id),
    onSuccess: () => { toast.success('Documento archivado'); onDone(); onClose(); },
  });
  return (
    <Modal
      open onClose={onClose} title="Archivar documento" description={`"${doc.name}" dejará de mostrarse. El archivo se conserva y queda registrado en la bitácora.`}
      footer={<>
        <button onClick={onClose} className="btn-secondary text-sm">Cancelar</button>
        <button onClick={() => archive.mutate()} disabled={archive.isPending} className="btn-danger text-sm">Archivar</button>
      </>}
    >
      {archive.isError ? <p className="text-sm text-red-700" role="alert">{apiErrorMessage(archive.error, 'No se pudo archivar')}</p>
        : <p className="text-sm text-gray-600">{doc.previous.length ? 'Se mostrará la versión anterior.' : 'No tiene versiones anteriores.'}</p>}
    </Modal>
  );
}
