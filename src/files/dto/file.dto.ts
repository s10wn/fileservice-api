/**
 * File document stored in Cosmos DB
 */
export interface FileDocument {
  id: string;
  Artist: string; // Partition key for Cosmos DB
  fileName: string;
  originalName: string;
  blobUrl: string;
  thumbnailUrl: string | null;
  size: number;
  mimeType: string;
  status: FileStatus;
  metadata: Record<string, unknown>;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export type FileStatus = 'pending' | 'processing' | 'completed' | 'failed';

/**
 * Response DTO for file list
 */
export interface FileListResponseDto {
  files: FileDocument[];
  total: number;
}

/**
 * Response DTO for single file
 */
export interface FileResponseDto {
  file: FileDocument;
}

/**
 * Response DTO for file upload
 */
export interface FileUploadResponseDto {
  file: FileDocument;
  message: string;
}

/**
 * Response DTO for download URL
 */
export interface FileDownloadResponseDto {
  downloadUrl: string;
  fileName: string;
  expiresAt: string;
}

/**
 * Response DTO for file deletion
 */
export interface FileDeleteResponseDto {
  message: string;
  fileId: string;
}

/**
 * Message sent to Service Bus queue for processing
 */
export interface FileProcessingMessage {
  fileId: string;
  blobUrl: string;
  fileName: string;
  mimeType: string;
}

/**
 * Event Grid event data for file processed
 */
export interface FileProcessedEventData {
  fileId: string;
  status: FileStatus;
  thumbnailUrl: string | null;
  duration: number;
  processedAt: string;
}

/**
 * Create file input (internal use)
 */
export interface CreateFileInput {
  originalName: string;
  fileName: string;
  blobUrl: string;
  size: number;
  mimeType: string;
  metadata?: Record<string, unknown>;
}

/**
 * Update file input (internal use)
 */
export interface UpdateFileInput {
  status?: FileStatus;
  thumbnailUrl?: string | null;
  errorMessage?: string | null;
  metadata?: Record<string, unknown>;
}
