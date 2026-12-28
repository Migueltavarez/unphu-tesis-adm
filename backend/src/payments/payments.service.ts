import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction, PaymentStatus, ThesisStatus } from '@prisma/client';
import { WorkflowService } from '../workflow/workflow.service';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workflow: WorkflowService,
  ) {}

  // ─── Cobros: digita el monto y envía a Caja ─────────────────
  async setAmount(thesisWorkId: string, amount: number, cobrosUserId: string, notes?: string) {
    const work = await this.prisma.thesisWork.findUnique({ where: { id: thesisWorkId } });
    if (!work) throw new NotFoundException('Trabajo de grado no encontrado');

    if (work.status !== ThesisStatus.REGISTERED) {
      throw new BadRequestException('El trabajo debe estar en estado REGISTERED para fijar el monto');
    }

    const data = { amount, status: PaymentStatus.PENDING, amountSetById: cobrosUserId, amountSetAt: new Date(), notes, rejectionReason: null };
    return this.workflow.change(
      {
        thesisWorkId, from: ThesisStatus.REGISTERED, to: ThesisStatus.CAJA_PENDING, actorId: cobrosUserId,
        notes: `Monto fijado: RD$ ${amount.toFixed(2)}`,
      },
      (tx) => tx.payment.upsert({ where: { thesisWorkId }, update: data, create: { thesisWorkId, ...data } }),
    );
  }

  // ─── Caja: confirma que se recibió el efectivo ───────────────
  async confirmByCaja(thesisWorkId: string, cajaUserId: string, notes?: string) {
    const payment = await this.prisma.payment.findUnique({ where: { thesisWorkId } });
    if (!payment) throw new NotFoundException('Registro de pago no encontrado');

    const work = await this.prisma.thesisWork.findUnique({ where: { id: thesisWorkId } });
    if (work?.status !== ThesisStatus.CAJA_PENDING) {
      throw new BadRequestException('El trabajo debe estar en estado CAJA_PENDING para confirmar el pago');
    }

    return this.workflow.change(
      {
        thesisWorkId, from: ThesisStatus.CAJA_PENDING, to: ThesisStatus.PAYMENT_CONFIRMED, actorId: cajaUserId,
        notes: notes ?? 'Pago confirmado por Caja',
      },
      async (tx) => {
        const updated = await tx.payment.update({
          where: { thesisWorkId },
          data: { status: PaymentStatus.CONFIRMED, confirmedById: cajaUserId, confirmedAt: new Date(), notes },
        });
        await tx.auditLog.create({
          data: {
            userId: cajaUserId, action: AuditAction.PAYMENT_CONFIRM, entity: 'Payment', entityId: payment.id,
            newValues: { amount: Number(payment.amount), thesisWorkId },
          },
        });
        return updated;
      },
    );
  }

  // ─── Devolver a Cobros ───────────────────────────────────────
  async reject(thesisWorkId: string, userId: string, reason: string) {
    const payment = await this.prisma.payment.findUnique({ where: { thesisWorkId } });
    if (!payment) throw new NotFoundException('Pago no encontrado');

    const work = await this.prisma.thesisWork.findUnique({ where: { id: thesisWorkId }, select: { status: true } });
    if (!([ThesisStatus.CAJA_PENDING, ThesisStatus.PAYMENT_CONFIRMED] as ThesisStatus[]).includes(work.status)) {
      throw new BadRequestException('El pago solo se puede devolver mientras el trabajo está en Caja o recién pagado');
    }

    return this.workflow.change(
      { thesisWorkId, from: work.status, to: ThesisStatus.REGISTERED, actorId: userId, notes: `Pago devuelto a Cobros: ${reason}` },
      (tx) => tx.payment.update({
        where: { thesisWorkId },
        data: { status: PaymentStatus.REJECTED, rejectionReason: reason, confirmedAt: null, confirmedById: null },
      }),
    );
  }

  async findByThesis(thesisWorkId: string) {
    return this.prisma.payment.findUnique({ where: { thesisWorkId } });
  }

  async findAll(status?: PaymentStatus) {
    return this.prisma.payment.findMany({
      where: status ? { status } : undefined,
      include: {
        thesisWork: {
          include: {
            student: {
              include: {
                user: { select: { firstName: true, lastName: true, email: true } },
                career: { select: { name: true, code: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async exportCsv(): Promise<string> {
    const payments = await this.findAll();
    const escape = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Estudiante', 'Matrícula', 'Carrera', 'Título del trabajo', 'Monto (RD$)', 'Estado', 'Fecha fijación monto', 'Fecha confirmación'].join(',');
    const rows = payments.map((p) => {
      const student = (p.thesisWork as any)?.student;
      return [
        escape(`${student?.user?.firstName ?? ''} ${student?.user?.lastName ?? ''}`.trim()),
        escape(student?.matricula ?? ''),
        escape(student?.career?.name ?? ''),
        escape((p.thesisWork as any)?.title ?? ''),
        escape(Number(p.amount).toFixed(2)),
        escape(p.status),
        escape(p.amountSetAt ? (p.amountSetAt as Date).toISOString().slice(0, 10) : ''),
        escape(p.confirmedAt ? (p.confirmedAt as Date).toISOString().slice(0, 10) : ''),
      ].join(',');
    });
    return [header, ...rows].join('\n');
  }
}
