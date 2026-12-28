import { Module } from '@nestjs/common';
import { AdvancesService } from './advances.service';
import { AdvancesController } from './advances.controller';
import { FeedbackModule } from '../feedback/feedback.module';
import { DocumentsModule } from '../documents/documents.module';

@Module({
  imports: [FeedbackModule, DocumentsModule],
  providers: [AdvancesService],
  controllers: [AdvancesController],
  exports: [AdvancesService],
})
export class AdvancesModule {}
