import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
  forwardRef,
} from '@nestjs/common';
import { AuthService } from '../modules/auth/auth.service';
import { ClerkTokenVerifierService } from '../modules/auth/clerk-token-verifier.service';
import type { AuthenticatedRequest } from './current-user.decorator';

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1]) {
    return null;
  }
  return parts[1];
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(ClerkTokenVerifierService)
    private readonly tokenVerifier: ClerkTokenVerifierService,
    @Inject(forwardRef(() => AuthService))
    private readonly authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException('Token de acesso ausente.');
    }

    const claims = await this.tokenVerifier.verifySessionToken(token);
    const user = await this.authService.resolveOrProvisionUserFromClerkClaims(claims);

    request.user = {
      id: user.id,
      email: user.email,
      clerkUserId: user.clerkUserId ?? claims.sub,
      scopes: claims.scopes,
      permissions: claims.permissions,
      tokenExp: claims.exp,
    };
    return true;
  }
}
