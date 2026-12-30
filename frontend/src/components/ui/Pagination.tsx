interface Props {
  page: number;
  pages: number;
  onChange: (page: number) => void;
}

export default function Pagination({ page, pages, onChange }: Props) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Páginas" className="flex items-center justify-between gap-3 px-4 py-3 border-t border-gray-100">
      <p className="text-sm text-gray-600">Página {page} de {pages}</p>
      <div className="flex gap-2">
        <button onClick={() => onChange(page - 1)} disabled={page === 1} className="btn-secondary text-sm py-1 disabled:opacity-50">Anterior</button>
        <button onClick={() => onChange(page + 1)} disabled={page >= pages} className="btn-secondary text-sm py-1 disabled:opacity-50">Siguiente</button>
      </div>
    </nav>
  );
}
