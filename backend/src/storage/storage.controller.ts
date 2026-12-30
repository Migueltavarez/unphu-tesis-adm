import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Response } from 'express';
import { pipeline } from 'stream/promises';
import { Public } from '../common/decorators/public.decorator';
import { StorageService } from './storage.service';

const TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
};

/** Descarga de archivos locales. El permiso se comprobó al firmar el enlace. */
@ApiExcludeController()
@Controller('files')
export class StorageController {
  constructor(private readonly storage: StorageService) {}

  @Public()
  @Get()
  async download(
    @Query('key') key: string,
    @Query('expires') expires: string,
    @Query('name') name: string,
    @Query('signature') signature: string,
    @Res() res: Response,
  ) {
    const { stream, size } = await this.storage.open(String(key), Number(expires), String(name ?? ''), signature);
    const type = TYPES[String(key).split('.').pop() ?? ''];
    res.setHeader('Content-Type', type ?? 'application/octet-stream');
    res.setHeader('Content-Length', size);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `${type ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name || 'documento')}`);
    await pipeline(stream, res).catch(() => res.destroy());
  }
}
