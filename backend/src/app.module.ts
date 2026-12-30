import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { RateLimitGuard } from './common/guards/rate-limit.guard';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';
import { HealthController } from './health.controller';
import { ThrottlerModule } from '@nestjs/throttler';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './prisma/prisma.module';
import { AccessModule } from './common/access/access.module';
import { WorkflowModule } from './workflow/workflow.module';
import { StorageModule } from './storage/storage.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { StudentsModule } from './students/students.module';
import { AdvisorsModule } from './advisors/advisors.module';
import { CareersModule } from './careers/careers.module';
import { ThesisWorksModule } from './thesis-works/thesis-works.module';
import { PaymentsModule } from './payments/payments.module';
import { AdvancesModule } from './advances/advances.module';
import { PresentationsModule } from './presentations/presentations.module';
import { DocumentsModule } from './documents/documents.module';
import { RepositoryModule } from './repository/repository.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AuditModule } from './audit/audit.module';
import { MessagesModule } from './messages/messages.module';
import { ThesisDocumentsModule } from './thesis-documents/thesis-documents.module';
import { DocumentNodesModule } from './document-nodes/document-nodes.module';
import { BlocksModule } from './blocks/blocks.module';
import { ExportsModule } from './exports/exports.module';
import { AiModule } from './ai/ai.module';
import { TemplatesModule } from './templates/templates.module';
import { MeetingsModule } from './meetings/meetings.module';
import { RiskModule } from './risk/risk.module';
import { MilestonesModule } from './milestones/milestones.module';
import { FeedbackModule } from './feedback/feedback.module';
import { ExtensionsModule } from './extensions/extensions.module';
import { InsightsModule } from './insights/insights.module';

@Module({
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_FILTER, useClass: PrismaExceptionFilter },
  ],
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 300 }]),
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    PrismaModule,
    AccessModule,
    StorageModule,
    WorkflowModule,
    AuthModule,
    UsersModule,
    StudentsModule,
    AdvisorsModule,
    CareersModule,
    ThesisWorksModule,
    PaymentsModule,
    AdvancesModule,
    PresentationsModule,
    DocumentsModule,
    RepositoryModule,
    NotificationsModule,
    AuditModule,
    MessagesModule,
    ThesisDocumentsModule,
    DocumentNodesModule,
    BlocksModule,
    ExportsModule,
    AiModule,
    TemplatesModule,
    MeetingsModule,
    RiskModule,
    MilestonesModule,
    FeedbackModule,
    ExtensionsModule,
    InsightsModule,
  ],
})
export class AppModule {}
