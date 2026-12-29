import { Inject, Logger, Optional, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { createCorsOriginValidator } from '../../common/cors.util';
import { extractBearerToken } from '../../common/jwt-auth.guard';
import type { AppEnv } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { ClerkTokenVerifierService } from '../auth/clerk-token-verifier.service';
import { roomCodeParamSchema } from './coop.dto';

@WebSocketGateway({
  namespace: '/coop',
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      const validator = createCorsOriginValidator(
        process.env.CORS_ORIGIN ?? 'http://localhost:3000',
        process.env.NODE_ENV === 'production',
      );
      validator(origin, callback);
    },
    credentials: true,
  },
})
export class CoopGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(CoopGateway.name);

  @WebSocketServer()
  server?: Namespace;

  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly prisma: PrismaService,
    private readonly tokenVerifier: ClerkTokenVerifierService,
    @Optional()
    @Inject(forwardRef(() => AuthService))
    private readonly authService?: AuthService,
  ) {}

  afterInit(server: Namespace): void {
    const corsOrigin = this.config.get('CORS_ORIGIN', { infer: true });
    this.logger.debug(`CoopGateway inicializado (CORS_ORIGIN=${corsOrigin}).`);

    if (typeof server?.use === 'function') {
      server.use((socket, next) => {
        void this.ensureAuthenticated(socket)
          .then((userId) => {
            if (!userId) {
              next(new Error('Não autenticado.'));
              return;
            }
            next();
          })
          .catch(() => next(new Error('Não autenticado.')));
      });
    }
  }

  private extractSocketToken(client: Socket): string | null {
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.trim().length > 0) {
      return authToken.startsWith('Bearer ') ? authToken.slice(7).trim() : authToken.trim();
    }
    const header = client.handshake.headers?.authorization;
    if (typeof header === 'string') {
      return extractBearerToken(header);
    }
    return null;
  }

  private isTokenExpired(client: Socket): boolean {
    const exp = client.data?.tokenExp;
    return typeof exp !== 'number' || !Number.isFinite(exp) || Date.now() / 1000 >= exp;
  }

  private async authenticateSocket(client: Socket): Promise<string | null> {
    if (typeof client.data?.userId === 'string' && client.data.userId) {
      if (this.isTokenExpired(client)) {
        client.data.userId = undefined;
        return null;
      }
      return client.data.userId;
    }

    const token = this.extractSocketToken(client);
    if (!token) {
      return null;
    }

    try {
      const claims = await this.tokenVerifier.verifySessionToken(token);
      let userId: string | undefined;

      if (this.authService) {
        const user = await this.authService.resolveOrProvisionUserFromClerkClaims(claims);
        userId = user.id;
      } else {
        const user = await this.prisma.user.findUnique({
          where: { clerkUserId: claims.sub },
          select: { id: true },
        });
        userId = user?.id;
      }

      if (!userId) {
        return null;
      }

      client.data.userId = userId;
      client.data.tokenExp = claims.exp;
      return userId;
    } catch {
      this.logger.debug('Conexão WebSocket /coop rejeitada: token Clerk RS256 inválido.');
      return null;
    }
  }

  private ensureAuthenticated(client: Socket): Promise<string | null> {
    if (typeof client.data?.userId === 'string' && client.data.userId) {
      if (this.isTokenExpired(client)) {
        client.data.userId = undefined;
        return Promise.resolve(null);
      }
      return Promise.resolve(client.data.userId);
    }
    if (!client.data.authPromise) {
      client.data.authPromise = this.authenticateSocket(client);
    }
    return client.data.authPromise as Promise<string | null>;
  }

  private async assertAuthenticatedSocket(client: Socket): Promise<string | null> {
    if (typeof client.data?.userId === 'string' && client.data.userId) {
      if (this.isTokenExpired(client)) {
        this.logger.debug(`Socket ${client.id} desconectado por expiração do token.`);
        client.emit?.('auth_error', {
          code: 'TOKEN_EXPIRED',
          message: 'Sessão expirada. Reconecte-se com um novo token.',
        });
        client.data.userId = undefined;
        client.disconnect(true);
        return null;
      }
      return client.data.userId;
    }

    const userId = await this.ensureAuthenticated(client);
    if (!userId) {
      client.emit?.('auth_error', {
        code: 'UNAUTHORIZED',
        message: 'Não autenticado.',
      });
      client.disconnect(true);
      return null;
    }
    return userId;
  }

  async handleConnection(client: Socket): Promise<void> {
    const userId = await this.ensureAuthenticated(client);
    if (!userId) {
      client.disconnect(true);
    }
  }

  private readonly socketRateBuckets = new Map<string, { count: number; resetAt: number }>();

  private checkSocketRateLimit(socketId: string): boolean {
    const now = Date.now();
    if (this.socketRateBuckets.size > 1000) {
      for (const [key, bucket] of this.socketRateBuckets.entries()) {
        if (bucket.resetAt <= now) {
          this.socketRateBuckets.delete(key);
        }
      }
    }
    const existing = this.socketRateBuckets.get(socketId);
    if (!existing || existing.resetAt <= now) {
      this.socketRateBuckets.set(socketId, { count: 1, resetAt: now + 10_000 });
      return true;
    }
    if (existing.count >= 15) {
      return false;
    }
    existing.count += 1;
    return true;
  }

  handleDisconnect(client: Socket): void {
    // RF166: Desconexão de socket NÃO altera CoopParticipant.leftAt.
    this.socketRateBuckets.delete(client.id);
  }

  @SubscribeMessage('join_room')
  async handleJoinRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { code?: string },
  ) {
    if (!this.checkSocketRateLimit(client.id)) {
      return { ok: false, error: 'Muitas requisições no socket. Aguarde alguns segundos.' };
    }
    const userId = await this.assertAuthenticatedSocket(client);
    if (!userId) {
      return { ok: false, error: 'Não autenticado ou token expirado.' };
    }

    const parsedCode = roomCodeParamSchema.safeParse(body?.code);
    if (!parsedCode.success) {
      return { ok: false, error: 'Código da sala inválido.' };
    }
    const code = parsedCode.data;

    const room = await this.prisma.coopRoom.findUnique({
      where: { code },
      select: { id: true, code: true, status: true },
    });
    if (!room) {
      return { ok: false, error: 'Sala não encontrada.' };
    }
    if (room.status !== 'OPEN') {
      return { ok: false, error: 'Sala encerrada.' };
    }

    const participant = await this.prisma.coopParticipant.findFirst({
      where: {
        roomId: room.id,
        userId,
        leftAt: null,
        anonymizedAt: null,
      },
      select: { id: true },
    });
    if (!participant) {
      return { ok: false, error: 'Usuário não é participante ativo desta sala.' };
    }

    await this.prisma.coopParticipant.update({
      where: { id: participant.id },
      data: { lastSeenAt: new Date() },
    });

    const channel = `coop:${room.code}`;
    await client.join(channel);
    return { ok: true, room: channel };
  }

  @SubscribeMessage('leave_room')
  async handleLeaveRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { code?: string },
  ) {
    if (!this.checkSocketRateLimit(client.id)) {
      return { ok: false, error: 'Muitas requisições no socket. Aguarde alguns segundos.' };
    }
    const userId = await this.assertAuthenticatedSocket(client);
    if (!userId) {
      return { ok: false, error: 'Não autenticado ou token expirado.' };
    }
    const parsedCode = roomCodeParamSchema.safeParse(body?.code);
    if (!parsedCode.success) {
      return { ok: false, error: 'Código da sala inválido.' };
    }
    const channel = `coop:${parsedCode.data}`;
    await client.leave(channel);
    return { ok: true, room: channel };
  }

  emitToRoom(code: string, event: string, payload: unknown): void {
    if (!this.server) return;
    this.server.to(`coop:${code}`).emit(event, payload);
  }

  async evictUserFromRoom(code: string, userId: string | null | undefined): Promise<void> {
    if (!this.server || !userId) return;
    const channel = `coop:${code}`;
    try {
      const sockets = await this.server.in(channel).fetchSockets();
      for (const socket of sockets) {
        if (socket.data?.userId === userId) {
          socket.leave(channel);
        }
      }
    } catch {
      // Ignore socket eviction errors if adapter is shutting down
    }
  }

  async evictRoom(code: string): Promise<void> {
    if (!this.server) return;
    const channel = `coop:${code}`;
    try {
      const sockets = await this.server.in(channel).fetchSockets();
      for (const socket of sockets) {
        socket.leave(channel);
      }
    } catch {
      // Ignore socket eviction errors if adapter is shutting down
    }
  }
}
