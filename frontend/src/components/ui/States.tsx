import { AlertCircle, LucideIcon } from 'lucide-react';

export function Loading({ label = 'Cargando' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center py-14" role="status">
      <div className="animate-spin w-8 h-8 border-2 border-unphu-600 border-t-transparent rounded-full" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function Empty({ icon: Icon, title, hint, children }: { icon: LucideIcon; title: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className="text-center py-10 px-4">
      <Icon className="w-9 h-9 mx-auto mb-2 text-gray-300" aria-hidden />
      <p className="text-sm font-medium text-gray-700">{title}</p>
      {hint && <p className="text-sm text-gray-500 mt-0.5">{hint}</p>}
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}

export function LoadError({ message = 'No se pudo cargar la información', onRetry }: { message?: string; onRetry: () => void }) {
  return (
    <div className="text-center py-10 px-4" role="alert">
      <AlertCircle className="w-9 h-9 mx-auto mb-2 text-red-400" aria-hidden />
      <p className="text-sm text-gray-700">{message}</p>
      <button onClick={onRetry} className="btn-secondary text-sm mt-3">Reintentar</button>
    </div>
  );
}
