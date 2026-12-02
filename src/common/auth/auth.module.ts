import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './auth.guard.js';
import { AuthorizationGuard } from './authorization.guard.js';
import { JwtVerifier } from './jwt-verifier.service.js';

/**
 * Registra autenticação e autorização como guards GLOBAIS, na ordem:
 * AuthGuard (quem é?) → AuthorizationGuard (pode?).
 */
@Global()
@Module({
  providers: [
    JwtVerifier,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: AuthorizationGuard },
  ],
  exports: [JwtVerifier],
})
export class AuthModule {}
