import { Injectable, Inject, Logger, OnModuleInit, NotFoundException } from '@nestjs/common';
import { CosmosClient, Database, Container, SqlQuerySpec } from '@azure/cosmos';
import { AZURE_CONFIG, AzureConfig } from '../config/azure.config';
import { FileDocument, CreateFileInput, UpdateFileInput } from '../files/dto/file.dto';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class CosmosService implements OnModuleInit {
  private readonly logger = new Logger(CosmosService.name);
  private client: CosmosClient;
  private database!: Database;
  private container!: Container;

  constructor(
    @Inject(AZURE_CONFIG) private readonly config: AzureConfig,
  ) {
    this.client = new CosmosClient({
      endpoint: this.config.cosmos.endpoint,
      key: this.config.cosmos.key,
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      // Get database reference (must exist in Azure)
      this.database = this.client.database(this.config.cosmos.database);
      this.logger.log(`Cosmos DB database '${this.config.cosmos.database}' ready`);

      // Get container reference (must exist in Azure)
      this.container = this.database.container(this.config.cosmos.container);

      // Verify container exists by reading its properties
      await this.container.read();
      this.logger.log(`Cosmos DB container '${this.config.cosmos.container}' ready`);
    } catch (error) {
      this.logger.error('Failed to initialize Cosmos DB. Make sure database and container exist in Azure Portal.', error);
      throw error;
    }
  }

  /**
   * Create a new file document
   */
  async create(input: CreateFileInput): Promise<FileDocument> {
    try {
      const now = new Date().toISOString();
      const id = uuidv4();
      const document: FileDocument = {
        id,
        Artist: id, // Partition key
        fileName: input.fileName,
        originalName: input.originalName,
        blobUrl: input.blobUrl,
        thumbnailUrl: null,
        size: input.size,
        mimeType: input.mimeType,
        status: 'pending',
        metadata: input.metadata || {},
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
      };

      const { resource } = await this.container.items.create<FileDocument>(document);

      if (!resource) {
        throw new Error('Failed to create document: no resource returned');
      }

      this.logger.log(`Created file document: ${resource.id}`);
      return resource;
    } catch (error) {
      this.logger.error('Failed to create file document', error);
      throw error;
    }
  }

  /**
   * Find all file documents
   */
  async findAll(options?: {
    limit?: number;
    offset?: number;
    status?: string;
  }): Promise<FileDocument[]> {
    try {
      let query = 'SELECT * FROM c';
      const parameters: { name: string; value: string | number }[] = [];

      if (options?.status) {
        query += ' WHERE c.status = @status';
        parameters.push({ name: '@status', value: options.status });
      }

      query += ' ORDER BY c.createdAt DESC';

      if (options?.offset !== undefined) {
        query += ` OFFSET ${options.offset}`;
      }

      if (options?.limit !== undefined) {
        query += ` LIMIT ${options.limit}`;
      }

      const querySpec: SqlQuerySpec = {
        query,
        parameters,
      };

      const { resources } = await this.container.items
        .query<FileDocument>(querySpec)
        .fetchAll();

      this.logger.log(`Found ${resources.length} file documents`);
      return resources;
    } catch (error) {
      this.logger.error('Failed to find all file documents', error);
      throw error;
    }
  }

  /**
   * Find a single file document by ID
   */
  async findOne(id: string): Promise<FileDocument | null> {
    try {
      // Artist is the partition key, and we set Artist = id
      const { resource } = await this.container
        .item(id, id) // item(id, partitionKey) where partitionKey = Artist = id
        .read<FileDocument>();

      if (!resource) {
        this.logger.warn(`File document not found: ${id}`);
        return null;
      }

      return resource;
    } catch (error: unknown) {
      // Handle 404 not found
      if (error && typeof error === 'object' && 'code' in error && error.code === 404) {
        this.logger.warn(`File document not found: ${id}`);
        return null;
      }
      this.logger.error(`Failed to find file document: ${id}`, error);
      throw error;
    }
  }

  /**
   * Update a file document
   */
  async update(id: string, input: UpdateFileInput): Promise<FileDocument> {
    try {
      const existing = await this.findOne(id);
      if (!existing) {
        throw new NotFoundException(`File not found: ${id}`);
      }

      const updated: FileDocument = {
        ...existing,
        ...input,
        updatedAt: new Date().toISOString(),
      };

      const { resource } = await this.container
        .item(id, id)
        .replace<FileDocument>(updated);

      if (!resource) {
        throw new Error('Failed to update document: no resource returned');
      }

      this.logger.log(`Updated file document: ${id}`);
      return resource;
    } catch (error) {
      this.logger.error(`Failed to update file document: ${id}`, error);
      throw error;
    }
  }

  /**
   * Delete a file document
   */
  async delete(id: string): Promise<void> {
    try {
      const existing = await this.findOne(id);
      if (!existing) {
        throw new NotFoundException(`File not found: ${id}`);
      }

      await this.container.item(id, id).delete();
      this.logger.log(`Deleted file document: ${id}`);
    } catch (error) {
      this.logger.error(`Failed to delete file document: ${id}`, error);
      throw error;
    }
  }

  /**
   * Count all documents
   */
  async count(status?: string): Promise<number> {
    try {
      let query = 'SELECT VALUE COUNT(1) FROM c';
      const parameters: { name: string; value: string }[] = [];

      if (status) {
        query += ' WHERE c.status = @status';
        parameters.push({ name: '@status', value: status });
      }

      const { resources } = await this.container.items
        .query<number>({ query, parameters })
        .fetchAll();

      return resources[0] || 0;
    } catch (error) {
      this.logger.error('Failed to count documents', error);
      throw error;
    }
  }

  /**
   * Find files by status
   */
  async findByStatus(status: string): Promise<FileDocument[]> {
    return this.findAll({ status });
  }

  /**
   * Update file status
   */
  async updateStatus(
    id: string,
    status: FileDocument['status'],
    errorMessage?: string,
  ): Promise<FileDocument> {
    return this.update(id, {
      status,
      errorMessage: errorMessage || null,
    });
  }

  /**
   * Set thumbnail URL
   */
  async setThumbnailUrl(id: string, thumbnailUrl: string): Promise<FileDocument> {
    return this.update(id, { thumbnailUrl });
  }
}
