import { Module, Global } from '@nestjs/common';
import { StorageService } from './storage.service';
import { AzureConfigProvider } from '../config/azure.config';

@Global()
@Module({
  providers: [AzureConfigProvider, StorageService],
  exports: [StorageService],
})
export class StorageModule {}
