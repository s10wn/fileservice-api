import { Injectable, Inject, Logger, OnModuleInit } from '@nestjs/common';
import {
  BlobServiceClient,
  ContainerClient,
  BlobSASPermissions,
  generateBlobSASQueryParameters,
  StorageSharedKeyCredential,
} from '@azure/storage-blob';
import { AZURE_CONFIG, AzureConfig } from '../config/azure.config';

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private blobServiceClient: BlobServiceClient;
  private uploadsContainer: ContainerClient;
  private thumbnailsContainer: ContainerClient;
  private sharedKeyCredential: StorageSharedKeyCredential;
  private accountName: string;

  constructor(
    @Inject(AZURE_CONFIG) private readonly config: AzureConfig,
  ) {
    this.blobServiceClient = BlobServiceClient.fromConnectionString(
      this.config.storage.connectionString,
    );

    // Parse connection string to get account name and key for SAS generation
    const connectionParts = this.parseConnectionString(this.config.storage.connectionString);
    this.accountName = connectionParts.accountName;
    this.sharedKeyCredential = new StorageSharedKeyCredential(
      connectionParts.accountName,
      connectionParts.accountKey,
    );

    this.uploadsContainer = this.blobServiceClient.getContainerClient(
      this.config.storage.uploadsContainer,
    );
    this.thumbnailsContainer = this.blobServiceClient.getContainerClient(
      this.config.storage.thumbnailsContainer,
    );
  }

  async onModuleInit(): Promise<void> {
    try {
      // Create containers if they don't exist (private access)
      await this.uploadsContainer.createIfNotExists();
      this.logger.log(`Uploads container '${this.config.storage.uploadsContainer}' ready`);

      await this.thumbnailsContainer.createIfNotExists();
      this.logger.log(`Thumbnails container '${this.config.storage.thumbnailsContainer}' ready`);
    } catch (error) {
      this.logger.error('Failed to initialize storage containers', error);
      throw error;
    }
  }

  private parseConnectionString(connectionString: string): {
    accountName: string;
    accountKey: string;
  } {
    const parts: Record<string, string> = {};
    connectionString.split(';').forEach((part) => {
      const [key, ...valueParts] = part.split('=');
      if (key && valueParts.length > 0) {
        parts[key] = valueParts.join('=');
      }
    });

    if (!parts['AccountName'] || !parts['AccountKey']) {
      throw new Error('Invalid storage connection string: missing AccountName or AccountKey');
    }

    return {
      accountName: parts['AccountName'],
      accountKey: parts['AccountKey'],
    };
  }

  private getContainerClient(container: string): ContainerClient {
    if (container === this.config.storage.uploadsContainer) {
      return this.uploadsContainer;
    }
    if (container === this.config.storage.thumbnailsContainer) {
      return this.thumbnailsContainer;
    }
    return this.blobServiceClient.getContainerClient(container);
  }

  /**
   * Upload a file to Azure Blob Storage
   */
  async uploadFile(
    container: string,
    fileName: string,
    buffer: Buffer,
    mimeType: string,
  ): Promise<string> {
    try {
      this.logger.log(`Uploading file: ${fileName} to container: ${container}`);

      const containerClient = this.getContainerClient(container);
      const blockBlobClient = containerClient.getBlockBlobClient(fileName);

      await blockBlobClient.upload(buffer, buffer.length, {
        blobHTTPHeaders: {
          blobContentType: mimeType,
        },
      });

      const blobUrl = blockBlobClient.url;
      this.logger.log(`File uploaded successfully: ${blobUrl}`);

      return blobUrl;
    } catch (error) {
      this.logger.error(`Failed to upload file: ${fileName}`, error);
      throw error;
    }
  }

  /**
   * Download a blob from Azure Blob Storage
   */
  async downloadBlob(container: string, blobName: string): Promise<Buffer> {
    try {
      this.logger.log(`Downloading blob: ${blobName} from container: ${container}`);

      const containerClient = this.getContainerClient(container);
      const blockBlobClient = containerClient.getBlockBlobClient(blobName);

      const downloadResponse = await blockBlobClient.download(0);

      if (!downloadResponse.readableStreamBody) {
        throw new Error('No readable stream body in download response');
      }

      const chunks: Buffer[] = [];
      for await (const chunk of downloadResponse.readableStreamBody) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }

      const buffer = Buffer.concat(chunks);
      this.logger.log(`Blob downloaded successfully: ${blobName}, size: ${buffer.length} bytes`);

      return buffer;
    } catch (error) {
      this.logger.error(`Failed to download blob: ${blobName}`, error);
      throw error;
    }
  }

  /**
   * Delete a blob from Azure Blob Storage
   */
  async deleteBlob(container: string, blobName: string): Promise<void> {
    try {
      this.logger.log(`Deleting blob: ${blobName} from container: ${container}`);

      const containerClient = this.getContainerClient(container);
      const blockBlobClient = containerClient.getBlockBlobClient(blobName);

      await blockBlobClient.deleteIfExists({
        deleteSnapshots: 'include',
      });

      this.logger.log(`Blob deleted successfully: ${blobName}`);
    } catch (error) {
      this.logger.error(`Failed to delete blob: ${blobName}`, error);
      throw error;
    }
  }

  /**
   * Generate a SAS URL for downloading a blob
   */
  generateSasUrl(container: string, blobName: string, expiresInMinutes = 60): string {
    try {
      const containerClient = this.getContainerClient(container);
      const blockBlobClient = containerClient.getBlockBlobClient(blobName);

      const startsOn = new Date();
      const expiresOn = new Date(startsOn.getTime() + expiresInMinutes * 60 * 1000);

      const sasToken = generateBlobSASQueryParameters(
        {
          containerName: container,
          blobName: blobName,
          permissions: BlobSASPermissions.parse('r'), // Read only
          startsOn: startsOn,
          expiresOn: expiresOn,
        },
        this.sharedKeyCredential,
      ).toString();

      const sasUrl = `${blockBlobClient.url}?${sasToken}`;
      this.logger.log(`Generated SAS URL for blob: ${blobName}, expires in ${expiresInMinutes} minutes`);

      return sasUrl;
    } catch (error) {
      this.logger.error(`Failed to generate SAS URL for blob: ${blobName}`, error);
      throw error;
    }
  }

  /**
   * Check if a blob exists
   */
  async blobExists(container: string, blobName: string): Promise<boolean> {
    try {
      const containerClient = this.getContainerClient(container);
      const blockBlobClient = containerClient.getBlockBlobClient(blobName);
      return await blockBlobClient.exists();
    } catch (error) {
      this.logger.error(`Failed to check blob existence: ${blobName}`, error);
      return false;
    }
  }

  /**
   * Get blob properties
   */
  async getBlobProperties(container: string, blobName: string): Promise<{
    contentType: string | undefined;
    contentLength: number | undefined;
    lastModified: Date | undefined;
  }> {
    try {
      const containerClient = this.getContainerClient(container);
      const blockBlobClient = containerClient.getBlockBlobClient(blobName);
      const properties = await blockBlobClient.getProperties();

      return {
        contentType: properties.contentType,
        contentLength: properties.contentLength,
        lastModified: properties.lastModified,
      };
    } catch (error) {
      this.logger.error(`Failed to get blob properties: ${blobName}`, error);
      throw error;
    }
  }

  /**
   * Get uploads container name
   */
  getUploadsContainer(): string {
    return this.config.storage.uploadsContainer;
  }

  /**
   * Get thumbnails container name
   */
  getThumbnailsContainer(): string {
    return this.config.storage.thumbnailsContainer;
  }
}
