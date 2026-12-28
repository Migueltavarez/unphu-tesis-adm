export interface EmbeddedImage {
  type: 'png' | 'jpg';
  data: Buffer;
  width: number;
  height: number;
}

/** Lee una imagen PNG o JPEG incluida en el documento; null si no lo es o está dañada. */
export function embeddedImage(src: string): EmbeddedImage | null {
  const base64 = /^data:image\/(?:png|jpeg);base64,(.+)$/.exec(src)?.[1];
  if (!base64) return null;
  const data = Buffer.from(base64, 'base64');
  // El formato se decide por el contenido, no por lo que declara el documento.
  const png = pngSize(data);
  const size = png ?? jpegSize(data);
  return size?.width && size.height ? { type: png ? 'png' : 'jpg', data, ...size } : null;
}

function pngSize(data: Buffer) {
  if (data.length < 24 || data.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

/** Recorre los segmentos hasta el que declara las dimensiones (SOF). */
function jpegSize(data: Buffer) {
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 9 <= data.length && data[at] === 0xff) {
    const marker = data[at + 1];
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
    at += 2 + data.readUInt16BE(at + 2);
  }
  return null;
}
