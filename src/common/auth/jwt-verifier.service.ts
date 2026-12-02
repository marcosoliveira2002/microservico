import { createPublicKey, type KeyObject } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { createRemoteJWKSet, errors as joseErrors, type JWTPayload, jwtVerify } from 'jose';
import { z } from 'zod';
import { InjectEnv } from '../../config/config.module.js';
import type { Env } from '../../config/env.schema.js';
import { UnauthenticatedError } from '../errors/app-errors.js';
import type { Principal } from './principal.js';

/** Tokens maiores que isso são rejeitados antes de qualquer parsing (anti-DoS). */
export const MAX_TOKEN_LENGTH = 8192;

type JwksGetter = ReturnType<typeof createRemoteJWKSet>;

/** Aceita lista de strings ou string separada por espaço (formato OAuth `scope`). */
const stringList = z
  .union([
    z.array(z.string().min(1).max(256)).max(1000),
    z
      .string()
      .max(16_384)
      .transform((value) => value.split(' ').filter((item) => item.length > 0)),
  ])
  .optional()
  .transform((value) => value ?? []);

const baseClaimsSchema = z.object({
  sub: z.string().min(1).max(256),
  exp: z.number().int().positive(),
  sid: z.string().min(1).max(256).optional(),
});

/** Lê um claim aninhado, ex.: `realm_access.roles` (Keycloak). */
function readClaim(payload: JWTPayload, path: string): unknown {
  let current: unknown = payload;
  for (const key of path.split('.')) {
    if (typeof current !== 'object' || current === null || !Object.hasOwn(current, key)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/**
 * Verifica o access token (assinatura, algoritmo, `iss`, `aud`, `exp`, `nbf`)
 * de forma LOCAL, sem chamar o serviço de auth a cada requisição.
 *
 * Fontes de chave suportadas (exatamente uma):
 *  - AUTH_JWT_JWKS_URI   → recomendado; suporta rotação de chaves (cache + cooldown).
 *  - AUTH_JWT_PUBLIC_KEY → chave pública PEM fixa.
 *  - AUTH_JWT_SECRET     → HMAC compartilhado (apenas se o serviço de auth exigir).
 */
@Injectable()
export class JwtVerifier {
  /** Função de resolução via JWKS remoto ou chave estática (pública ou segredo). */
  private readonly key: JwksGetter | KeyObject | Uint8Array;

  constructor(@InjectEnv() private readonly env: Env) {
    if (env.AUTH_JWT_JWKS_URI) {
      this.key = createRemoteJWKSet(new URL(env.AUTH_JWT_JWKS_URI), {
        timeoutDuration: 5_000,
        cooldownDuration: 30_000,
        cacheMaxAge: 10 * 60_000,
      });
    } else if (env.AUTH_JWT_PUBLIC_KEY) {
      // Permite PEM em uma linha com "\n" literal (comum em variáveis de ambiente).
      this.key = createPublicKey(env.AUTH_JWT_PUBLIC_KEY.replaceAll('\\n', '\n'));
    } else if (env.AUTH_JWT_SECRET) {
      this.key = new TextEncoder().encode(env.AUTH_JWT_SECRET);
    } else {
      throw new Error('Nenhuma fonte de chave JWT configurada');
    }
  }

  async verify(token: string): Promise<Principal> {
    if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      throw new UnauthenticatedError('Token de acesso inválido');
    }

    const options = {
      issuer: this.env.AUTH_JWT_ISSUER,
      audience: [...this.env.AUTH_JWT_AUDIENCE],
      // Lista explícita: impede `alg: none` e ataques de confusão de algoritmo.
      algorithms: [...this.env.AUTH_JWT_ALGORITHMS],
      clockTolerance: this.env.AUTH_JWT_CLOCK_TOLERANCE_SEC,
      requiredClaims: ['sub', 'exp'],
      ...(this.env.AUTH_JWT_MAX_TOKEN_AGE_SEC
        ? { maxTokenAge: this.env.AUTH_JWT_MAX_TOKEN_AGE_SEC }
        : {}),
    };

    let payload: JWTPayload;
    try {
      const result =
        typeof this.key === 'function'
          ? await jwtVerify(token, this.key, options)
          : await jwtVerify(token, this.key, options);
      payload = result.payload;
    } catch (error) {
      throw this.toUnauthenticated(error);
    }

    const base = baseClaimsSchema.safeParse(payload);
    const roles = stringList.safeParse(readClaim(payload, this.env.AUTH_JWT_ROLES_CLAIM));
    const permissions = stringList.safeParse(
      readClaim(payload, this.env.AUTH_JWT_PERMISSIONS_CLAIM),
    );
    if (!base.success || !roles.success || !permissions.success) {
      throw new UnauthenticatedError('Token de acesso inválido', {
        cause: new Error('claims do token fora do formato esperado'),
      });
    }

    return Object.freeze({
      subject: base.data.sub,
      roles: Object.freeze([...new Set(roles.data)]),
      permissions: Object.freeze([...new Set(permissions.data)]),
      ...(base.data.sid ? { sessionId: base.data.sid } : {}),
      expiresAt: new Date(base.data.exp * 1000),
      claims: Object.freeze({ ...payload }),
    });
  }

  private toUnauthenticated(error: unknown): UnauthenticatedError {
    if (error instanceof joseErrors.JWTExpired) {
      return new UnauthenticatedError('Token de acesso expirado', { cause: error });
    }
    // Mensagem genérica para o cliente (não revela o motivo); o motivo real vai
    // para o log via `cause` (assinatura inválida, iss/aud divergente, JWKS fora...).
    return new UnauthenticatedError('Token de acesso inválido', { cause: error });
  }
}
