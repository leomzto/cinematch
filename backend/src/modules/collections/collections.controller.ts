import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  addCollectionItemSchema,
  collectionDetailQuerySchema,
  contentIdParamSchema,
  createCollectionSchema,
  deleteCollectionQuerySchema,
  duplicateCollectionSchema,
  listCollectionsQuerySchema,
  reorderCollectionItemsSchema,
  shareTokenParamSchema,
  updateCollectionSchema,
  uuidParamSchema,
  type AddCollectionItemDto,
  type CollectionDetailQueryDto,
  type CreateCollectionDto,
  type DeleteCollectionQueryDto,
  type ListCollectionsQueryDto,
  type ReorderCollectionItemsDto,
  type UpdateCollectionDto,
} from './collections.dto';
import { MAX_CUSTOM_COVER_BYTES } from './collections.rules';
import { CollectionsService, type UploadedCoverFile } from './collections.service';

@Controller('collections')
export class CollectionsController {
  constructor(private readonly collectionsService: CollectionsService) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listCollectionsQuerySchema)) query: ListCollectionsQueryDto,
  ) {
    return this.collectionsService.listCollections(user.id, query);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCollectionSchema)) dto: CreateCollectionDto,
  ) {
    return this.collectionsService.createCollection(user.id, dto);
  }

  // Static/specific routes MUST precede :id routes
  @Get('covers/:key')
  async getCover(
    @Param('key') key: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { buffer, mimeType } = await this.collectionsService.readCoverFile(key);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return new StreamableFile(buffer);
  }

  @Get('shared/:token')
  @UseGuards(OptionalJwtAuthGuard)
  async getShared(@Param('token', new ZodValidationPipe(shareTokenParamSchema)) token: string) {
    return this.collectionsService.getSharedCollection(token);
  }

  @Get('suggestions/smart')
  @UseGuards(JwtAuthGuard)
  async listSmartSuggestions(@CurrentUser() user: AuthenticatedUser) {
    return this.collectionsService.listSmartSuggestions(user.id);
  }

  @Post('suggestions/smart/generate')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async generateSmartSuggestions(@CurrentUser() user: AuthenticatedUser) {
    return this.collectionsService.generateSmartSuggestions(user.id);
  }

  @Post('suggestions/:suggestionId/accept')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async acceptSuggestion(
    @CurrentUser() user: AuthenticatedUser,
    @Param('suggestionId', new ZodValidationPipe(uuidParamSchema)) suggestionId: string,
  ) {
    return this.collectionsService.acceptSmartSuggestion(user.id, suggestionId);
  }

  @Post('suggestions/:suggestionId/dismiss')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async dismissSuggestion(
    @CurrentUser() user: AuthenticatedUser,
    @Param('suggestionId', new ZodValidationPipe(uuidParamSchema)) suggestionId: string,
  ) {
    return this.collectionsService.dismissSmartSuggestion(user.id, suggestionId);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  async getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
    @Query(new ZodValidationPipe(collectionDetailQuerySchema)) query: CollectionDetailQueryDto,
  ) {
    return this.collectionsService.getCollectionDetail(user.id, id, query);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
    @Body(new ZodValidationPipe(updateCollectionSchema)) dto: UpdateCollectionDto,
  ) {
    return this.collectionsService.updateCollection(user.id, id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
    @Query(new ZodValidationPipe(deleteCollectionQuerySchema)) query: DeleteCollectionQueryDto,
  ) {
    return this.collectionsService.deleteCollection(user.id, id, query.permanent ?? false);
  }

  @Post(':id/restore')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async restore(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
  ) {
    return this.collectionsService.restoreCollection(user.id, id);
  }

  @Post(':id/duplicate')
  @UseGuards(JwtAuthGuard)
  async duplicate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
    @Body(new ZodValidationPipe(duplicateCollectionSchema)) body?: { name?: string },
  ) {
    const customName =
      body && typeof body.name === 'string' && body.name.trim().length > 0
        ? body.name.trim().slice(0, 120)
        : undefined;
    return this.collectionsService.duplicateCollection(user.id, id, customName);
  }

  @Post(':id/items')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async addItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
    @Body(new ZodValidationPipe(addCollectionItemSchema)) dto: AddCollectionItemDto,
  ) {
    return this.collectionsService.addItem(user.id, id, dto);
  }

  @Delete(':id/items/:contentId')
  @UseGuards(JwtAuthGuard)
  async removeItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
  ) {
    return this.collectionsService.removeItem(user.id, id, contentId);
  }

  @Put(':id/items/reorder')
  @UseGuards(JwtAuthGuard)
  async reorderItems(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
    @Body(new ZodValidationPipe(reorderCollectionItemsSchema)) dto: ReorderCollectionItemsDto,
  ) {
    return this.collectionsService.reorderItems(user.id, id, dto);
  }

  @Post(':id/recalculate')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async recalculate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
  ) {
    return this.collectionsService.recalculateSmartCollection(user.id, id);
  }

  @Post(':id/cover')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_CUSTOM_COVER_BYTES },
    }),
  )
  async uploadCover(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
    @UploadedFile() file?: UploadedCoverFile,
  ) {
    return this.collectionsService.uploadCover(user.id, id, file);
  }

  @Post(':id/share')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async share(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
  ) {
    return this.collectionsService.shareCollection(user.id, id);
  }

  @Delete(':id/share')
  @UseGuards(JwtAuthGuard)
  async revokeShare(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
  ) {
    return this.collectionsService.revokeShare(user.id, id);
  }
}
