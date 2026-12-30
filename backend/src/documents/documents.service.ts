import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AuditAction, DocumentReviewStatus, DocumentType, Prisma, ThesisStatus, UserRole } from '@prisma/client';
import { randomUUID } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { AccessUser, ThesisAccessService } from '../common/access/thesis-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import {
  FORMATS, REQUIRED_DOCUMENTS, SINGLE_SERIES, UPLOADS, canReviewType, canSeeType, detectFormat, documentScope, requirementState,
} from './document.rules';

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
const MANAGERS: UserRole[] = [UserRole.ADMIN, UserRole.COORDINATOR];
const CLOSED: ThesisStatus[] = [ThesisStatus.PUBLISHED, ThesisStatus.REJECTED];

export interface UploadOptions { type: DocumentType; replacesId?: string; changeNote?: string; isPublic?: boolean }

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ThesisAccessService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
  ) {}

  /** Guarda un archivo. Quien llama ya validó acceso y formato. */
  storeFile(key: string, file: Express.Multer.File) {
    return this.storage.put(key, file.buffer, file.mimetype);
  }

  signedUrl(key: string, fileName?: string) {
    return this.storage.signedUrl(key, fileName);
  }

  // ── Consulta ─────────────────────────────────────────────────────────────

  /** Una fila por documento, con su versión vigente y el historial de versiones. */
  async findByThesis(thesisWorkId: string, user: AccessUser) {
    await this.access.assertThesis(thesisWorkId, user, 'record');
    const work = await this.prisma.thesisWork.findUniqueOrThrow({ where: { id: thesisWorkId }, select: { status: true } });
    const rows = await this.prisma.document.findMany({
      where: { thesisWorkId, archivedAt: null, ...documentScope(user.role) },
      include: { _count: { select: { comments: true } } },
      orderBy: [{ createdAt: 'desc' }, { version: 'desc' }],
    });
    const people = await this.people(rows.flatMap((d) => [d.uploadedById, d.reviewedById]));
    const view = ({ fileKey: _key, fileUrl: _url, _count, ...d }: (typeof rows)[number]) => ({
      ...d,
      commentCount: _count.comments,
      uploadedBy: people.get(d.uploadedById) ?? null,
      reviewedBy: d.reviewedById ? people.get(d.reviewedById) ?? null : null,
    });

    const series = new Map<string, ReturnType<typeof view>[]>();
    for (const row of rows) series.set(row.seriesId, [...(series.get(row.seriesId) ?? []), view(row)]);
    const items = [...series.values()].map((versions) => {
      const [latest, ...previous] = versions.sort((a, b) => b.version - a.version);
      return { ...latest, previous, canReview: latest.reviewStatus !== 'APPROVED' && canReviewType(user.role, latest.type) };
    });
    const required = REQUIRED_DOCUMENTS.filter((r) => canSeeType(user.role, r.type)).map((r) => ({
      type: r.type, label: r.label, hint: r.hint,
      state: requirementState(r, work.status, items.find((i) => i.type === r.type)),
    }));
    return { items, required, uploadTypes: CLOSED.includes(work.status) ? [] : UPLOADS[user.role] ?? [] };
  }

  async getSignedDownloadUrl(id: string, thesisWorkId: string, user: AccessUser) {
    const doc = await this.visible(id, thesisWorkId, user);
    await this.audit.log(user.id, AuditAction.FILE_DOWNLOAD, 'Document', id, undefined, { name: doc.name, version: doc.version, thesisWorkId });
    return this.signedUrl(doc.fileKey, doc.name);
  }

  // ── Carga y versiones ────────────────────────────────────────────────────

  async upload(thesisWorkId: string, file: Express.Multer.File, options: UploadOptions, user: AccessUser) {
    // Todas las validaciones ocurren ANTES de escribir en el almacenamiento.
    await this.access.assertThesis(thesisWorkId, user, 'record');
    if (!file) throw new BadRequestException('Adjunta un archivo');
    const previous = options.replacesId ? await this.visible(options.replacesId, thesisWorkId, user) : null;
    const type = previous?.type ?? options.type;
    if (!Object.values(DocumentType).includes(type)) throw new BadRequestException('Tipo de documento no válido');
    if (!UPLOADS[user.role]?.includes(type)) throw new ForbiddenException('Tu rol no puede subir este tipo de documento');

    const { status } = await this.prisma.thesisWork.findUniqueOrThrow({ where: { id: thesisWorkId }, select: { status: true } });
    if (CLOSED.includes(status) && user.role !== UserRole.ADMIN) throw new BadRequestException('El trabajo está cerrado: ya no admite documentos');
    if (type === DocumentType.DRAFT && status === ThesisStatus.DRAFT_UNDER_REVIEW && user.role === UserRole.STUDENT) {
      throw new BadRequestException('Dirección está revisando tu anteproyecto. Podrás subir otra versión si te pide correcciones');
    }

    const format = FORMATS[file.mimetype];
    if (!format) throw new BadRequestException('Formato no permitido. Usa PDF, Word, Excel, PowerPoint o una imagen (PNG, JPG, WEBP)');
    if (file.size > MAX_DOCUMENT_BYTES) throw new BadRequestException('El archivo supera el máximo de 25 MB');
    if (detectFormat(file.buffer) !== format.magic) throw new BadRequestException('El contenido del archivo no corresponde a su formato');
    if (type === DocumentType.FINAL_WORK && format.ext !== 'pdf') throw new BadRequestException('El trabajo final se entrega en PDF');

    const seriesOf = previous ? { seriesId: previous.seriesId } : SINGLE_SERIES.includes(type) ? { thesisWorkId, type } : null;
    const last = seriesOf
      ? await this.prisma.document.findFirst({ where: seriesOf, orderBy: { version: 'desc' }, select: { seriesId: true, version: true } })
      : null;

    // multer entrega el nombre en latin1; sin esto se dañan las tildes.
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 200);
    const key = `${thesisWorkId}/${type.toLowerCase()}/${randomUUID()}.${format.ext}`;
    await this.storeFile(key, file);

    const doc = await this.prisma.document.create({
      data: {
        thesisWorkId, type, name, fileUrl: key, fileKey: key, fileSize: file.size, mimeType: file.mimetype,
        uploadedById: user.id, changeNote: options.changeNote?.trim() || null,
        version: (last?.version ?? 0) + 1, ...(last ? { seriesId: last.seriesId } : {}),
        // Un documento institucional no espera revisión de nadie más.
        ...(MANAGERS.includes(user.role) || type === DocumentType.CERTIFICATE
          ? { reviewStatus: DocumentReviewStatus.APPROVED, reviewedById: user.id, reviewedAt: new Date() }
          : {}),
        isPublic: false,
      },
    }).catch((error) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Se subió otra versión al mismo tiempo. Actualiza la página e intenta de nuevo');
      }
      throw error;
    });
    await this.audit.log(user.id, AuditAction.FILE_UPLOAD, 'Document', doc.id, undefined, { name, type, version: doc.version, thesisWorkId });
    this.events.emit('document.uploaded', { document: doc, actor: user });
    if (options.isPublic) return this.setVisibility(doc.id, thesisWorkId, true, user);
    return doc;
  }

  // ── Revisión y comentarios ───────────────────────────────────────────────

  async review(id: string, thesisWorkId: string, status: DocumentReviewStatus, note: string | undefined, user: AccessUser) {
    const doc = await this.visible(id, thesisWorkId, user);
    if (!canReviewType(user.role, doc.type)) throw new ForbiddenException('Tu rol no revisa este tipo de documento');
    if (status === DocumentReviewStatus.PENDING) throw new BadRequestException('Aprueba el documento o pide cambios');
    if (doc.reviewStatus === DocumentReviewStatus.APPROVED && doc.isPublic) throw new BadRequestException('El documento ya es público');
    const reviewNote = note?.trim() || null;
    if (status === DocumentReviewStatus.CHANGES_REQUESTED && (reviewNote?.length ?? 0) < 10) {
      throw new BadRequestException('Explica qué debe corregir el estudiante (mínimo 10 caracteres)');
    }
    await this.assertLatest(doc);

    const updated = await this.prisma.document.update({
      where: { id },
      data: { reviewStatus: status, reviewNote, reviewedById: user.id, reviewedAt: new Date() },
    });
    await this.audit.log(user.id, AuditAction.UPDATE, 'Document.review', id, { reviewStatus: doc.reviewStatus }, { reviewStatus: status, reviewNote, thesisWorkId });
    this.events.emit('document.reviewed', { document: updated });
    return updated;
  }

  async comments(id: string, thesisWorkId: string, user: AccessUser) {
    const doc = await this.visible(id, thesisWorkId, user);
    const rows = await this.prisma.documentComment.findMany({
      where: { document: { seriesId: doc.seriesId } },
      include: { author: { select: { id: true, firstName: true, lastName: true, role: true } }, document: { select: { version: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(({ document, ...c }) => ({ ...c, version: document.version }));
  }

  async comment(id: string, thesisWorkId: string, content: string, user: AccessUser) {
    const doc = await this.visible(id, thesisWorkId, user);
    const comment = await this.prisma.documentComment.create({
      data: { documentId: id, authorId: user.id, content: content.trim() },
      include: { author: { select: { id: true, firstName: true, lastName: true, role: true } } },
    });
    this.events.emit('document.commented', { document: doc, actor: user });
    return { ...comment, version: doc.version };
  }

  // ── Publicación y archivo ────────────────────────────────────────────────

  /** Solo el trabajo final aprobado puede ser público, y con autorización del autor. */
  async setVisibility(id: string, thesisWorkId: string, isPublic: boolean, user: AccessUser) {
    if (!MANAGERS.includes(user.role)) throw new ForbiddenException('Solo Coordinación decide qué documento es público');
    const doc = await this.visible(id, thesisWorkId, user);
    if (isPublic) {
      if (doc.type !== DocumentType.FINAL_WORK) throw new BadRequestException('Solo el trabajo final puede ser público');
      if (doc.reviewStatus !== DocumentReviewStatus.APPROVED) throw new BadRequestException('El documento debe estar aprobado');
      const work = await this.prisma.thesisWork.findUniqueOrThrow({ where: { id: thesisWorkId }, select: { publicationAuthorizedAt: true } });
      if (!work.publicationAuthorizedAt) throw new BadRequestException('El estudiante aún no autoriza la publicación');
      await this.assertLatest(doc);
    }
    const [, updated] = await this.prisma.$transaction([
      this.prisma.document.updateMany({ where: { seriesId: doc.seriesId, id: { not: id } }, data: { isPublic: false } }),
      this.prisma.document.update({ where: { id }, data: { isPublic } }),
    ]);
    await this.audit.log(user.id, AuditAction.UPDATE, 'Document.visibility', id, { isPublic: doc.isPublic }, { isPublic, thesisWorkId });
    return updated;
  }

  /** Nunca se borra: se archiva y el archivo se conserva. */
  async archive(id: string, thesisWorkId: string, user: AccessUser) {
    const doc = await this.visible(id, thesisWorkId, user);
    if (!MANAGERS.includes(user.role)) {
      if (doc.uploadedById !== user.id) throw new ForbiddenException('No puedes retirar este documento');
      if (doc.reviewStatus !== DocumentReviewStatus.PENDING) {
        throw new BadRequestException('Este documento ya fue revisado y forma parte del expediente. Sube una versión nueva');
      }
    }
    if (doc.isPublic) throw new BadRequestException('Quita primero la publicación del documento');
    await this.prisma.document.update({ where: { id }, data: { archivedAt: new Date(), archivedById: user.id } });
    await this.audit.log(user.id, AuditAction.DELETE, 'Document', id, { name: doc.name, version: doc.version }, { archived: true, thesisWorkId });
    return { archived: true };
  }

  // ── Internos ─────────────────────────────────────────────────────────────

  private async visible(id: string, thesisWorkId: string, user: AccessUser) {
    await this.access.assertThesis(thesisWorkId, user, 'record');
    const doc = await this.prisma.document.findFirst({ where: { id, thesisWorkId, archivedAt: null } });
    if (!doc || !canSeeType(user.role, doc.type)) throw new NotFoundException('Documento no encontrado');
    return doc;
  }

  private async assertLatest(doc: { id: string; seriesId: string; version: number }) {
    const newer = await this.prisma.document.count({ where: { seriesId: doc.seriesId, version: { gt: doc.version }, archivedAt: null } });
    if (newer) throw new BadRequestException('Hay una versión más reciente de este documento');
  }

  private async people(ids: (string | null)[]) {
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(ids.filter(Boolean) as string[])] } },
      select: { id: true, firstName: true, lastName: true, role: true },
    });
    return new Map(users.map((u) => [u.id, u]));
  }
}
