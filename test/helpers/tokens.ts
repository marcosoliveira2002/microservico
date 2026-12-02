import { SignJWT } from 'jose';

export const TEST_SECRET = 'test-secret-0123456789abcdef0123456789abcdef';
export const TEST_ISSUER = 'https://auth.test';
export const TEST_AUDIENCE = 'microservico';

export interface TokenOptions {
  sub?: string;
  roles?: string[];
  permissions?: string[];
  issuer?: string;
  audience?: string;
  expiresIn?: string | number;
  secret?: string;
  extraClaims?: Record<string, unknown>;
}

/** Gera um JWT HS256 de teste (simula o token emitido pelo serviço de auth). */
export async function signTestToken(options: TokenOptions = {}): Promise<string> {
  return new SignJWT({
    roles: options.roles ?? [],
    permissions: options.permissions ?? [],
    ...options.extraClaims,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(options.sub ?? 'user-test')
    .setIssuer(options.issuer ?? TEST_ISSUER)
    .setAudience(options.audience ?? TEST_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? '5m')
    .sign(new TextEncoder().encode(options.secret ?? TEST_SECRET));
}

/** Token com `alg: none` (deve SEMPRE ser rejeitado). */
export function unsignedToken(payload: Record<string, unknown>): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.`;
}
