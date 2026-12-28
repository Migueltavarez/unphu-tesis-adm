import { Injectable, Logger } from '@nestjs/common';
import { OnEvent, EventEmitter2 } from '@nestjs/event-emitter';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { noticesFor } from './status-notices';
import { PrismaService } from '../prisma/prisma.service';

const CONTACT = { id: true, firstName: true, lastName: true, email: true } as const;

/** Los textos de las personas (títulos, motivos, nombres) nunca entran como HTML en un correo. */
export const esc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Hora de Santo Domingo, sin importar la zona del servidor. */
export const formatDateTime = (date: Date | string) =>
  new Date(date).toLocaleString('es-DO', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Santo_Domingo' });

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private transporter: nodemailer.Transporter;
  private smtpWarned = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
  ) {
    this.transporter = nodemailer.createTransport({
      host: this.configService.get('SMTP_HOST', 'smtp.gmail.com'),
      port: this.configService.get<number>('SMTP_PORT', 587),
      secure: this.configService.get('SMTP_SECURE', 'false') === 'true',
      auth: {
        user: this.configService.get('SMTP_USER'),
        pass: this.configService.get('SMTP_PASS'),
      },
    });
  }

  async sendInApp(userId: string, title: string, message: string, type: string, metadata?: any) {
    const notification = await this.prisma.notification.create({
      data: { userId, title, message, type, metadata },
    });
    this.eventEmitter.emit('notification.push', notification);
    return notification;
  }

  async sendEmail(to: string, subject: string, html: string) {
    const user = this.configService.get<string>('SMTP_USER', '');
    if (!user || user.startsWith('tu-cuenta')) {
      if (!this.smtpWarned) this.logger.warn('SMTP sin configurar: los avisos solo llegan dentro de la plataforma');
      this.smtpWarned = true;
      return;
    }
    try {
      await this.transporter.sendMail({
        from: this.configService.get('EMAIL_FROM', 'UNPHU Tesis <noreply@unphu.edu.do>'),
        to,
        subject,
        html,
      });
    } catch (err) {
      this.logger.error(`No se pudo enviar el correo "${subject}": ${(err as Error).message}`);
    }
  }

  async getAll(userId: string, page = 1, limit = 20, type?: string) {
    const where: any = { userId };
    if (type) where.type = type;
    const [notifications, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.notification.count({ where }),
    ]);
    return { data: notifications, total, page, limit };
  }

  async getUnread(userId: string) {
    return this.prisma.notification.findMany({
      where: { userId, isRead: false },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async markRead(id: string, userId: string) {
    return this.prisma.notification.updateMany({
      where: { id, userId },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async markAllRead(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
  }

  // ── Event listeners ──────────────────────────────────────

  @OnEvent('user.registered')
  async onUserRegistered({ user, verifyToken }: any) {
    const frontendUrl = this.configService.get('FRONTEND_URL', 'http://localhost:3000');
    await this.sendEmail(
      user.email,
      '🎓 Bienvenido a UNPHU Gestión de Tesis',
      this.emailTemplate(
        '¡Bienvenido!',
        `Hola ${esc(user.firstName)},<br><br>
        Tu cuenta ha sido creada exitosamente en la plataforma de gestión de tesis de la UNPHU.<br><br>
        Puedes verificar tu correo haciendo clic en el siguiente enlace:<br>
        <a href="${frontendUrl}/verify-email?token=${verifyToken}" style="color:#1a3a5c">Verificar correo electrónico</a><br><br>
        Si no creaste esta cuenta, ignora este mensaje.`,
      ),
    );
  }

  @OnEvent('user.verify-email')
  async onVerifyEmail({ user, verifyToken }: any) {
    await this.sendEmail(user.email, 'Verifica tu correo – UNPHU', this.emailTemplate('Verifica tu correo',
      `Hola ${esc(user.firstName)},<br><br>${this.button(`/verify-email?token=${verifyToken}`, 'Verificar correo electrónico')}`));
  }

  @OnEvent('thesis.reminder')
  async onReminder({ thesisWorkId, title, userId, message }: any) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: CONTACT });
    if (user) {
      await this.deliver(user, { type: 'REMINDER', title: 'Recordatorio de Coordinación', message: `${message} ("${title}")`, email: true }, { thesisWorkId });
    }
  }

  @OnEvent('user.forgot-password')
  async onForgotPassword({ user, resetToken }: any) {
    const frontendUrl = this.configService.get('FRONTEND_URL', 'http://localhost:3000');
    await this.sendEmail(
      user.email,
      '🔑 Recuperación de contraseña – UNPHU',
      this.emailTemplate(
        'Recuperar contraseña',
        `Hola ${esc(user.firstName)},<br><br>
        Recibimos una solicitud para restablecer la contraseña de tu cuenta.<br><br>
        Haz clic en el siguiente enlace para crear una nueva contraseña
        (válido por <strong>2 horas</strong>):<br><br>
        <a href="${frontendUrl}/reset-password?token=${resetToken}"
           style="display:inline-block;background:#1a3a5c;color:white;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
          Restablecer contraseña
        </a><br><br>
        Si no solicitaste este cambio, ignora este mensaje. Tu contraseña permanecerá sin cambios.`,
      ),
    );
  }

  @OnEvent('thesis.created')
  async onThesisCreated({ thesisWork }: any) {
    const studentUser = thesisWork.student?.user;
    if (studentUser) {
      await this.sendInApp(
        thesisWork.student.userId,
        'Postulación recibida',
        `Tu postulación para "${thesisWork.title}" ha sido recibida exitosamente.`,
        'THESIS_CREATED',
        { thesisWorkId: thesisWork.id },
      );
      await this.sendEmail(
        studentUser.email,
        '📋 Postulación de Tesis Recibida – UNPHU',
        this.emailTemplate(
          'Postulación Recibida',
          `Hola ${esc(studentUser.firstName)},<br><br>
          Tu postulación para el trabajo de grado <strong>"${esc(thesisWork.title)}"</strong> ha sido recibida exitosamente.<br><br>
          El proceso de validación académica comenzará pronto. Te notificaremos el estado.`,
        ),
      );
    }
  }

  // ── Cambios de estado: cada uno avisa a quien espera y a quien le toca ──

  @OnEvent('thesis.status-changed')
  async onStatusChanged({ thesisWorkId, oldStatus, newStatus, actorId, notes }: any) {
    const work = await this.prisma.thesisWork.findUnique({
      where: { id: thesisWorkId },
      select: {
        title: true,
        student: { select: { user: { select: CONTACT } } },
        advisor: { select: { user: { select: CONTACT } } },
        payment: { select: { amount: true } },
        presentation: { select: { scheduledAt: true, location: true, jurors: { select: { user: { select: CONTACT } } }, grades: { select: { evaluatorId: true } } } },
      },
    });
    if (!work?.student) return;
    const student = work.student.user;
    const advisor = work.advisor?.user;
    const p = work.presentation;
    const notices = noticesFor(newStatus, {
      title: work.title, from: oldStatus, notes,
      studentName: `${student.firstName} ${student.lastName}`,
      advisorName: advisor ? `${advisor.firstName} ${advisor.lastName}` : null,
      amount: work.payment ? `RD$ ${Number(work.payment.amount).toLocaleString('es-DO', { minimumFractionDigits: 2 })}` : null,
      defense: p ? `${formatDateTime(p.scheduledAt)}${p.location ? ` en ${p.location}` : ''}` : null,
    });

    for (const n of notices) {
      const people =
        n.to === 'student' ? [student]
        : n.to === 'advisor' ? (advisor ? [advisor] : [])
        : n.to === 'jury' ? (p?.jurors ?? []).map((j) => j.user).filter((u) => !p.grades.some((g) => g.evaluatorId === u.id))
        : await this.prisma.user.findMany({ where: { role: n.to, isActive: true }, select: CONTACT });
      for (const user of people) {
        if (user.id === actorId) continue; // quien lo hizo ya lo sabe
        await this.deliver(user, n, { thesisWorkId, oldStatus, newStatus });
      }
    }
  }

  /** Notificación interna y, si corresponde, correo con el mismo contenido. */
  async deliver(
    user: { id: string; firstName: string; email: string },
    n: { type: string; title: string; message: string; email?: boolean },
    metadata: Record<string, unknown>,
  ) {
    await this.sendInApp(user.id, n.title, n.message, n.type, metadata);
    if (n.email) {
      await this.sendEmail(user.email, `${n.title} – UNPHU`, this.emailTemplate(n.title,
        `Hola ${esc(user.firstName)},<br><br>${esc(n.message)}<br><br>${this.button('/dashboard', 'Entrar a la plataforma')}`));
    }
  }

  private button(path: string, label: string) {
    const base = this.configService.get('FRONTEND_URL', 'http://localhost:3000');
    return `<a href="${base}${path}" style="color:#1a3a5c;font-weight:bold">${label}</a>`;
  }

  // ── Documentos, defensa y publicación ────────────────────────────────────

  private participants(thesisWorkId: string) {
    return this.prisma.thesisWork.findUnique({
      where: { id: thesisWorkId },
      select: {
        title: true, status: true,
        student: { select: { user: { select: CONTACT } } },
        advisor: { select: { user: { select: CONTACT } } },
        presentation: { select: { scheduledAt: true, location: true, jurors: { select: { user: { select: CONTACT } } } } },
      },
    });
  }

  @OnEvent('document.uploaded')
  async onDocumentUploaded({ document, actor }: any) {
    const work = await this.participants(document.thesisWorkId);
    if (!work?.student) return;
    const student = work.student.user;
    const byStudent = actor.id === student.id;
    const reviewer = work.advisor?.user;
    const target = byStudent ? reviewer : student;
    // El anteproyecto llega a Dirección cuando el estudiante lo envía a revisión.
    if (!target || (byStudent && document.type === 'DRAFT')) return;
    const version = document.version > 1 ? ` (versión ${document.version})` : '';
    await this.deliver(target, {
      type: 'DOCUMENT_UPLOADED',
      title: byStudent ? 'Documento por revisar' : 'Nuevo documento en tu expediente',
      message: `${byStudent ? `${student.firstName} ${student.lastName} subió` : 'Se agregó'} "${document.name}"${version} en "${work.title}".`,
    }, { thesisWorkId: document.thesisWorkId, documentId: document.id });
  }

  @OnEvent('document.reviewed')
  async onDocumentReviewed({ document }: any) {
    const work = await this.participants(document.thesisWorkId);
    if (!work?.student) return;
    const approved = document.reviewStatus === 'APPROVED';
    await this.deliver(work.student.user, {
      type: approved ? 'DOCUMENT_APPROVED' : 'DOCUMENT_CHANGES_REQUESTED',
      title: approved ? 'Documento aprobado' : 'Debes corregir un documento',
      message: approved ? `"${document.name}" fue aprobado.` : `"${document.name}": ${document.reviewNote}`,
      email: !approved,
    }, { thesisWorkId: document.thesisWorkId, documentId: document.id });
  }

  @OnEvent('document.commented')
  async onDocumentCommented({ document, actor }: any) {
    const work = await this.participants(document.thesisWorkId);
    for (const user of [work?.student?.user, work?.advisor?.user]) {
      if (!user || user.id === actor.id) continue;
      await this.deliver(user, { type: 'DOCUMENT_COMMENT', title: 'Comentario en un documento', message: `Hay un comentario nuevo en "${document.name}".` },
        { thesisWorkId: document.thesisWorkId, documentId: document.id });
    }
  }

  @OnEvent('presentation.rescheduled')
  async onPresentationRescheduled({ thesisWorkId }: any) {
    const work = await this.participants(thesisWorkId);
    if (!work?.presentation) return;
    const when = `${formatDateTime(work.presentation.scheduledAt)}${work.presentation.location ? ` en ${work.presentation.location}` : ''}`;
    for (const user of [work.student?.user, work.advisor?.user, ...work.presentation.jurors.map((j) => j.user)]) {
      if (user) {
        await this.deliver(user, { type: 'DEFENSE_SCHEDULED', title: 'La defensa cambió', message: `"${work.title}" se defenderá el ${when}.`, email: true }, { thesisWorkId });
      }
    }
  }

  @OnEvent('thesis.publication-authorized')
  async onPublicationAuthorized({ thesisWorkId }: any) {
    const work = await this.participants(thesisWorkId);
    if (!work) return;
    const staff = await this.prisma.user.findMany({ where: { role: 'COORDINATOR', isActive: true }, select: CONTACT });
    for (const user of staff) {
      await this.deliver(user, { type: 'ACTION_REQUIRED', title: 'Trabajo listo para publicar', message: `El autor autorizó publicar "${work.title}".` }, { thesisWorkId });
    }
  }

  @OnEvent('advance.submitted')
  async onAdvanceSubmitted({ advance }: any) {
    const thesisWork = await this.prisma.thesisWork.findUnique({
      where: { id: advance.thesisWorkId },
      include: {
        advisor: { include: { user: { select: { id: true, firstName: true, email: true } } } },
        student: { include: { user: { select: { firstName: true, lastName: true } } } },
      },
    });
    if (!thesisWork?.advisor) return;
    const advisorUser = thesisWork.advisor.user;
    const studentName = `${thesisWork.student?.user?.firstName} ${thesisWork.student?.user?.lastName}`.trim();
    await this.sendInApp(
      thesisWork.advisor.userId,
      'Nuevo avance enviado',
      `${studentName} envió un nuevo avance: "${advance.title}"`,
      'ADVANCE_SUBMITTED',
      { thesisWorkId: advance.thesisWorkId, advanceId: advance.id },
    );
    await this.sendEmail(
      advisorUser.email,
      '📤 Nuevo Avance de Tesis – UNPHU',
      this.emailTemplate(
        'Nuevo Avance Enviado',
        `Hola ${esc(advisorUser.firstName)},<br><br>
        Tu estudiante <strong>${esc(studentName)}</strong> ha enviado un nuevo avance:<br><br>
        <strong>"${esc(advance.title)}"</strong><br><br>
        Ingresa al sistema para revisar y dar retroalimentación.`,
      ),
    );
  }

  // ── Retroalimentación: el estudiante se entera de cada revisión ────────

  private async studentOf(thesisWorkId: string) {
    const work = await this.prisma.thesisWork.findUnique({
      where: { id: thesisWorkId },
      select: { student: { select: { userId: true, user: { select: { firstName: true, email: true } } } } },
    });
    return work?.student ?? null;
  }

  @OnEvent('advance.reviewed')
  async onAdvanceReviewed({ advance, status, itemsCount }: any) {
    const student = await this.studentOf(advance.thesisWorkId);
    if (!student) return;
    const frontendUrl = this.configService.get('FRONTEND_URL', 'http://localhost:3000');
    const approved = status === 'APPROVED';
    const n = itemsCount ?? 0;
    const obs = `${n} ${n === 1 ? 'observación' : 'observaciones'}`;
    const title = approved ? 'Avance aprobado' : 'Tu asesor pidió cambios';
    const message = approved
      ? `Tu asesor aprobó el avance "${advance.title}".${n ? ` Dejó ${obs} para tener en cuenta.` : ''}`
      : `Tu asesor revisó "${advance.title}"${n ? ` y dejó ${obs} por resolver` : ''}.`;
    await this.sendInApp(student.userId, title, message, approved ? 'ADVANCE_APPROVED' : 'ADVANCE_CHANGES_REQUESTED', {
      thesisWorkId: advance.thesisWorkId, advanceId: advance.id, itemsCount: n,
    });
    await this.sendEmail(
      student.user.email,
      approved ? '✅ Avance aprobado – UNPHU' : '📝 Tu asesor pidió cambios – UNPHU',
      this.emailTemplate(title, `Hola ${esc(student.user.firstName)},<br><br>${esc(message)}<br><br>
        <a href="${frontendUrl}/dashboard/student/advances" style="color:#1a3a5c">Ver la retroalimentación</a>`),
    );
  }

  @OnEvent('feedback.added')
  async onFeedbackAdded({ thesisWorkId, advanceTitle, count }: any) {
    const student = await this.studentOf(thesisWorkId);
    if (!student) return;
    await this.sendInApp(
      student.userId,
      'Nuevas observaciones',
      `Tu asesor agregó ${count} ${count === 1 ? 'observación' : 'observaciones'} a "${advanceTitle}".`,
      'FEEDBACK_ADDED',
      { thesisWorkId },
    );
  }

  @OnEvent('feedback.reopened')
  async onFeedbackReopened({ item, note, studentUserId }: any) {
    await this.sendInApp(
      studentUserId,
      'Observación reabierta',
      `Tu asesor reabrió una observación: "${String(item.text).slice(0, 80)}"${note ? ` — ${note}` : ''}.`,
      'FEEDBACK_REOPENED',
      { thesisWorkId: item.thesisWorkId, feedbackItemId: item.id },
    );
  }

  @OnEvent('thesis.advisor-changed')
  async onAdvisorChanged({ thesisWorkId, title, reason, studentUserId, fromUserId, toUserId, fromName, toName }: any) {
    const meta = { thesisWorkId };
    // Traspaso: el nuevo asesor recibe un resumen de lo pendiente.
    const [openFeedback, pendingAdvances, pendingExtensions] = await Promise.all([
      this.prisma.feedbackItem.count({ where: { thesisWorkId, status: 'OPEN' } }),
      this.prisma.advance.count({ where: { thesisWorkId, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } } }),
      this.prisma.extensionRequest.count({ where: { thesisWorkId, status: 'PENDING_ADVISOR' } }),
    ]);
    const pend = [
      pendingAdvances && `${pendingAdvances} avance${pendingAdvances === 1 ? '' : 's'} por revisar`,
      pendingExtensions && `${pendingExtensions === 1 ? '1 prórroga' : `${pendingExtensions} prórrogas`} por avalar`,
      openFeedback && `${openFeedback === 1 ? '1 observación abierta' : `${openFeedback} observaciones abiertas`}`,
    ].filter(Boolean).join(', ');
    await this.sendInApp(toUserId, 'Nuevo trabajo asignado',
      `Ahora eres asesor de "${title}"${fromName ? ` (antes: ${fromName})` : ''}. Tienes todo su historial.${pend ? ` Pendiente: ${pend}.` : ''}`,
      'ADVISOR_CHANGED', meta);
    if (studentUserId) {
      await this.sendInApp(studentUserId, 'Cambio de asesor',
        `Tu nuevo asesor es ${toName}. Conserva todo el historial de tu trabajo. Motivo: ${reason}`, 'ADVISOR_CHANGED', meta);
    }
    if (fromUserId) {
      await this.sendInApp(fromUserId, 'Trabajo reasignado',
        `"${title}" fue reasignado a ${toName}. Motivo: ${reason}`, 'ADVISOR_CHANGED', meta);
    }
  }

  @OnEvent('meeting.scheduled')
  async onMeetingScheduled({ meeting, thesisWork }: any) {
    const studentUser = thesisWork.student?.user;
    if (!studentUser) return;
    const date = formatDateTime(meeting.scheduledAt);
    await this.sendInApp(
      thesisWork.student.userId,
      'Reunión programada',
      `Tu asesor programó una reunión para el ${date}${meeting.location ? ` en ${meeting.location}` : ''}.`,
      'MEETING_SCHEDULED',
      { thesisWorkId: thesisWork.id, meetingId: meeting.id },
    );
    await this.sendEmail(
      studentUser.email,
      '📅 Reunión de Asesoría Programada – UNPHU',
      this.emailTemplate(
        'Reunión de Asesoría Programada',
        `Hola ${esc(studentUser.firstName)},<br><br>
        Tu asesor <strong>${esc(thesisWork.advisor?.user?.firstName)} ${esc(thesisWork.advisor?.user?.lastName)}</strong>
        ha programado una reunión contigo:<br><br>
        <strong>Fecha:</strong> ${date}<br>
        ${meeting.location ? `<strong>Lugar:</strong> ${esc(meeting.location)}<br>` : ''}
        ${meeting.virtualLink ? `<strong>Enlace:</strong> <a href="${esc(meeting.virtualLink)}">${esc(meeting.virtualLink)}</a><br>` : ''}
        ${meeting.agenda ? `<br><strong>Agenda:</strong><br>${esc(meeting.agenda)}` : ''}`,
      ),
    );
  }

  private emailTemplate(title: string, content: string): string {
    return `
    <!DOCTYPE html>
    <html>
    <head><meta charset="UTF-8"><style>
      body { font-family: Arial, sans-serif; background: #f5f5f5; margin: 0; padding: 20px; }
      .container { max-width: 600px; margin: 0 auto; background: white; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
      .header { background: #1a3a5c; color: white; padding: 24px; text-align: center; }
      .header h1 { margin: 0; font-size: 22px; }
      .body { padding: 32px; color: #333; line-height: 1.6; }
      .footer { background: #f0f0f0; padding: 16px; text-align: center; font-size: 12px; color: #888; }
    </style></head>
    <body>
      <div class="container">
        <div class="header">
          <h1>🎓 UNPHU – Gestión de Tesis</h1>
          <p style="margin:4px 0;opacity:0.8">Facultad de Ingeniería</p>
        </div>
        <div class="body">
          <h2>${title}</h2>
          <p>${content}</p>
          <p>Si tienes dudas, contacta a la coordinación de tesis.</p>
        </div>
        <div class="footer">Universidad Nacional Pedro Henríquez Ureña (UNPHU)<br>Este es un correo automático, por favor no responder.</div>
      </div>
    </body>
    </html>`;
  }
}
