import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';
import { SessionGuard } from './session.guard';
import { GoogleVerifier } from './google-verifier';

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, SessionService, SessionGuard, GoogleVerifier],
  exports: [SessionService, SessionGuard, AuthService],
})
export class AuthModule {}
