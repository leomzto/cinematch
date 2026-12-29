import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/optional-jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { SocialService } from './social.service';

const createProfileSchema = z.object({
  name: z.string().min(1).max(40),
  avatarKey: z.string().min(1).max(32).optional(),
  isKids: z.boolean().optional(),
  maxBrAge: z.number().int().min(0).max(18).nullable().optional(),
  pin: z.string().regex(/^\d{4}$/).nullable().optional(),
});

const updateProfileSchema = z.object({
  name: z.string().min(1).max(40).optional(),
  avatarKey: z.string().min(1).max(32).optional(),
  isKids: z.boolean().optional(),
  maxBrAge: z.number().int().min(0).max(18).nullable().optional(),
  pin: z.union([z.string().regex(/^\d{4}$/), z.literal('')]).nullable().optional(),
  isDefault: z.boolean().optional(),
});

const verifyPinSchema = z.object({
  pin: z.string().min(1).max(12),
});

const upsertReviewSchema = z.object({
  rating: z.number().int().min(1).max(6).nullable().optional(),
  body: z.string().min(2).max(2000),
  hasSpoiler: z.boolean().optional(),
});

const createCinePartySchema = z.object({
  contentId: z.number().int().positive(),
  seasonNumber: z.number().int().min(0).nullable().optional(),
  episodeNumber: z.number().int().min(0).nullable().optional(),
});

const updateCinePartyStateSchema = z.object({
  isPlaying: z.boolean().optional(),
  positionSeconds: z.number().min(0).optional(),
  lastReaction: z.string().max(32).nullable().optional(),
});

@Controller('social')
export class SocialController {
  constructor(private readonly socialService: SocialService) {}

  @Get('profiles')
  @UseGuards(JwtAuthGuard)
  listProfiles(@CurrentUser() user: AuthenticatedUser) {
    return this.socialService.listProfiles(user.id);
  }

  @Post('profiles')
  @UseGuards(JwtAuthGuard)
  createProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProfileSchema))
    body: z.infer<typeof createProfileSchema>,
  ) {
    return this.socialService.createProfile(user.id, body);
  }

  @Patch('profiles/:id')
  @UseGuards(JwtAuthGuard)
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateProfileSchema))
    body: z.infer<typeof updateProfileSchema>,
  ) {
    return this.socialService.updateProfile(user.id, id, body);
  }

  @Delete('profiles/:id')
  @UseGuards(JwtAuthGuard)
  deleteProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.socialService.deleteProfile(user.id, id);
  }

  @Post('profiles/:id/verify-pin')
  @UseGuards(JwtAuthGuard)
  verifyProfilePin(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(verifyPinSchema))
    body: z.infer<typeof verifyPinSchema>,
  ) {
    return this.socialService.verifyProfilePin(user.id, id, body.pin);
  }

  @Post('follow/:username')
  @UseGuards(JwtAuthGuard)
  followUser(
    @CurrentUser() user: AuthenticatedUser,
    @Param('username') username: string,
  ) {
    return this.socialService.followUser(user.id, username);
  }

  @Delete('follow/:username')
  @UseGuards(JwtAuthGuard)
  unfollowUser(
    @CurrentUser() user: AuthenticatedUser,
    @Param('username') username: string,
  ) {
    return this.socialService.unfollowUser(user.id, username);
  }

  @Get('feed')
  @UseGuards(JwtAuthGuard)
  getFeed(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? Number.parseInt(limit, 10) : 20;
    return this.socialService.getFeed(
      user.id,
      Number.isFinite(parsedLimit) ? parsedLimit : 20,
    );
  }

  @Get('reviews/:contentId')
  @UseGuards(OptionalJwtAuthGuard)
  getTitleReviews(
    @Param('contentId', ParseIntPipe) contentId: number,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.socialService.getTitleReviews(contentId, user?.id);
  }

  @Post('reviews/:contentId')
  @UseGuards(JwtAuthGuard)
  upsertTitleReview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('contentId', ParseIntPipe) contentId: number,
    @Body(new ZodValidationPipe(upsertReviewSchema))
    body: z.infer<typeof upsertReviewSchema>,
  ) {
    return this.socialService.upsertTitleReview(user.id, contentId, body);
  }

  @Post('cineparty')
  @UseGuards(JwtAuthGuard)
  createCineParty(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCinePartySchema))
    body: z.infer<typeof createCinePartySchema>,
  ) {
    return this.socialService.createCineParty(user.id, body);
  }

  @Get('cineparty/:code')
  @UseGuards(JwtAuthGuard)
  getCineParty(@Param('code') code: string) {
    return this.socialService.getCineParty(code);
  }

  @Patch('cineparty/:code/state')
  @UseGuards(JwtAuthGuard)
  updateCinePartyState(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
    @Body(new ZodValidationPipe(updateCinePartyStateSchema))
    body: z.infer<typeof updateCinePartyStateSchema>,
  ) {
    return this.socialService.updateCinePartyState(user.id, code, body);
  }
}
