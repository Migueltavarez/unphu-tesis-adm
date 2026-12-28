'use client';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}

/** Diálogo accesible: foco atrapado, Escape y título anunciado. */
export default function Modal({ open, onClose, title, description, children, footer, wide }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={cn(
            'fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100vw-2rem)] max-h-[90vh] flex flex-col bg-white rounded-xl border border-gray-200',
            wide ? 'max-w-2xl' : 'max-w-md',
          )}
        >
          <div className="flex items-start gap-3 px-5 py-4 border-b border-gray-200">
            <div className="flex-1 min-w-0">
              <Dialog.Title className="font-semibold text-gray-900">{title}</Dialog.Title>
              {description && <Dialog.Description className="text-sm text-gray-500 mt-0.5">{description}</Dialog.Description>}
            </div>
            <Dialog.Close className="text-gray-400 hover:text-gray-700 rounded" aria-label="Cerrar"><X className="w-5 h-5" /></Dialog.Close>
          </div>
          <div className="px-5 py-4 overflow-y-auto">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 px-5 py-3 border-t border-gray-200">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
