import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PresentationsService } from './presentations.service';
import { PresentationsController } from './presentations.controller';

@Module({
  imports: [AuditModule],
  providers: [PresentationsService],
  controllers: [PresentationsController],
  exports: [PresentationsService],
})
export class PresentationsModule {}
