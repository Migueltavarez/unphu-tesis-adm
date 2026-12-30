import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHmac, timingSafeEqual } from 'crypto';
import { createReadStream } from 'fs';
import { mkdir, stat, writeFile } from 'fs/promises';
import { dirname, resolve, sep } from 'path';

const LINK_SECONDS = 3600;

/**
 * Almacenamiento de archivos. Usa Cloudflare R2 si está configurado; si no,
 * una carpeta privada del servidor (UPLOAD_DIR) que nunca se sirve como
 * estática: se descarga con un enlace firmado que vence en una hora.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  readonly driver: 'r2' | 'local';
  private readonly bucket: string;
  private readonly root: string;
  private readonly s3?: S3Client;

  constructor(private readonly config: ConfigService) {
    const account = this.config.get<string>('R2_ACCOUNT_ID', '');
    const configured = !!account && !account.startsWith('tu_') && !!this.config.get('R2_ACCESS_KEY_ID') && !!this.config.get('R2_SECRET_ACCESS_KEY');
    this.driver = configured ? 'r2' : 'local';
    this.bucket = this.config.get('R2_BUCKET_NAME', 'unphu-tesis-docs');
    this.root = resolve(this.config.get('UPLOAD_DIR', './storage'));
    if (configured) {
      this.s3 = new S3Client({
        region: 'auto',
        endpoint: `https://${account}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: this.config.get('R2_ACCESS_KEY_ID', ''),
          secretAccessKey: this.config.get('R2_SECRET_ACCESS_KEY', ''),
        },
      });
    } else {
      this.logger.warn(`Cloudflare R2 sin configurar: los archivos se guardan en ${this.root}`);
    }
  }

  async put(key: string, body: Buffer, contentType: string) {
    try {
      if (this.s3) {
        await this.s3.send(new PutObjectCommand({
          Bucket: this.bucket, Key: key, Body: body, ContentType: contentType, ContentLength: body.length,
        }));
      } else {
        const path = this.path(key);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, body, { flag: 'wx' }); // nunca sobrescribe
      }
    } catch (error) {
      this.logger.error(`No se pudo guardar ${key}: ${error}`);
      throw new ServiceUnavailableException('No se pudo guardar el archivo. Intenta de nuevo en unos minutos');
    }
  }

  async signedUrl(key: string, fileName?: string) {
    if (this.s3) {
      const disposition = fileName ? `inline; filename*=UTF-8''${encodeURIComponent(fileName)}` : undefined;
      const command = new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentDisposition: disposition });
      return { url: await getSignedUrl(this.s3, command, { expiresIn: LINK_SECONDS }), expiresIn: LINK_SECONDS };
    }
    const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
    const params = new URLSearchParams({ key, expires: String(expires), name: fileName ?? '' });
    params.set('signature', this.sign(key, expires, fileName ?? ''));
    return { url: `${this.publicBase()}/files?${params}`, expiresIn: LINK_SECONDS };
  }

  /** Abre un archivo local a partir de un enlace firmado y vigente. */
  async open(key: string, expires: number, name: string, signature: string) {
    const expected = Buffer.from(this.sign(key, expires, name));
    const given = Buffer.from(String(signature));
    const valid = expected.length === given.length && timingSafeEqual(expected, given);
    if (this.driver !== 'local' || !valid || !(expires > Date.now() / 1000)) {
      throw new NotFoundException('El enlace venció o no es válido. Vuelve a abrir el documento');
    }
    const path = this.path(key);
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) throw new NotFoundException('El archivo no se encuentra en el servidor');
    return { stream: createReadStream(path), size: info.size };
  }

  private publicBase() {
    return this.config.get<string>('API_PUBLIC_URL') || `http://localhost:${this.config.get('PORT', 3001)}/api/v1`;
  }

  private sign(key: string, expires: number, name: string) {
    // Prefijo propio: una firma de archivo no sirve como token de sesión.
    return createHmac('sha256', `files:${this.config.get('JWT_SECRET')}`).update(JSON.stringify([key, expires, name])).digest('hex');
  }

  private path(key: string) {
    const path = resolve(this.root, key);
    if (!path.startsWith(this.root + sep)) throw new NotFoundException('Archivo no encontrado');
    return path;
  }
}
