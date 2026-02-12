import { Module, Global } from '@nestjs/common';
import { QueueService } from './queue.service';
import { AzureConfigProvider } from '../config/azure.config';

@Global()
@Module({
  providers: [AzureConfigProvider, QueueService],
  exports: [QueueService],
})
export class QueueModule {}
