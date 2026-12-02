import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ScopesGuard } from './scopes.guard';

function createContext(user?: Record<string, unknown>) {
  return {
    getHandler: () => () => undefined,
    getClass: () => class Dummy {},
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as never;
}

describe('ScopesGuard', () => {
  it('permite acesso quando nenhum scope ou permission é exigido', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(undefined),
    } as unknown as Reflector;
    const guard = new ScopesGuard(reflector);
    expect(guard.canActivate(createContext())).toBe(true);
  });

  it('lança UnauthorizedException se rota exige scope mas não há user', () => {
    const reflector = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(['admin:sync'])
        .mockReturnValueOnce(undefined),
    } as unknown as Reflector;
    const guard = new ScopesGuard(reflector);
    expect(() => guard.canActivate(createContext(undefined))).toThrow(UnauthorizedException);
  });

  it('valida scopes e permissions exigidos no token Clerk', () => {
    const reflector = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(['read:catalog'])
        .mockReturnValueOnce(['sync:tmdb']),
    } as unknown as Reflector;
    const guard = new ScopesGuard(reflector);

    expect(
      guard.canActivate(
        createContext({
          id: 'u1',
          email: 'a@b.com',
          scopes: ['openid', 'read:catalog'],
          permissions: ['sync:tmdb'],
        }),
      ),
    ).toBe(true);

    const reflectorMissing = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(['read:catalog'])
        .mockReturnValueOnce(['admin:purge']),
    } as unknown as Reflector;
    const guardMissing = new ScopesGuard(reflectorMissing);

    expect(() =>
      guardMissing.canActivate(
        createContext({
          id: 'u1',
          email: 'a@b.com',
          scopes: ['read:catalog'],
          permissions: ['sync:tmdb'],
        }),
      ),
    ).toThrow(ForbiddenException);
  });
});
