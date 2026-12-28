'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { documentsApi } from '@/lib/api';
import { DOCUMENT_LABELS, formatDate, workHref } from '@/lib/utils';
import { DocumentType } from '@/types';
import { useAuthStore } from '@/store/auth.store';
import DocumentsCard from './DocumentsCard';
import Modal from './Modal';

interface PendingDocument {
  id: string; type: DocumentType; name: string; version: number; createdAt: string;
  thesisWorkId: string; workTitle: string; student: string | null;
}

/** Documentos que esperan la revisión de quien mira. No ocupa espacio si no hay ninguno. */
export default function PendingDocuments() {
  const { user } = useAuthStore();
  const [openWork, setOpenWork] = useState<PendingDocument | null>(null);
  const { data = [] } = useQuery<PendingDocument[]>({
    queryKey: ['documents', 'pending'], queryFn: documentsApi.pendingReview, enabled: !!user,
  });
  if (!data.length && !openWork) return null;
  // Cobros y Caja no tienen página del trabajo: revisan aquí mismo.
  const inline = user?.role === 'COBROS' || user?.role === 'CAJA';

  return (
    <section className="card" aria-label="Documentos por revisar">
      <h2 className="font-semibold text-gray-900 px-5 py-4 border-b border-gray-100">Documentos por revisar ({data.length})</h2>
      <ul className="divide-y divide-gray-100">
        {data.slice(0, 8).map((d) => {
          const content = (
            <>
              <FileText className="w-4 h-4 text-gray-400 mt-0.5 flex-shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-gray-900">{DOCUMENT_LABELS[d.type]} de {d.student}</span>
                <span className="block text-xs text-gray-500 truncate">{d.workTitle} · versión {d.version} · desde {formatDate(d.createdAt)}</span>
              </span>
              <span className="text-sm font-medium text-unphu-700 flex-shrink-0">Revisar</span>
            </>
          );
          const className = 'flex items-start gap-3 px-5 py-3 w-full text-left hover:bg-gray-50';
          return (
            <li key={d.id}>
              {inline
                ? <button className={className} onClick={() => setOpenWork(d)}>{content}</button>
                : <Link className={className} href={workHref(user?.role, d.thesisWorkId)}>{content}</Link>}
            </li>
          );
        })}
      </ul>
      {openWork && (
        <Modal open wide onClose={() => setOpenWork(null)} title={`Comprobantes de ${openWork.student}`} description={openWork.workTitle}>
          <DocumentsCard workId={openWork.thesisWorkId} />
        </Modal>
      )}
    </section>
  );
}
