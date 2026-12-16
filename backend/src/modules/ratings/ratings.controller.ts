import { Controller, Get, Header, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { RatingsService } from './ratings.service';

const mediaTypeParamSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.enum(['movie', 'series']));

const ratingIdParamSchema = z.string().trim().min(1).max(32);

@Controller('ratings')
export class RatingsController {
  constructor(private readonly ratingsService: RatingsService) {}

  @Get(':mediaType/:id')
  @Header('Vary', 'Accept-Encoding')
  async getRatings(
    @Param('mediaType', new ZodValidationPipe(mediaTypeParamSchema)) mediaType: 'movie' | 'series',
    @Param('id', new ZodValidationPipe(ratingIdParamSchema)) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.ratingsService.getAggregatedRatings(mediaType, id);
    if (!result.stale && result.ratings.length > 0) {
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    return result;
  }
}
