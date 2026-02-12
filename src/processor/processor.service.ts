import {
  Injectable,
  Inject,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import {
  ServiceBusClient,
  ServiceBusReceiver,
  ServiceBusReceivedMessage,
  ProcessErrorArgs,
} from '@azure/service-bus';
import sharp from 'sharp';
import { AZURE_CONFIG, AzureConfig } from '../config/azure.config';
import { StorageService } from '../storage/storage.service';
import { CosmosService } from '../database/cosmos.service';
import { EventGridService } from '../events/event-grid.service';
import { FileProcessingMessage } from '../files/dto/file.dto';

// Supported image MIME types for thumbnail generation
const SUPPORTED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/tiff',
  'image/bmp',
];

@Injectable()
export class ProcessorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ProcessorService.name);
  private client: ServiceBusClient;
  private receiver!: ServiceBusReceiver;
  private isProcessing = false;

  constructor(
    @Inject(AZURE_CONFIG) private readonly config: AzureConfig,
    private readonly storageService: StorageService,
    private readonly cosmosService: CosmosService,
    private readonly eventGridService: EventGridService,
  ) {
    this.client = new ServiceBusClient(this.config.serviceBus.connectionString);
  }

  async onModuleInit(): Promise<void> {
    try {
      this.receiver = this.client.createReceiver(this.config.serviceBus.queueName, {
        receiveMode: 'peekLock',
      });

      this.logger.log(
        `Starting queue processor for queue: ${this.config.serviceBus.queueName}`,
      );

      // Subscribe to messages
      this.receiver.subscribe(
        {
          processMessage: async (message: ServiceBusReceivedMessage) => {
            await this.processMessage(message);
          },
          processError: async (args: ProcessErrorArgs) => {
            this.logger.error(
              `Error processing message: ${args.error.message}`,
              args.error.stack,
            );
          },
        },
        {
          maxConcurrentCalls: 5,
          autoCompleteMessages: false,
        },
      );

      this.isProcessing = true;
      this.logger.log('Queue processor started successfully');
    } catch (error) {
      this.logger.error('Failed to start queue processor', error);
      throw error;
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      this.isProcessing = false;
      if (this.receiver) {
        await this.receiver.close();
      }
      await this.client.close();
      this.logger.log('Queue processor stopped');
    } catch (error) {
      this.logger.error('Error stopping queue processor', error);
    }
  }

  /**
   * Process a message from the queue
   */
  private async processMessage(message: ServiceBusReceivedMessage): Promise<void> {
    const startTime = Date.now();
    const body = message.body as FileProcessingMessage;

    this.logger.log(`Processing message for file: ${body.fileId}`);

    try {
      // Update status to processing
      await this.cosmosService.updateStatus(body.fileId, 'processing');

      let thumbnailUrl: string | null = null;

      // Check if the file is an image and can have a thumbnail generated
      if (this.isImageType(body.mimeType)) {
        thumbnailUrl = await this.generateThumbnail(body);
      } else {
        this.logger.log(
          `Skipping thumbnail generation for non-image file: ${body.fileName} (${body.mimeType})`,
        );
      }

      // Update file document with completed status and thumbnail URL
      await this.cosmosService.update(body.fileId, {
        status: 'completed',
        thumbnailUrl,
      });

      const duration = Date.now() - startTime;

      // Publish success event (non-blocking, don't fail if Event Grid is down)
      try {
        await this.eventGridService.publishFileProcessed({
          fileId: body.fileId,
          status: 'completed',
          thumbnailUrl,
          duration,
        });
      } catch (eventError) {
        this.logger.warn(`Event Grid publish failed, but processing completed: ${body.fileId}`);
      }

      // Complete the message (remove from queue)
      await this.receiver.completeMessage(message);

      this.logger.log(
        `File processed successfully: ${body.fileId} in ${duration}ms`,
      );
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      this.logger.error(`Failed to process file: ${body.fileId}`, error);

      try {
        // Update status to failed
        await this.cosmosService.updateStatus(body.fileId, 'failed', errorMessage);

        // Publish failure event
        await this.eventGridService.publishProcessingFailed({
          fileId: body.fileId,
          errorMessage,
          duration,
        });
      } catch (updateError) {
        this.logger.error('Failed to update status after processing error', updateError);
      }

      // Check delivery count and decide to dead-letter or abandon
      const deliveryCount = message.deliveryCount || 0;
      if (deliveryCount >= 3) {
        // Move to dead-letter queue after 3 attempts
        await this.receiver.deadLetterMessage(message, {
          deadLetterReason: 'MaxRetriesExceeded',
          deadLetterErrorDescription: errorMessage,
        });
        this.logger.warn(`Message moved to dead-letter queue: ${body.fileId}`);
      } else {
        // Abandon for retry
        await this.receiver.abandonMessage(message);
        this.logger.warn(`Message abandoned for retry: ${body.fileId}, attempt ${deliveryCount + 1}`);
      }
    }
  }

  /**
   * Check if MIME type is a supported image type
   */
  private isImageType(mimeType: string): boolean {
    return SUPPORTED_IMAGE_TYPES.includes(mimeType.toLowerCase());
  }

  /**
   * Generate a thumbnail for an image file
   */
  private async generateThumbnail(message: FileProcessingMessage): Promise<string> {
    this.logger.log(`Generating thumbnail for file: ${message.fileName}`);

    try {
      // Download the original file
      const uploadsContainer = this.storageService.getUploadsContainer();
      const originalBuffer = await this.storageService.downloadBlob(
        uploadsContainer,
        message.fileName,
      );

      // Generate thumbnail using sharp
      const thumbnailBuffer = await sharp(originalBuffer)
        .resize(200, 200, {
          fit: 'cover',
          position: 'center',
        })
        .jpeg({
          quality: 80,
          progressive: true,
        })
        .toBuffer();

      // Generate thumbnail filename
      const thumbnailFileName = this.getThumbnailFileName(message.fileName);

      // Upload thumbnail
      const thumbnailsContainer = this.storageService.getThumbnailsContainer();
      const thumbnailUrl = await this.storageService.uploadFile(
        thumbnailsContainer,
        thumbnailFileName,
        thumbnailBuffer,
        'image/jpeg',
      );

      this.logger.log(`Thumbnail generated successfully: ${thumbnailFileName}`);
      return thumbnailUrl;
    } catch (error) {
      this.logger.error(`Failed to generate thumbnail for file: ${message.fileName}`, error);
      throw error;
    }
  }

  /**
   * Generate thumbnail filename from original filename
   */
  private getThumbnailFileName(originalFileName: string): string {
    const lastDotIndex = originalFileName.lastIndexOf('.');
    const baseName = lastDotIndex > -1
      ? originalFileName.substring(0, lastDotIndex)
      : originalFileName;

    return `${baseName}_thumb.jpg`;
  }

  /**
   * Get processor status
   */
  isActive(): boolean {
    return this.isProcessing;
  }
}
