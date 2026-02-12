import { Logger } from '@nestjs/common';

export interface AzureStorageConfig {
  connectionString: string;
  uploadsContainer: string;
  thumbnailsContainer: string;
}

export interface AzureCosmosConfig {
  endpoint: string;
  key: string;
  database: string;
  container: string;
}

export interface AzureServiceBusConfig {
  connectionString: string;
  queueName: string;
}

export interface AzureEventGridConfig {
  topicEndpoint: string;
  topicKey: string;
}

export interface AzureConfig {
  storage: AzureStorageConfig;
  cosmos: AzureCosmosConfig;
  serviceBus: AzureServiceBusConfig;
  eventGrid: AzureEventGridConfig;
}

const logger = new Logger('AzureConfig');

function getRequiredEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    const errorMsg = `Missing required environment variable: ${key}`;
    logger.error(errorMsg);
    throw new Error(errorMsg);
  }
  return value;
}

function getOptionalEnv(key: string, defaultValue: string): string {
  return process.env[key] || defaultValue;
}

export function loadAzureConfig(): AzureConfig {
  logger.log('Loading Azure configuration...');

  const config: AzureConfig = {
    storage: {
      connectionString: getRequiredEnv('AZURE_STORAGE_CONNECTION_STRING'),
      uploadsContainer: getOptionalEnv('AZURE_STORAGE_UPLOADS_CONTAINER', 'uploads'),
      thumbnailsContainer: getOptionalEnv('AZURE_STORAGE_THUMBNAILS_CONTAINER', 'thumbnails'),
    },
    cosmos: {
      endpoint: getRequiredEnv('AZURE_COSMOS_ENDPOINT'),
      key: getRequiredEnv('AZURE_COSMOS_KEY'),
      database: getOptionalEnv('AZURE_COSMOS_DATABASE', 'filedb'),
      container: getOptionalEnv('AZURE_COSMOS_CONTAINER', 'files'),
    },
    serviceBus: {
      connectionString: getRequiredEnv('AZURE_SERVICE_BUS_CONNECTION_STRING'),
      queueName: getOptionalEnv('AZURE_SERVICE_BUS_QUEUE_NAME', 'file-processing-queue'),
    },
    eventGrid: {
      topicEndpoint: getRequiredEnv('AZURE_EVENT_GRID_TOPIC_ENDPOINT'),
      topicKey: getRequiredEnv('AZURE_EVENT_GRID_TOPIC_KEY'),
    },
  };

  logger.log('Azure configuration loaded successfully');
  logger.log(`Storage containers: ${config.storage.uploadsContainer}, ${config.storage.thumbnailsContainer}`);
  logger.log(`Cosmos DB: ${config.cosmos.database}/${config.cosmos.container}`);
  logger.log(`Service Bus queue: ${config.serviceBus.queueName}`);

  return config;
}

// Singleton instance
let azureConfig: AzureConfig | null = null;

export function getAzureConfig(): AzureConfig {
  if (!azureConfig) {
    azureConfig = loadAzureConfig();
  }
  return azureConfig;
}

// Export config provider for NestJS DI
export const AZURE_CONFIG = 'AZURE_CONFIG';

export const AzureConfigProvider = {
  provide: AZURE_CONFIG,
  useFactory: (): AzureConfig => getAzureConfig(),
};
