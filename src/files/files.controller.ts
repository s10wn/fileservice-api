import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  Body,
  UseInterceptors,
  UploadedFile,
  ParseFilePipe,
  MaxFileSizeValidator,
  HttpCode,
  HttpStatus,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { FilesService } from './files.service';
import {
  FileListResponseDto,
  FileResponseDto,
  FileUploadResponseDto,
  FileDownloadResponseDto,
  FileDeleteResponseDto,
} from './dto/file.dto';

// 50MB max file size
const MAX_FILE_SIZE = 50 * 1024 * 1024;

// Allowed file types
const ALLOWED_MIME_TYPES = [
  // Images
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/tiff',
  'image/bmp',
  'image/svg+xml',
  // Documents
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  // Text
  'text/plain',
  'text/csv',
  'application/json',
  'application/xml',
  // Archives
  'application/zip',
  'application/x-rar-compressed',
  'application/x-7z-compressed',
];

@Controller('files')
export class FilesController {
  private readonly logger = new Logger(FilesController.name);

  constructor(private readonly filesService: FilesService) {}

  /**
   * GET /api/files
   * Get list of all files
   */
  @Get()
  async findAll(
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('status') status?: string,
  ): Promise<FileListResponseDto> {
    this.logger.log('GET /api/files');

    return this.filesService.findAll({
      limit: limit ? parseInt(limit, 10) : undefined,
      offset: offset ? parseInt(offset, 10) : undefined,
      status,
    });
  }

  /**
   * POST /api/files/upload
   * Upload a new file
   */
  @Post('upload')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor('file'))
  async upload(
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: MAX_FILE_SIZE }),
        ],
        fileIsRequired: true,
      }),
    )
    file: Express.Multer.File,
    @Body('metadata') metadataString?: string,
  ): Promise<FileUploadResponseDto> {
    this.logger.log(`POST /api/files/upload - ${file.originalname}`);

    // Validate MIME type
    if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      throw new BadRequestException(
        `File type not allowed: ${file.mimetype}. Allowed types: ${ALLOWED_MIME_TYPES.join(', ')}`,
      );
    }

    // Parse metadata if provided
    let metadata: Record<string, unknown> | undefined;
    if (metadataString) {
      try {
        metadata = JSON.parse(metadataString);
      } catch {
        throw new BadRequestException('Invalid metadata JSON');
      }
    }

    return this.filesService.upload(file, metadata);
  }

  /**
   * GET /api/files/:id
   * Get file information by ID
   */
  @Get(':id')
  async findOne(@Param('id') id: string): Promise<FileResponseDto> {
    this.logger.log(`GET /api/files/${id}`);

    return this.filesService.findOne(id);
  }

  /**
   * GET /api/files/:id/download
   * Get download URL for a file
   */
  @Get(':id/download')
  async getDownloadUrl(@Param('id') id: string): Promise<FileDownloadResponseDto> {
    this.logger.log(`GET /api/files/${id}/download`);

    return this.filesService.getDownloadUrl(id);
  }

  /**
   * GET /api/files/:id/thumbnail
   * Get thumbnail URL for a file
   */
  @Get(':id/thumbnail')
  async getThumbnailUrl(@Param('id') id: string): Promise<FileDownloadResponseDto> {
    this.logger.log(`GET /api/files/${id}/thumbnail`);

    return this.filesService.getThumbnailUrl(id);
  }

  /**
   * DELETE /api/files/:id
   * Delete a file
   */
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async delete(@Param('id') id: string): Promise<FileDeleteResponseDto> {
    this.logger.log(`DELETE /api/files/${id}`);

    return this.filesService.delete(id);
  }

  /**
   * POST /api/files/:id/retry
   * Retry processing for a failed file
   */
  @Post(':id/retry')
  @HttpCode(HttpStatus.OK)
  async retryProcessing(@Param('id') id: string): Promise<FileResponseDto> {
    this.logger.log(`POST /api/files/${id}/retry`);

    return this.filesService.retryProcessing(id);
  }
}
