import { ForbiddenException } from '@nestjs/common';
import {
  revokeTvSessionJti,
  signTvSessionToken,
  verifyTvSessionTokenPayload,
} from '../../common/tv-token.util';
import { AuthController } from './auth.controller';
import type { AuthService } from './auth.service';

describe('TV Session Token & AuthController.deleteMe', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('usa TV_SESSION_SECRET e suporta revogação por jti em verifyTvSessionTokenPayload', () => {
    process.env.TV_SESSION_SECRET = 'super-secret-tv-key-v1';
    const token = signTvSessionToken('user-tv-1');

    const payload = verifyTvSessionTokenPayload(token);
    expect(payload).not.toBeNull();
    expect(payload?.sub).toBe('user-tv-1');
    expect(payload?.jti).toBeTruthy();

    // Alterar segredo invalida o token
    process.env.TV_SESSION_SECRET = 'another-tv-secret';
    expect(verifyTvSessionTokenPayload(token)).toBeNull();

    // Restaurar segredo e revogar jti invalida o token
    process.env.TV_SESSION_SECRET = 'super-secret-tv-key-v1';
    expect(verifyTvSessionTokenPayload(token)).not.toBeNull();
    revokeTvSessionJti(payload!.jti, payload!.exp);
    expect(verifyTvSessionTokenPayload(token)).toBeNull();
  });

  it('rejeita DELETE /auth/me quando authMethod === "tv" com ForbiddenException', async () => {
    const deleteMeSpy = jest.fn();
    const authServiceMock = { deleteMe: deleteMeSpy } as unknown as AuthService;
    const controller = new AuthController(authServiceMock);

    await expect(
      controller.deleteMe(
        {
          id: 'user-tv-1',
          email: 'tv@claquet.app',
          clerkUserId: 'clerk_tv_1',
          authMethod: 'tv',
          tvJti: 'jti-123',
        },
        'false',
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(deleteMeSpy).not.toHaveBeenCalled();
  });
});
