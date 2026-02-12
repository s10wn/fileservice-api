import { Module } from '@nestjs/common';
import { ProcessorService } from './processor.service';
import { StorageModule } from '../storage/storage.module';
import { DatabaseModule } from '../database/database.module';
import { EventsModule } from '../events/events.module';
import { AzureConfigProvider } from '../config/azure.config';

@Module({
  imports: [StorageModule, DatabaseModule, EventsModule],
  providers: [AzureConfigProvider, ProcessorService],
  exports: [ProcessorService],
})
export class ProcessorModule {}
