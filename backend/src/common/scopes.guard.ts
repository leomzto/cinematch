import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from './current-user.decorator';
import {
  REQUIRED_PERMISSIONS_KEY,
  REQUIRED_SCOPES_KEY,
} from './require-scopes.decorator';

@Injectable()
export class ScopesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredScopes =
      this.reflector.getAllAndOverride<string[]>(REQUIRED_SCOPES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    const requiredPermissions =
      this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    if (requiredScopes.length === 0 && requiredPermissions.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) {
      throw new UnauthorizedException('Autenticação necessária.');
    }

    const grantedScopes = new Set(user.scopes ?? []);
    const grantedPermissions = new Set(user.permissions ?? []);

    const hasAllScopes = requiredScopes.every((scope) => grantedScopes.has(scope));
    if (!hasAllScopes) {
      throw new ForbiddenException('Escopos OAuth insuficientes para esta operação.');
    }

    const hasAllPermissions = requiredPermissions.every(
      (permission) => grantedPermissions.has(permission) || grantedScopes.has(permission),
    );
    if (!hasAllPermissions) {
      throw new ForbiddenException('Permissões insuficientes para esta operação.');
    }

    return true;
  }
}
