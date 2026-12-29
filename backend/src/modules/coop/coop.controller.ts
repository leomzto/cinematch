import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, type AuthenticatedUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  chooseCoopRoundSchema,
  coopUuidParamSchema,
  createCoopRoomSchema,
  inviteCoopRoomSchema,
  joinCoopRoomSchema,
  roomCodeParamSchema,
  skipCoopRoundSchema,
  startCoopRoundSchema,
  voteCoopRoundSchema,
  type ChooseCoopRoundDto,
  type CreateCoopRoomDto,
  type InviteCoopRoomDto,
  type JoinCoopRoomDto,
  type SkipCoopRoundDto,
  type StartCoopRoundDto,
  type VoteCoopRoundDto,
} from './coop.dto';
import { CoopService } from './coop.service';

@Controller('coop/rooms')
@UseGuards(JwtAuthGuard)
export class CoopController {
  constructor(private readonly coopService: CoopService) {}

  @Get()
  async listRooms(@CurrentUser() user: AuthenticatedUser) {
    return this.coopService.listRooms(user.id);
  }

  @Post()
  async createRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCoopRoomSchema)) dto: CreateCoopRoomDto,
  ) {
    return this.coopService.createRoom(user.id, dto);
  }

  @Post('join')
  @HttpCode(HttpStatus.OK)
  async joinRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(joinCoopRoomSchema)) dto: JoinCoopRoomDto,
  ) {
    return this.coopService.joinRoom(user.id, dto);
  }

  @Get(':code')
  async getRoomDetail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code', new ZodValidationPipe(roomCodeParamSchema)) code: string,
  ) {
    return this.coopService.getRoomDetail(user.id, code);
  }

  @Post(':code/leave')
  @HttpCode(HttpStatus.OK)
  async leaveRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code', new ZodValidationPipe(roomCodeParamSchema)) code: string,
  ) {
    return this.coopService.leaveRoom(user.id, code);
  }

  @Post(':code/kick/:participantId')
  @HttpCode(HttpStatus.OK)
  async kickParticipant(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code', new ZodValidationPipe(roomCodeParamSchema)) code: string,
    @Param('participantId', new ZodValidationPipe(coopUuidParamSchema)) participantId: string,
  ) {
    return this.coopService.kickParticipant(user.id, code, participantId);
  }

  @Post(':code/transfer-owner/:participantId')
  @HttpCode(HttpStatus.OK)
  async transferOwner(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code', new ZodValidationPipe(roomCodeParamSchema)) code: string,
    @Param('participantId', new ZodValidationPipe(coopUuidParamSchema)) participantId: string,
  ) {
    return this.coopService.transferOwner(user.id, code, participantId);
  }

  @Post(':code/close')
  @HttpCode(HttpStatus.OK)
  async closeRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code', new ZodValidationPipe(roomCodeParamSchema)) code: string,
  ) {
    return this.coopService.closeRoom(user.id, code);
  }

  @Post(':code/invite')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async inviteByEmail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code', new ZodValidationPipe(roomCodeParamSchema)) code: string,
    @Body(new ZodValidationPipe(inviteCoopRoomSchema)) dto: InviteCoopRoomDto,
  ) {
    return this.coopService.inviteByEmail(user.id, code, dto);
  }

  @Post(':code/rounds')
  async startRound(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code', new ZodValidationPipe(roomCodeParamSchema)) code: string,
    @Body(new ZodValidationPipe(startCoopRoundSchema)) dto: StartCoopRoundDto,
  ) {
    return this.coopService.startRound(user.id, code, dto);
  }

  @Post(':code/rounds/:roundId/vote')
  @HttpCode(HttpStatus.OK)
  async vote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code', new ZodValidationPipe(roomCodeParamSchema)) code: string,
    @Param('roundId', new ZodValidationPipe(coopUuidParamSchema)) roundId: string,
    @Body(new ZodValidationPipe(voteCoopRoundSchema)) dto: VoteCoopRoundDto,
  ) {
    return this.coopService.vote(user.id, code, roundId, dto);
  }

  @Post(':code/rounds/:roundId/skip')
  @HttpCode(HttpStatus.OK)
  async skip(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code', new ZodValidationPipe(roomCodeParamSchema)) code: string,
    @Param('roundId', new ZodValidationPipe(coopUuidParamSchema)) roundId: string,
    @Body(new ZodValidationPipe(skipCoopRoundSchema)) dto: SkipCoopRoundDto,
  ) {
    return this.coopService.skip(user.id, code, roundId, dto);
  }

  @Post(':code/rounds/:roundId/end')
  @HttpCode(HttpStatus.OK)
  async endRound(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code', new ZodValidationPipe(roomCodeParamSchema)) code: string,
    @Param('roundId', new ZodValidationPipe(coopUuidParamSchema)) roundId: string,
  ) {
    return this.coopService.endRound(user.id, code, roundId);
  }

  @Post(':code/rounds/:roundId/choose')
  @HttpCode(HttpStatus.OK)
  async choose(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code', new ZodValidationPipe(roomCodeParamSchema)) code: string,
    @Param('roundId', new ZodValidationPipe(coopUuidParamSchema)) roundId: string,
    @Body(new ZodValidationPipe(chooseCoopRoundSchema)) dto: ChooseCoopRoundDto,
  ) {
    return this.coopService.choose(user.id, code, roundId, dto);
  }
}
