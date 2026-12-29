import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  Logger,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { AuthService } from '../modules/auth/auth.service';
import { ClerkTokenVerifierService } from '../modules/auth/clerk-token-verifier.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from './redis.service';
import type { AuthenticatedRequest } from './current-user.decorator';
import { extractBearerToken } from './jwt-auth.guard';
import { verifyTvSessionTokenPayload } from './tv-token.util';

@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  private readonly logger = new Logger(OptionalJwtAuthGuard.name);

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
      try {
        const tvHeader = request.headers['x-claquet-tv-token'];
        const tvToken = Array.isArray(tvHeader) ? tvHeader[0] : tvHeader;
        const tvPayload = verifyTvSessionTokenPayload(tvToken);
        if (tvPayload) {
          const revokedRemote = await this.redis?.get(`tv:revoked:${tvPayload.jti}`);
          if (revokedRemote === '1') {
            request.user = undefined;
            return true;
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
      } catch (err) {
        this.logger.debug(
          `TV token opcional ignorado: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      request.user = undefined;
      return true;
    }

    try {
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
    } catch (err) {
      this.logger.debug(
        `Token opcional ignorado: ${err instanceof Error ? err.message : String(err)}`,
      );
      request.user = undefined;
      return true;
    }
  }
}
