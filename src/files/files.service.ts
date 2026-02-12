import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { StorageService } from '../storage/storage.service';
import { CosmosService } from '../database/cosmos.service';
import { QueueService } from '../queue/queue.service';
import { EventGridService } from '../events/event-grid.service';
import {
  FileDocument,
  FileListResponseDto,
  FileResponseDto,
  FileUploadResponseDto,
  FileDownloadResponseDto,
  FileDeleteResponseDto,
} from './dto/file.dto';

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    private readonly storageService: StorageService,
    private readonly cosmosService: CosmosService,
    private readonly queueService: QueueService,
    private readonly eventGridService: EventGridService,
  ) {}

  /**
   * Get all files
   */
  async findAll(options?: {
    limit?: number;
    offset?: number;
    status?: string;
  }): Promise<FileListResponseDto> {
    try {
      this.logger.log('Fetching all files');

      const files = await this.cosmosService.findAll(options);
      const total = await this.cosmosService.count(options?.status);

      // Generate SAS URLs for thumbnails
      const filesWithSasUrls = files.map((file) => {
        if (file.thumbnailUrl && file.status === 'completed') {
          const thumbnailFileName = this.getThumbnailFileName(file.fileName);
          const thumbnailsContainer = this.storageService.getThumbnailsContainer();
          const sasUrl = this.storageService.generateSasUrl(
            thumbnailsContainer,
            thumbnailFileName,
            60, // 60 minutes expiry
          );
          return { ...file, thumbnailUrl: sasUrl };
        }
        return file;
      });

      return {
        files: filesWithSasUrls,
        total,
      };
    } catch (error) {
      this.logger.error('Failed to fetch files', error);
      throw error;
    }
  }

  /**
   * Get a single file by ID
   */
  async findOne(id: string): Promise<FileResponseDto> {
    try {
      this.logger.log(`Fetching file: ${id}`);

      const file = await this.cosmosService.findOne(id);

      if (!file) {
        throw new NotFoundException(`File not found: ${id}`);
      }

      return { file };
    } catch (error) {
      this.logger.error(`Failed to fetch file: ${id}`, error);
      throw error;
    }
  }

  /**
   * Upload a new file
   */
  async upload(
    file: Express.Multer.File,
    metadata?: Record<string, unknown>,
  ): Promise<FileUploadResponseDto> {
    try {
      this.logger.log(`Uploading file: ${file.originalname}`);

      // Validate file
      if (!file.buffer || file.buffer.length === 0) {
        throw new BadRequestException('Empty file');
      }

      // Generate unique filename
      const fileExtension = this.getFileExtension(file.originalname);
      const uniqueFileName = `${uuidv4()}${fileExtension}`;

      // Upload to Azure Blob Storage
      const uploadsContainer = this.storageService.getUploadsContainer();
      const blobUrl = await this.storageService.uploadFile(
        uploadsContainer,
        uniqueFileName,
        file.buffer,
        file.mimetype,
      );

      // Create document in Cosmos DB
      const fileDocument = await this.cosmosService.create({
        originalName: file.originalname,
        fileName: uniqueFileName,
        blobUrl,
        size: file.size,
        mimeType: file.mimetype,
        metadata: metadata || {},
      });

      // Send message to processing queue
      await this.queueService.sendMessage({
        fileId: fileDocument.id,
        blobUrl,
        fileName: uniqueFileName,
        mimeType: file.mimetype,
      });

      // Publish upload event (non-blocking)
      this.eventGridService.publishFileUploaded({
        fileId: fileDocument.id,
        fileName: file.originalname,
        size: file.size,
        mimeType: file.mimetype,
      }).catch((error) => {
        this.logger.warn('Failed to publish file uploaded event', error);
      });

      this.logger.log(`File uploaded successfully: ${fileDocument.id}`);

      return {
        file: fileDocument,
        message: 'File uploaded successfully and queued for processing',
      };
    } catch (error) {
      this.logger.error(`Failed to upload file: ${file.originalname}`, error);
      throw error;
    }
  }

  /**
   * Get download URL for a file
   */
  async getDownloadUrl(id: string): Promise<FileDownloadResponseDto> {
    try {
      this.logger.log(`Generating download URL for file: ${id}`);

      const file = await this.cosmosService.findOne(id);

      if (!file) {
        throw new NotFoundException(`File not found: ${id}`);
      }

      const uploadsContainer = this.storageService.getUploadsContainer();
      const expiresInMinutes = 60;
      const downloadUrl = this.storageService.generateSasUrl(
        uploadsContainer,
        file.fileName,
        expiresInMinutes,
      );

      const expiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000);

      return {
        downloadUrl,
        fileName: file.originalName,
        expiresAt: expiresAt.toISOString(),
      };
    } catch (error) {
      this.logger.error(`Failed to generate download URL for file: ${id}`, error);
      throw error;
    }
  }

  /**
   * Get thumbnail download URL for a file
   */
  async getThumbnailUrl(id: string): Promise<FileDownloadResponseDto> {
    try {
      this.logger.log(`Generating thumbnail URL for file: ${id}`);

      const file = await this.cosmosService.findOne(id);

      if (!file) {
        throw new NotFoundException(`File not found: ${id}`);
      }

      if (!file.thumbnailUrl) {
        throw new BadRequestException('Thumbnail not available for this file');
      }

      // Extract thumbnail filename from URL
      const thumbnailFileName = this.getThumbnailFileName(file.fileName);
      const thumbnailsContainer = this.storageService.getThumbnailsContainer();
      const expiresInMinutes = 60;

      const downloadUrl = this.storageService.generateSasUrl(
        thumbnailsContainer,
        thumbnailFileName,
        expiresInMinutes,
      );

      const expiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000);

      return {
        downloadUrl,
        fileName: `thumbnail_${file.originalName}`,
        expiresAt: expiresAt.toISOString(),
      };
    } catch (error) {
      this.logger.error(`Failed to generate thumbnail URL for file: ${id}`, error);
      throw error;
    }
  }

  /**
   * Delete a file
   */
  async delete(id: string): Promise<FileDeleteResponseDto> {
    try {
      this.logger.log(`Deleting file: ${id}`);

      const file = await this.cosmosService.findOne(id);

      if (!file) {
        throw new NotFoundException(`File not found: ${id}`);
      }

      // Delete from Blob Storage
      const uploadsContainer = this.storageService.getUploadsContainer();
      await this.storageService.deleteBlob(uploadsContainer, file.fileName);

      // Delete thumbnail if exists
      if (file.thumbnailUrl) {
        try {
          const thumbnailsContainer = this.storageService.getThumbnailsContainer();
          const thumbnailFileName = this.getThumbnailFileName(file.fileName);
          await this.storageService.deleteBlob(thumbnailsContainer, thumbnailFileName);
        } catch (error) {
          this.logger.warn(`Failed to delete thumbnail for file: ${id}`, error);
          // Continue with deletion even if thumbnail deletion fails
        }
      }

      // Delete from Cosmos DB
      await this.cosmosService.delete(id);

      // Publish delete event (non-blocking)
      this.eventGridService.publishFileDeleted({
        fileId: id,
        fileName: file.originalName,
      }).catch((error) => {
        this.logger.warn('Failed to publish file deleted event', error);
      });

      this.logger.log(`File deleted successfully: ${id}`);

      return {
        message: 'File deleted successfully',
        fileId: id,
      };
    } catch (error) {
      this.logger.error(`Failed to delete file: ${id}`, error);
      throw error;
    }
  }

  /**
   * Retry processing for a failed file
   */
  async retryProcessing(id: string): Promise<FileResponseDto> {
    try {
      this.logger.log(`Retrying processing for file: ${id}`);

      const file = await this.cosmosService.findOne(id);

      if (!file) {
        throw new NotFoundException(`File not found: ${id}`);
      }

      if (file.status !== 'failed') {
        throw new BadRequestException('Only failed files can be retried');
      }

      // Update status to pending
      const updatedFile = await this.cosmosService.update(id, {
        status: 'pending',
        errorMessage: null,
      });

      // Re-send to processing queue
      await this.queueService.sendMessage({
        fileId: file.id,
        blobUrl: file.blobUrl,
        fileName: file.fileName,
        mimeType: file.mimeType,
      });

      this.logger.log(`Processing retry queued for file: ${id}`);

      return { file: updatedFile };
    } catch (error) {
      this.logger.error(`Failed to retry processing for file: ${id}`, error);
      throw error;
    }
  }

  /**
   * Get file extension from filename
   */
  private getFileExtension(filename: string): string {
    const lastDotIndex = filename.lastIndexOf('.');
    if (lastDotIndex === -1) {
      return '';
    }
    return filename.substring(lastDotIndex);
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
}
