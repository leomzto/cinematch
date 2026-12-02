import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  Logger,
  forwardRef,
} from '@nestjs/common';
import { AuthService } from '../modules/auth/auth.service';
import { ClerkTokenVerifierService } from '../modules/auth/clerk-token-verifier.service';
import type { AuthenticatedRequest } from './current-user.decorator';
import { extractBearerToken } from './jwt-auth.guard';

@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  private readonly logger = new Logger(OptionalJwtAuthGuard.name);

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
