'use client';
import { Printer } from 'lucide-react';

/** Imprime la página sin el menú; el navegador también la guarda como PDF. */
export default function PrintButton() {
  return (
    <button onClick={() => window.print()} className="btn-secondary text-sm inline-flex items-center gap-2 print:hidden">
      <Printer className="w-4 h-4" /> Imprimir o guardar PDF
    </button>
  );
}
