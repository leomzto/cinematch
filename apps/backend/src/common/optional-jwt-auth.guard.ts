import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import jwt from 'jsonwebtoken';
import type { AppEnv } from '../config/env.schema';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedRequest } from './current-user.decorator';
import { type AccessTokenPayload, extractBearerToken } from './jwt-auth.guard';

@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      request.user = undefined;
      return true;
    }

    try {
      const secret = this.config.get('JWT_ACCESS_SECRET', { infer: true });
      const decoded = jwt.verify(token, secret, {
        algorithms: ['HS256'],
      }) as Partial<AccessTokenPayload>;
      if (decoded.type === 'access' && typeof decoded.sub === 'string' && decoded.sub) {
        const user = await this.prisma.user.findUnique({
          where: { id: decoded.sub },
          select: { id: true, email: true },
        });
        if (user) {
          request.user = { id: user.id, email: user.email };
          return true;
        }
      }
    } catch {
      // Optional auth ignores expired/invalid tokens and proceeds anonymously
    }

    request.user = undefined;
    return true;
  }
}
