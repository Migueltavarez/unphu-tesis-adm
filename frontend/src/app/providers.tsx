'use client';
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import toast, { Toaster } from 'react-hot-toast';
import { useState } from 'react';
import { apiErrorMessage } from '@/lib/utils';

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({
      defaultOptions: { queries: { staleTime: 60_000, retry: 1 } },
      // Ninguna acción falla en silencio: si la pantalla no muestra el error, sale aquí.
      mutationCache: new MutationCache({
        onError: (error, _variables, _context, mutation) => {
          if (!mutation.options.onError && !mutation.meta?.inlineError) {
            toast.error(apiErrorMessage(error, 'No se pudo completar la acción. Inténtalo de nuevo.'));
          }
        },
      }),
    }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: { borderRadius: '8px', fontSize: '14px' },
          success: { style: { background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534' } },
          error: { style: { background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b' } },
        }}
      />
    </QueryClientProvider>
  );
}
