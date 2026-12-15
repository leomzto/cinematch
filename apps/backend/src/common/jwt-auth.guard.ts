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
import { verifyTvSessionToken } from '../modules/auth/tv-pairing.controller';
import { PrismaService } from '../prisma/prisma.service';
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
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      const tvHeader = request.headers['x-claquet-tv-token'];
      const tvToken = Array.isArray(tvHeader) ? tvHeader[0] : tvHeader;
      const tvUserId = verifyTvSessionToken(tvToken);
      if (tvUserId) {
        const dbUser = await this.prisma.user.findUnique({
          where: { id: tvUserId },
          select: { id: true, email: true, clerkUserId: true },
        });
        if (dbUser) {
          request.user = {
            id: dbUser.id,
            email: dbUser.email,
            clerkUserId: dbUser.clerkUserId ?? undefined,
          };
          return true;
        }
      }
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
