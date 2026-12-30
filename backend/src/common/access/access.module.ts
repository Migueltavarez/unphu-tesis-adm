import { Global, Module } from '@nestjs/common';
import { ThesisAccessService } from './thesis-access.service';

@Global()
@Module({ providers: [ThesisAccessService], exports: [ThesisAccessService] })
export class AccessModule {}
