import { Global, Module, forwardRef } from '@nestjs/common';
import { RedisModule } from '../../common/redis.module';
import { CoopModule } from '../coop/coop.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { ClerkTokenVerifierService } from './clerk-token-verifier.service';
import { ClerkWebhookController } from './clerk-webhook.controller';
import { ClerkWebhookService } from './clerk-webhook.service';
import { TvPairingController } from './tv-pairing.controller';

@Global()
@Module({
  imports: [forwardRef(() => CoopModule), RedisModule],
  controllers: [AuthController, ClerkWebhookController, TvPairingController],
  providers: [
    ClerkTokenVerifierService,
    AuthService,
    ClerkWebhookService,
  ],
  exports: [
    AuthService,
    ClerkTokenVerifierService,
    ClerkWebhookService,
  ],
})
export class AuthModule {}
