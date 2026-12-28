'use client';
import { FileText } from 'lucide-react';
import { advancesApi } from '@/lib/api';
import { openInNewTab } from '@/lib/utils';

interface Props {
  workId: string;
  advanceId: string;
  fileName: string;
}

/** Abre el PDF de un avance con una URL temporal. */
export default function AdvanceFileButton({ workId, advanceId, fileName }: Props) {
  return (
    <button
      type="button"
      onClick={() => openInNewTab(() => advancesApi.download(workId, advanceId), 'No se pudo abrir el archivo')}
      className="inline-flex items-center gap-1.5 text-sm text-unphu-600 hover:underline text-left"
    >
      <FileText className="w-4 h-4 flex-shrink-0" /> {fileName}
    </button>
  );
}
