import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  contentIdParamSchema,
  createSessionSchema,
  drawWishlistQuerySchema,
  exportQuerySchema,
  importLibrarySchema,
  libraryListQuerySchema,
  removeWatchedQuerySchema,
  sessionIdParamSchema,
  updateLibraryItemSchema,
  updateSessionSchema,
  type CreateSessionDto,
  type DrawWishlistQueryDto,
  type ExportQueryDto,
  type ImportLibraryDto,
  type LibraryListQueryDto,
  type RemoveWatchedQueryDto,
  type UpdateLibraryItemDto,
  type UpdateSessionDto,
} from './library.dto';
import { LibraryService } from './library.service';

@Controller('library')
@UseGuards(JwtAuthGuard)
export class LibraryController {
  constructor(private readonly libraryService: LibraryService) {}

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(libraryListQuerySchema)) query: LibraryListQueryDto,
  ) {
    return this.libraryService.listLibrary(user.id, query);
  }

  @Get('summary')
  async summary(@CurrentUser() user: AuthenticatedUser) {
    return this.libraryService.getLibrarySummary(user.id);
  }

  @Get('badges')
  async badges(@CurrentUser() user: AuthenticatedUser) {
    return this.libraryService.getLibraryBadges(user.id);
  }

  @Post('import')
  async importFile(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(importLibrarySchema)) dto: ImportLibraryDto,
  ) {
    return this.libraryService.importFromFile(user.id, dto);
  }

  @Get('draw')
  async draw(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(drawWishlistQuerySchema)) query: DrawWishlistQueryDto,
  ) {
    return this.libraryService.drawFromWishlist(user.id, query);
  }

  @Get('watchlist-radar')
  async watchlistRadar(@CurrentUser() user: AuthenticatedUser) {
    return this.libraryService.getWatchlistRadar(user.id);
  }

  @Get('export')
  async exportData(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(exportQuerySchema)) query: ExportQueryDto,
    @Res() res: Response,
  ) {
    const result = await this.libraryService.exportLibrary(user.id, query);
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('X-Export-Id', result.exportId);
    res.status(200).send(result.body);
  }

  @Put(':contentId')
  async updateItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
    @Body(new ZodValidationPipe(updateLibraryItemSchema)) dto: UpdateLibraryItemDto,
  ) {
    return this.libraryService.updateLibraryItem(user.id, contentId, dto);
  }

  @Delete(':contentId/watched')
  async removeWatched(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
    @Query(new ZodValidationPipe(removeWatchedQuerySchema)) query: RemoveWatchedQueryDto,
  ) {
    return this.libraryService.removeFromWatched(user.id, contentId, query);
  }

  @Get(':contentId/sessions')
  async listSessions(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
  ) {
    return this.libraryService.listSessions(user.id, contentId);
  }

  @Post(':contentId/sessions')
  async createSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', new ZodValidationPipe(contentIdParamSchema)) contentId: number,
    @Body(new ZodValidationPipe(createSessionSchema)) dto: CreateSessionDto,
  ) {
    return this.libraryService.createSession(user.id, contentId, dto);
  }

  @Patch('sessions/:sessionId')
  async updateSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId', new ZodValidationPipe(sessionIdParamSchema)) sessionId: string,
    @Body(new ZodValidationPipe(updateSessionSchema)) dto: UpdateSessionDto,
  ) {
    return this.libraryService.updateSession(user.id, sessionId, dto);
  }

  @Delete('sessions/:sessionId')
  async deleteSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId', new ZodValidationPipe(sessionIdParamSchema)) sessionId: string,
  ) {
    return this.libraryService.deleteSession(user.id, sessionId);
  }
}
