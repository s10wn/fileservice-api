import { Module } from '@nestjs/common';
import { FilesModule } from './files/files.module';
import { StorageModule } from './storage/storage.module';
import { DatabaseModule } from './database/database.module';
import { QueueModule } from './queue/queue.module';
import { ProcessorModule } from './processor/processor.module';
import { EventsModule } from './events/events.module';

@Module({
  imports: [
    FilesModule,
    StorageModule,
    DatabaseModule,
    QueueModule,
    ProcessorModule,
    EventsModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
