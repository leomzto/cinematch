import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { RATE_LIMIT_POLICIES } from '@claquet/shared';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  createSavedSearchSchema,
  positiveIntParamSchema,
  searchQuerySchema,
  suggestionsQuerySchema,
  uuidParamSchema,
  type CreateSavedSearchDto,
  type SearchQueryDto,
  type SuggestionsQueryDto,
} from './search.dto';
import { SearchService } from './search.service';

@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({
    default: {
      limit: RATE_LIMIT_POLICIES.search.limit,
      ttl: RATE_LIMIT_POLICIES.search.ttlMs,
    },
  })
  async search(
    @Query(new ZodValidationPipe(searchQuerySchema)) query: SearchQueryDto,
    @Req() req: Request,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    if (req.headers.authorization && !user) {
      throw new UnauthorizedException('Sessão expirada. Faça login novamente.');
    }
    return this.searchService.search(query, user?.id);
  }

  @Get('suggestions')
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({
    default: {
      limit: RATE_LIMIT_POLICIES.search.limit,
      ttl: RATE_LIMIT_POLICIES.search.ttlMs,
    },
  })
  async suggestions(
    @Query(new ZodValidationPipe(suggestionsQuerySchema)) query: SuggestionsQueryDto,
    @Req() req: Request,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    if (req.headers.authorization && !user) {
      throw new UnauthorizedException('Sessão expirada. Faça login novamente.');
    }
    return this.searchService.getSuggestions(query, user?.id);
  }

  @Get('history')
  @UseGuards(JwtAuthGuard)
  async getHistory(@CurrentUser() user: AuthenticatedUser) {
    return this.searchService.getHistory(user.id);
  }

  @Delete('history/:id')
  @UseGuards(JwtAuthGuard)
  async deleteHistoryItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
  ) {
    return this.searchService.deleteHistoryItem(user.id, id);
  }

  @Delete('history')
  @UseGuards(JwtAuthGuard)
  async clearHistory(@CurrentUser() user: AuthenticatedUser) {
    return this.searchService.clearHistory(user.id);
  }

  @Get('saved')
  @UseGuards(JwtAuthGuard)
  async getSavedSearches(@CurrentUser() user: AuthenticatedUser) {
    return this.searchService.getSavedSearches(user.id);
  }

  @Post('saved')
  @UseGuards(JwtAuthGuard)
  async createSavedSearch(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSavedSearchSchema)) dto: CreateSavedSearchDto,
  ) {
    return this.searchService.createSavedSearch(user.id, dto);
  }

  @Delete('saved/:id')
  @UseGuards(JwtAuthGuard)
  async deleteSavedSearch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidParamSchema)) id: string,
  ) {
    return this.searchService.deleteSavedSearch(user.id, id);
  }

  @Get('people/:id')
  @UseGuards(OptionalJwtAuthGuard)
  async getPerson(
    @Param('id', new ZodValidationPipe(positiveIntParamSchema)) id: number,
    @Req() req: Request,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    if (req.headers.authorization && !user) {
      throw new UnauthorizedException('Sessão expirada. Faça login novamente.');
    }
    return this.searchService.getPersonById(id, user?.id);
  }

  @Get('franchises/:id')
  @UseGuards(OptionalJwtAuthGuard)
  async getFranchise(
    @Param('id', new ZodValidationPipe(positiveIntParamSchema)) id: number,
    @Req() req: Request,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    if (req.headers.authorization && !user) {
      throw new UnauthorizedException('Sessão expirada. Faça login novamente.');
    }
    return this.searchService.getFranchiseById(id, user?.id);
  }
}
