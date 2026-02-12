import { Module, Global } from '@nestjs/common';
import { CosmosService } from './cosmos.service';
import { AzureConfigProvider } from '../config/azure.config';

@Global()
@Module({
  providers: [AzureConfigProvider, CosmosService],
  exports: [CosmosService],
})
export class DatabaseModule {}
