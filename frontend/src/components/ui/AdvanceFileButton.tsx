'use client';
import { useMutation } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { FileText } from 'lucide-react';
import { advancesApi } from '@/lib/api';

interface Props {
  workId: string;
  advanceId: string;
  fileName: string;
}

/** Abre el PDF de un avance con una URL temporal. */
export default function AdvanceFileButton({ workId, advanceId, fileName }: Props) {
  const open = useMutation({
    mutationFn: () => advancesApi.download(workId, advanceId),
    onSuccess: ({ url }) => window.open(url, '_blank', 'noopener'),
    onError: (e: any) => toast.error(e?.response?.data?.message ?? 'No se pudo abrir el archivo'),
  });

  return (
    <button
      type="button"
      onClick={() => open.mutate()}
      disabled={open.isPending}
      className="inline-flex items-center gap-1.5 text-sm text-unphu-600 hover:underline disabled:opacity-50"
    >
      <FileText className="w-4 h-4" /> {fileName}
    </button>
  );
}
