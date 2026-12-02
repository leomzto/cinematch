import type { ConfigService } from '@nestjs/config';
import type { Socket } from 'socket.io';
import type { AppEnv } from '../../config/env.schema';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuthService } from '../auth/auth.service';
import type { ClerkTokenVerifierService } from '../auth/clerk-token-verifier.service';
import { CoopGateway } from './coop.gateway';

function createMockConfig(): ConfigService<AppEnv, true> {
  return {
    get: jest.fn().mockReturnValue('http://localhost:3000'),
  } as unknown as ConfigService<AppEnv, true>;
}

function createFakeSocket(overrides: Partial<Socket> = {}): Socket {
  return {
    id: 'sock-1',
    data: {},
    handshake: {
      auth: {},
      query: {},
      headers: {},
    },
    join: jest.fn().mockResolvedValue(undefined),
    leave: jest.fn().mockResolvedValue(undefined),
    emit: jest.fn(),
    disconnect: jest.fn(),
    ...overrides,
  } as unknown as Socket;
}

describe('CoopGateway (Clerk RS256 + Socket.IO exp check + eviction)', () => {
  it('autentica socket via ClerkTokenVerifierService e armazena userId + tokenExp', async () => {
    const exp = Math.floor(Date.now() / 1000) + 300;
    const tokenVerifier = {
      verifySessionToken: jest.fn().mockResolvedValue({
        sub: 'user_clerk_u1',
        email: 'u1@cinematch.dev',
        emailVerified: true,
        scopes: [],
        permissions: [],
        exp,
        iss: 'https://cute-firefly-6254.clerk.accounts.dev',
        raw: {},
      }),
    } as unknown as ClerkTokenVerifierService;

    const authService = {
      resolveOrProvisionUserFromClerkClaims: jest.fn().mockResolvedValue({
        id: 'internal-uuid-1',
        email: 'u1@cinematch.dev',
      }),
    } as unknown as AuthService;

    const prisma = {
      coopRoom: {
        findUnique: jest.fn().mockResolvedValue({ id: 'room-1', code: 'ROOM1', status: 'OPEN' }),
      },
      coopParticipant: {
        findFirst: jest.fn().mockResolvedValue({ id: 'part-1' }),
        update: jest.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService;

    const gateway = new CoopGateway(createMockConfig(), prisma, tokenVerifier, authService);

    const client = createFakeSocket({
      handshake: {
        auth: { token: 'Bearer valid-clerk-rs256-jwt' },
        query: {},
        headers: {},
      } as never,
    });

    await gateway.handleConnection(client);
    expect(client.disconnect).not.toHaveBeenCalled();
    expect(client.data.userId).toBe('internal-uuid-1');
    expect(client.data.tokenExp).toBe(exp);

    const joinRes = await gateway.handleJoinRoom(client, { code: 'room1' });
    expect(joinRes).toEqual({ ok: true, room: 'coop:ROOM1' });
    expect(client.join).toHaveBeenCalledWith('coop:ROOM1');
  });

  it('desconecta socket sem token ou com token inválido em handleConnection', async () => {
    const tokenVerifier = {
      verifySessionToken: jest.fn().mockRejectedValue(new Error('invalid')),
    } as unknown as ClerkTokenVerifierService;
    const gateway = new CoopGateway(
      createMockConfig(),
      {} as PrismaService,
      tokenVerifier,
    );

    const clientNoToken = createFakeSocket();
    await gateway.handleConnection(clientNoToken);
    expect(clientNoToken.disconnect).toHaveBeenCalledWith(true);

    const clientBadToken = createFakeSocket({
      handshake: { auth: { token: 'bad' }, query: {}, headers: {} } as never,
    });
    await gateway.handleConnection(clientBadToken);
    expect(clientBadToken.disconnect).toHaveBeenCalledWith(true);
  });

  it('desconecta e rejeita eventos SubscribeMessage quando tokenExp já expirou', async () => {
    const gateway = new CoopGateway(
      createMockConfig(),
      {} as PrismaService,
      {} as ClerkTokenVerifierService,
    );

    const expiredSocket = createFakeSocket({
      data: {
        userId: 'internal-uuid-1',
        tokenExp: Math.floor(Date.now() / 1000) - 10,
      },
    });

    const joinRes = await gateway.handleJoinRoom(expiredSocket, { code: 'ROOM1' });
    expect(joinRes.ok).toBe(false);
    expect(expiredSocket.emit).toHaveBeenCalledWith(
      'auth_error',
      expect.objectContaining({ code: 'TOKEN_EXPIRED' }),
    );
    expect(expiredSocket.disconnect).toHaveBeenCalledWith(true);

    const expiredLeave = createFakeSocket({
      data: {
        userId: 'internal-uuid-1',
        tokenExp: Math.floor(Date.now() / 1000) - 1,
      },
    });
    const leaveRes = await gateway.handleLeaveRoom(expiredLeave, { code: 'ROOM1' });
    expect(leaveRes.ok).toBe(false);
    expect(expiredLeave.disconnect).toHaveBeenCalledWith(true);
  });

  it('evictRoom remove todos os sockets conectados da sala', async () => {
    const gateway = new CoopGateway(
      createMockConfig(),
      {} as PrismaService,
      {} as ClerkTokenVerifierService,
    );
    const s1 = { data: { userId: 'u1' }, leave: jest.fn() };
    const s2 = { data: { userId: 'u2' }, leave: jest.fn() };
    gateway.server = {
      in: jest.fn().mockReturnValue({
        fetchSockets: jest.fn().mockResolvedValue([s1, s2]),
      }),
    } as never;

    await gateway.evictRoom('ROOM99');
    expect(s1.leave).toHaveBeenCalledWith('coop:ROOM99');
    expect(s2.leave).toHaveBeenCalledWith('coop:ROOM99');
  });
});
