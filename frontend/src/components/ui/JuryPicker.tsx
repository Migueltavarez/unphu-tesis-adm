interface JuryPickerProps {
  users: { id: string; firstName: string; lastName: string; isActive?: boolean }[];
  selected: string[];
  onChange: (userIds: string[]) => void;
}

/** Selección del jurado entre las cuentas con ese rol: solo ellas podrán calificar. */
export default function JuryPicker({ users, selected, onChange }: JuryPickerProps) {
  // Una cuenta desactivada que ya estaba asignada se muestra para poder quitarla.
  const available = users.filter((u) => u.isActive !== false || selected.includes(u.id));
  if (!available.length) {
    return (
      <p className="text-sm text-amber-700">
        No hay cuentas de jurado activas. Pide a Administración que las cree para poder asignarlas.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {available.map((u) => (
        <label key={u.id} className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={selected.includes(u.id)}
            onChange={(e) => onChange(e.target.checked ? [...selected, u.id] : selected.filter((id) => id !== u.id))}
            className="rounded border-gray-300"
          />
          {u.firstName} {u.lastName}{u.isActive === false && ' (cuenta inactiva)'}
        </label>
      ))}
    </div>
  );
}
