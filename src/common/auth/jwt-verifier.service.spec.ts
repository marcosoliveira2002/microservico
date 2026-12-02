import { exportSPKI, generateKeyPair, SignJWT } from 'jose';
import {
  signTestToken,
  TEST_AUDIENCE,
  TEST_ISSUER,
  TEST_SECRET,
  unsignedToken,
} from '../../../test/helpers/tokens.js';
import { parseEnv } from '../../config/env.js';
import type { Env } from '../../config/env.schema.js';
import { UnauthenticatedError } from '../errors/app-errors.js';
import { JwtVerifier, MAX_TOKEN_LENGTH } from './jwt-verifier.service.js';

const baseEnv = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  AUTH_JWT_ISSUER: TEST_ISSUER,
  AUTH_JWT_AUDIENCE: TEST_AUDIENCE,
};

function secretVerifier(overrides: Record<string, string> = {}): JwtVerifier {
  return new JwtVerifier(
    parseEnv({ ...baseEnv, AUTH_JWT_SECRET: TEST_SECRET, ...overrides }) as Env,
  );
}

const rejectsUnauthenticated = (promise: Promise<unknown>) =>
  expect(promise).rejects.toBeInstanceOf(UnauthenticatedError);

describe('JwtVerifier', () => {
  it('aceita token válido e monta o Principal', async () => {
    const token = await signTestToken({
      sub: 'u-1',
      roles: ['admin', 'admin'],
      permissions: ['example:read'],
      extraClaims: { sid: 's-1' },
    });
    const principal = await secretVerifier().verify(token);
    expect(principal).toMatchObject({
      subject: 'u-1',
      roles: ['admin'],
      permissions: ['example:read'],
      sessionId: 's-1',
    });
    expect(principal.expiresAt).toBeInstanceOf(Date);
    expect(Object.isFrozen(principal)).toBe(true);
  });

  it('aceita permissões como string separada por espaço (scope OAuth)', async () => {
    const token = await signTestToken({ extraClaims: { scope: 'a:read b:write' } });
    const principal = await secretVerifier({ AUTH_JWT_PERMISSIONS_CLAIM: 'scope' }).verify(token);
    expect(principal.permissions).toEqual(['a:read', 'b:write']);
  });

  it('lê claims aninhados (ex.: Keycloak realm_access.roles)', async () => {
    const token = await signTestToken({ extraClaims: { realm_access: { roles: ['gestor'] } } });
    const principal = await secretVerifier({ AUTH_JWT_ROLES_CLAIM: 'realm_access.roles' }).verify(
      token,
    );
    expect(principal.roles).toEqual(['gestor']);
  });

  it('rejeita token expirado com mensagem específica', async () => {
    const token = await signTestToken({ expiresIn: Math.floor(Date.now() / 1000) - 60 });
    await expect(secretVerifier().verify(token)).rejects.toThrow(/expirado/);
  });

  it('rejeita issuer, audience ou assinatura incorretos', async () => {
    const verifier = secretVerifier();
    await rejectsUnauthenticated(verifier.verify(await signTestToken({ issuer: 'https://evil' })));
    await rejectsUnauthenticated(verifier.verify(await signTestToken({ audience: 'outro' })));
    await rejectsUnauthenticated(
      verifier.verify(await signTestToken({ secret: 'outro-segredo-0123456789abcdef0123' })),
    );
  });

  it('rejeita alg=none', async () => {
    const token = unsignedToken({
      sub: 'x',
      iss: TEST_ISSUER,
      aud: TEST_AUDIENCE,
      exp: Math.floor(Date.now() / 1000) + 60,
    });
    await rejectsUnauthenticated(secretVerifier().verify(token));
  });

  it('rejeita tokens enormes antes do parsing', async () => {
    await rejectsUnauthenticated(secretVerifier().verify('a'.repeat(MAX_TOKEN_LENGTH + 1)));
  });

  it('rejeita claims fora do formato (roles não-string)', async () => {
    const token = await signTestToken({ extraClaims: { roles: [1, 2] } });
    await rejectsUnauthenticated(secretVerifier().verify(token));
  });

  describe('chave pública (RS256)', () => {
    it('aceita token RS256 e rejeita HS256 assinado com a chave pública (confusão de algoritmo)', async () => {
      const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
      const pem = await exportSPKI(publicKey);
      const verifier = new JwtVerifier(
        parseEnv({ ...baseEnv, AUTH_JWT_PUBLIC_KEY: pem.replaceAll('\n', '\\n') }) as Env,
      );

      const valid = await new SignJWT({})
        .setProtectedHeader({ alg: 'RS256' })
        .setSubject('u-rsa')
        .setIssuer(TEST_ISSUER)
        .setAudience(TEST_AUDIENCE)
        .setExpirationTime('5m')
        .sign(privateKey);
      await expect(verifier.verify(valid)).resolves.toMatchObject({ subject: 'u-rsa' });

      const forged = await new SignJWT({})
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject('attacker')
        .setIssuer(TEST_ISSUER)
        .setAudience(TEST_AUDIENCE)
        .setExpirationTime('5m')
        .sign(new TextEncoder().encode(pem));
      await rejectsUnauthenticated(verifier.verify(forged));
    });
  });
});
