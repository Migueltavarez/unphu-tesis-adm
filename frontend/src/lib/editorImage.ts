const MAX_SIDE = 1400;
const KEEP_BYTES = 300 * 1024;
/** El servidor admite 5 MB por sección; se deja margen para el texto. */
export const MAX_SECTION_CHARS = 4_500_000;

const readAsDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** Prepara una imagen para guardarla dentro del documento: la reduce si es grande. */
export async function imageForEditor(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const embeddable = file.type === 'image/png' || file.type === 'image/jpeg';
  if (embeddable && scale === 1 && file.size <= KEEP_BYTES) return readAsDataUrl(file);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff'; // JPEG no admite transparencia
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}
