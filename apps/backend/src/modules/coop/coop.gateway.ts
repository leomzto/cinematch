import { Logger } from '@nestjs/common';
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
import jwt from 'jsonwebtoken';
import type { Namespace, Socket } from 'socket.io';
import { extractBearerToken, type AccessTokenPayload } from '../../common/jwt-auth.guard';
import type { AppEnv } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';

@WebSocketGateway({
  namespace: '/coop',
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      const raw = process.env.CORS_ORIGIN ?? 'http://localhost:3000';
      const allowed = raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (process.env.NODE_ENV !== 'production' && allowed.length === 0) {
        callback(null, true);
        return;
      }
      if (allowed.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('CORS origin not allowed'), false);
      }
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
  ) {}

  afterInit(server: Namespace): void {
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

  private async authenticateSocket(client: Socket): Promise<string | null> {
    if (typeof client.data?.userId === 'string' && client.data.userId) {
      return client.data.userId;
    }

    const token = this.extractSocketToken(client);
    if (!token) {
      return null;
    }

    try {
      const secret = this.config.get('JWT_ACCESS_SECRET', { infer: true });
      const payload = jwt.verify(token, secret, {
        algorithms: ['HS256'],
      }) as Partial<AccessTokenPayload>;

      if (payload.type !== 'access' || typeof payload.sub !== 'string' || !payload.sub) {
        return null;
      }

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true },
      });
      if (!user) {
        return null;
      }

      client.data.userId = user.id;
      return user.id;
    } catch {
      this.logger.debug('Conexão WebSocket /coop rejeitada: JWT inválido.');
      return null;
    }
  }

  private ensureAuthenticated(client: Socket): Promise<string | null> {
    if (typeof client.data?.userId === 'string' && client.data.userId) {
      return Promise.resolve(client.data.userId);
    }
    if (!client.data.authPromise) {
      client.data.authPromise = this.authenticateSocket(client);
    }
    return client.data.authPromise as Promise<string | null>;
  }

  async handleConnection(client: Socket): Promise<void> {
    const userId = await this.ensureAuthenticated(client);
    if (!userId) {
      client.disconnect(true);
    }
  }

  handleDisconnect(): void {
    // RF166: Desconexão de socket NÃO altera CoopParticipant.leftAt.
  }

  @SubscribeMessage('join_room')
  async handleJoinRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { code?: string },
  ) {
    const userId = await this.ensureAuthenticated(client);
    if (!userId) {
      client.disconnect(true);
      return { ok: false, error: 'Não autenticado.' };
    }

    const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : '';
    if (!code) {
      return { ok: false, error: 'Código da sala ausente.' };
    }

    const room = await this.prisma.coopRoom.findUnique({
      where: { code },
      select: { id: true, code: true },
    });
    if (!room) {
      return { ok: false, error: 'Sala não encontrada.' };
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
    const userId = await this.ensureAuthenticated(client);
    if (!userId) {
      client.disconnect(true);
      return { ok: false, error: 'Não autenticado.' };
    }
    const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : '';
    if (!code) {
      return { ok: false, error: 'Código da sala ausente.' };
    }
    const channel = `coop:${code}`;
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
}
