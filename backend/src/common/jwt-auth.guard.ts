import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
  forwardRef,
} from '@nestjs/common';
import { AuthService } from '../modules/auth/auth.service';
import { ClerkTokenVerifierService } from '../modules/auth/clerk-token-verifier.service';
import { verifyTvSessionTokenPayload } from './tv-token.util';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from './redis.service';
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
    @Optional() private readonly redis?: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      const tvHeader = request.headers['x-claquet-tv-token'];
      const tvToken = Array.isArray(tvHeader) ? tvHeader[0] : tvHeader;
      const tvPayload = verifyTvSessionTokenPayload(tvToken);
      if (tvPayload) {
        const revokedRemote = await this.redis?.get(`tv:revoked:${tvPayload.jti}`);
        if (revokedRemote === '1') {
          throw new UnauthorizedException('Sessão de TV revogada.');
        }
        const dbUser = await this.prisma.user.findUnique({
          where: { id: tvPayload.sub },
          select: {
            id: true,
            email: true,
            clerkUserId: true,
            externalAuthUnlinkedAt: true,
          },
        });
        if (dbUser && dbUser.clerkUserId && dbUser.externalAuthUnlinkedAt === null) {
          request.user = {
            id: dbUser.id,
            email: dbUser.email,
            clerkUserId: dbUser.clerkUserId,
            tokenExp: tvPayload.exp,
            authMethod: 'tv',
            tvJti: tvPayload.jti,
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
      authMethod: 'clerk',
    };
    return true;
  }
}
