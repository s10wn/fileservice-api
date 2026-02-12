import { Module, Global } from '@nestjs/common';
import { EventGridService } from './event-grid.service';
import { AzureConfigProvider } from '../config/azure.config';

@Global()
@Module({
  providers: [AzureConfigProvider, EventGridService],
  exports: [EventGridService],
})
export class EventsModule {}
