import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  createExportSchema,
  exportIdParamSchema,
  retrospectiveYearParamSchema,
  shareTokenParamSchema,
  statsOverviewQuerySchema,
  type CreateExportDto,
  type StatsOverviewQueryDto,
} from './stats.dto';
import { StatsService } from './stats.service';

@Controller('stats')
@UseGuards(JwtAuthGuard)
export class StatsController {
  constructor(private readonly statsService: StatsService) {}

  @Get('overview')
  async getOverview(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(statsOverviewQuerySchema)) query: StatsOverviewQueryDto,
  ) {
    return this.statsService.getOverview(user.id, query.year);
  }
}

@Controller('retrospective')
export class RetrospectiveController {
  constructor(private readonly statsService: StatsService) {}

  // Public shared route MUST precede :year param routes
  @Get('shared/:token')
  async getShared(
    @Param('token', new ZodValidationPipe(shareTokenParamSchema)) token: string,
  ) {
    return this.statsService.getSharedRetrospective(token);
  }

  @Get(':year')
  @UseGuards(JwtAuthGuard)
  async getByYear(
    @CurrentUser() user: AuthenticatedUser,
    @Param('year', new ZodValidationPipe(retrospectiveYearParamSchema)) year: number,
  ) {
    return this.statsService.getRetrospective(user.id, year);
  }

  @Post(':year/generate')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async generate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('year', new ZodValidationPipe(retrospectiveYearParamSchema)) year: number,
  ) {
    return this.statsService.generateRetrospective(user.id, year);
  }

  @Get(':year/image')
  @UseGuards(JwtAuthGuard)
  async getImage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('year', new ZodValidationPipe(retrospectiveYearParamSchema)) year: number,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const buffer = await this.statsService.readRetrospectiveImage(user.id, year);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(buffer);
  }

  @Get(':year/pdf')
  @UseGuards(JwtAuthGuard)
  async getPdf(
    @CurrentUser() user: AuthenticatedUser,
    @Param('year', new ZodValidationPipe(retrospectiveYearParamSchema)) year: number,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const buffer = await this.statsService.readRetrospectivePdf(user.id, year);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="cinematch-retrospectiva-${year}.pdf"`,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(buffer);
  }

  @Post(':year/share')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async share(
    @CurrentUser() user: AuthenticatedUser,
    @Param('year', new ZodValidationPipe(retrospectiveYearParamSchema)) year: number,
  ) {
    return this.statsService.shareRetrospective(user.id, year);
  }

  @Delete(':year/share')
  @UseGuards(JwtAuthGuard)
  async revokeShare(
    @CurrentUser() user: AuthenticatedUser,
    @Param('year', new ZodValidationPipe(retrospectiveYearParamSchema)) year: number,
  ) {
    return this.statsService.revokeRetrospectiveShare(user.id, year);
  }
}

@Controller('exports')
@UseGuards(JwtAuthGuard)
export class ExportsController {
  constructor(private readonly statsService: StatsService) {}

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser) {
    return this.statsService.listExports(user.id);
  }

  @Post()
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createExportSchema)) dto: CreateExportDto,
  ) {
    return this.statsService.createExport(user.id, dto);
  }

  @Get(':id/download')
  async download(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(exportIdParamSchema)) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { buffer, mimeType, filename } = await this.statsService.downloadExport(user.id, id);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(buffer);
  }
}
