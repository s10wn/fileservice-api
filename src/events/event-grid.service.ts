import { Injectable, Inject, Logger } from '@nestjs/common';
import { EventGridPublisherClient, AzureKeyCredential } from '@azure/eventgrid';
import { AZURE_CONFIG, AzureConfig } from '../config/azure.config';
import { FileProcessedEventData, FileStatus } from '../files/dto/file.dto';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class EventGridService {
  private readonly logger = new Logger(EventGridService.name);
  private client: EventGridPublisherClient<'EventGrid'>;

  constructor(
    @Inject(AZURE_CONFIG) private readonly config: AzureConfig,
  ) {
    this.client = new EventGridPublisherClient<'EventGrid'>(
      this.config.eventGrid.topicEndpoint,
      'EventGrid',
      new AzureKeyCredential(this.config.eventGrid.topicKey),
    );
    this.logger.log('Event Grid service initialized');
  }

  /**
   * Publish a file processed event
   */
  async publishFileProcessed(data: {
    fileId: string;
    status: FileStatus;
    thumbnailUrl: string | null;
    duration: number;
  }): Promise<void> {
    try {
      this.logger.log(`Publishing file processed event for file: ${data.fileId}`);

      const eventData: FileProcessedEventData = {
        fileId: data.fileId,
        status: data.status,
        thumbnailUrl: data.thumbnailUrl,
        duration: data.duration,
        processedAt: new Date().toISOString(),
      };

      await this.client.send([
        {
          id: uuidv4(),
          subject: `files/${data.fileId}/processed`,
          eventType: 'FileManagement.FileProcessed',
          eventTime: new Date(),
          data: eventData,
          dataVersion: '1.0',
        },
      ]);

      this.logger.log(`File processed event published for file: ${data.fileId}`);
    } catch (error) {
      this.logger.error(`Failed to publish file processed event for file: ${data.fileId}`, error);
      throw error;
    }
  }

  /**
   * Publish a file uploaded event
   */
  async publishFileUploaded(data: {
    fileId: string;
    fileName: string;
    size: number;
    mimeType: string;
  }): Promise<void> {
    try {
      this.logger.log(`Publishing file uploaded event for file: ${data.fileId}`);

      await this.client.send([
        {
          id: uuidv4(),
          subject: `files/${data.fileId}/uploaded`,
          eventType: 'FileManagement.FileUploaded',
          eventTime: new Date(),
          data: {
            fileId: data.fileId,
            fileName: data.fileName,
            size: data.size,
            mimeType: data.mimeType,
            uploadedAt: new Date().toISOString(),
          },
          dataVersion: '1.0',
        },
      ]);

      this.logger.log(`File uploaded event published for file: ${data.fileId}`);
    } catch (error) {
      this.logger.error(`Failed to publish file uploaded event for file: ${data.fileId}`, error);
      // Don't throw - file upload shouldn't fail if event publishing fails
      this.logger.warn('Continuing despite event publishing failure');
    }
  }

  /**
   * Publish a file deleted event
   */
  async publishFileDeleted(data: {
    fileId: string;
    fileName: string;
  }): Promise<void> {
    try {
      this.logger.log(`Publishing file deleted event for file: ${data.fileId}`);

      await this.client.send([
        {
          id: uuidv4(),
          subject: `files/${data.fileId}/deleted`,
          eventType: 'FileManagement.FileDeleted',
          eventTime: new Date(),
          data: {
            fileId: data.fileId,
            fileName: data.fileName,
            deletedAt: new Date().toISOString(),
          },
          dataVersion: '1.0',
        },
      ]);

      this.logger.log(`File deleted event published for file: ${data.fileId}`);
    } catch (error) {
      this.logger.error(`Failed to publish file deleted event for file: ${data.fileId}`, error);
      // Don't throw - file deletion shouldn't fail if event publishing fails
      this.logger.warn('Continuing despite event publishing failure');
    }
  }

  /**
   * Publish a file processing failed event
   */
  async publishProcessingFailed(data: {
    fileId: string;
    errorMessage: string;
    duration: number;
  }): Promise<void> {
    try {
      this.logger.log(`Publishing processing failed event for file: ${data.fileId}`);

      await this.client.send([
        {
          id: uuidv4(),
          subject: `files/${data.fileId}/processing-failed`,
          eventType: 'FileManagement.ProcessingFailed',
          eventTime: new Date(),
          data: {
            fileId: data.fileId,
            errorMessage: data.errorMessage,
            duration: data.duration,
            failedAt: new Date().toISOString(),
          },
          dataVersion: '1.0',
        },
      ]);

      this.logger.log(`Processing failed event published for file: ${data.fileId}`);
    } catch (error) {
      this.logger.error(
        `Failed to publish processing failed event for file: ${data.fileId}`,
        error,
      );
      throw error;
    }
  }
}
