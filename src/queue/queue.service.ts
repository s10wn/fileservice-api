import { Injectable, Inject, Logger, OnModuleDestroy } from '@nestjs/common';
import { ServiceBusClient, ServiceBusSender } from '@azure/service-bus';
import { AZURE_CONFIG, AzureConfig } from '../config/azure.config';
import { FileProcessingMessage } from '../files/dto/file.dto';

@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private client: ServiceBusClient;
  private sender: ServiceBusSender;

  constructor(
    @Inject(AZURE_CONFIG) private readonly config: AzureConfig,
  ) {
    this.client = new ServiceBusClient(this.config.serviceBus.connectionString);
    this.sender = this.client.createSender(this.config.serviceBus.queueName);
    this.logger.log(`Queue service initialized for queue: ${this.config.serviceBus.queueName}`);
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.sender.close();
      await this.client.close();
      this.logger.log('Queue service connections closed');
    } catch (error) {
      this.logger.error('Error closing queue service connections', error);
    }
  }

  /**
   * Send a file processing message to the queue
   */
  async sendMessage(message: FileProcessingMessage): Promise<void> {
    try {
      this.logger.log(`Sending message to queue for file: ${message.fileId}`);

      await this.sender.sendMessages({
        body: message,
        contentType: 'application/json',
        subject: 'file-processing',
        messageId: message.fileId,
        applicationProperties: {
          fileId: message.fileId,
          mimeType: message.mimeType,
          timestamp: new Date().toISOString(),
        },
      });

      this.logger.log(`Message sent successfully for file: ${message.fileId}`);
    } catch (error) {
      this.logger.error(`Failed to send message for file: ${message.fileId}`, error);
      throw error;
    }
  }

  /**
   * Send multiple messages in a batch
   */
  async sendBatch(messages: FileProcessingMessage[]): Promise<void> {
    try {
      this.logger.log(`Sending batch of ${messages.length} messages`);

      const batch = await this.sender.createMessageBatch();

      for (const message of messages) {
        const added = batch.tryAddMessage({
          body: message,
          contentType: 'application/json',
          subject: 'file-processing',
          messageId: message.fileId,
          applicationProperties: {
            fileId: message.fileId,
            mimeType: message.mimeType,
            timestamp: new Date().toISOString(),
          },
        });

        if (!added) {
          // If batch is full, send it and create a new one
          await this.sender.sendMessages(batch);
          const newBatch = await this.sender.createMessageBatch();
          newBatch.tryAddMessage({
            body: message,
            contentType: 'application/json',
            subject: 'file-processing',
            messageId: message.fileId,
          });
        }
      }

      // Send remaining messages
      if (batch.count > 0) {
        await this.sender.sendMessages(batch);
      }

      this.logger.log(`Batch sent successfully: ${messages.length} messages`);
    } catch (error) {
      this.logger.error('Failed to send batch messages', error);
      throw error;
    }
  }

  /**
   * Schedule a message for later delivery
   */
  async scheduleMessage(
    message: FileProcessingMessage,
    scheduledEnqueueTime: Date,
  ): Promise<number> {
    try {
      this.logger.log(
        `Scheduling message for file: ${message.fileId} at ${scheduledEnqueueTime.toISOString()}`,
      );

      const [sequenceNumber] = await this.sender.scheduleMessages(
        [
          {
            body: message,
            contentType: 'application/json',
            subject: 'file-processing',
            messageId: message.fileId,
          },
        ],
        scheduledEnqueueTime,
      );

      this.logger.log(`Message scheduled successfully, sequence number: ${sequenceNumber}`);
      return Number(sequenceNumber);
    } catch (error) {
      this.logger.error(`Failed to schedule message for file: ${message.fileId}`, error);
      throw error;
    }
  }

  /**
   * Get queue name
   */
  getQueueName(): string {
    return this.config.serviceBus.queueName;
  }
}
