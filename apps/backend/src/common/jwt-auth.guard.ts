import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import jwt from 'jsonwebtoken';
import type { AppEnv } from '../config/env.schema';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedRequest } from './current-user.decorator';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  type: 'access';
  jti?: string;
}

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
    private readonly config: ConfigService<AppEnv, true>,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException('Token de acesso ausente.');
    }

    let payload: AccessTokenPayload;
    try {
      const secret = this.config.get('JWT_ACCESS_SECRET', { infer: true });
      const decoded = jwt.verify(token, secret, {
        algorithms: ['HS256'],
      }) as Partial<AccessTokenPayload>;
      if (decoded.type !== 'access' || typeof decoded.sub !== 'string' || !decoded.sub) {
        throw new UnauthorizedException('Token de acesso inválido.');
      }
      payload = decoded as AccessTokenPayload;
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      throw new UnauthorizedException('Token de acesso inválido ou expirado.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true },
    });
    if (!user) {
      throw new UnauthorizedException('Usuário não encontrado ou sessão encerrada.');
    }

    request.user = { id: user.id, email: user.email };
    return true;
  }
}
