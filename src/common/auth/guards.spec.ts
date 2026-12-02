import { Metadata } from '@grpc/grpc-js';
import { Reflector } from '@nestjs/core';
import { bearer, rpcContext } from '../../../test/helpers/execution-context.js';
import {
  signTestToken,
  TEST_AUDIENCE,
  TEST_ISSUER,
  TEST_SECRET,
} from '../../../test/helpers/tokens.js';
import { parseEnv } from '../../config/env.js';
import type { Env } from '../../config/env.schema.js';
import { PermissionDeniedError, UnauthenticatedError } from '../errors/app-errors.js';
import { getCallState } from '../grpc/call-state.js';
import { AuthGuard } from './auth.guard.js';
import { AuthorizationGuard } from './authorization.guard.js';
import { Public, RequirePermissions, Roles } from './decorators/auth.decorators.js';
import { JwtVerifier } from './jwt-verifier.service.js';

class TestController {
  @Public()
  health(): void {}

  open(): void {}

  @RequirePermissions('example:read', 'example:write')
  write(): void {}

  @Roles('admin', 'gestor')
  admin(): void {}
}

const target = (handler: keyof TestController) => ({
  handler: TestController.prototype[handler],
  cls: TestController,
});

function makeEnv(overrides: Record<string, string> = {}): Env {
  return parseEnv({
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    AUTH_JWT_ISSUER: TEST_ISSUER,
    AUTH_JWT_AUDIENCE: TEST_AUDIENCE,
    AUTH_JWT_SECRET: TEST_SECRET,
    ...overrides,
  }) as Env;
}

describe('AuthGuard', () => {
  const reflector = new Reflector();
  const env = makeEnv();
  const guard = new AuthGuard(reflector, new JwtVerifier(env), env);

  it('libera rotas @Public sem token', async () => {
    await expect(guard.canActivate(rpcContext(target('health')))).resolves.toBe(true);
  });

  it('exige token nas demais rotas (seguro por padrão)', async () => {
    await expect(guard.canActivate(rpcContext(target('open')))).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it('rejeita esquema diferente de Bearer e headers duplicados', async () => {
    const basic = new Metadata();
    basic.set('authorization', 'Basic dXNlcjpwYXNz');
    await expect(guard.canActivate(rpcContext(target('open'), basic))).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );

    const duplicated = bearer(await signTestToken());
    duplicated.add('authorization', `Bearer ${await signTestToken()}`);
    await expect(guard.canActivate(rpcContext(target('open'), duplicated))).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it('popula o principal no estado da chamada', async () => {
    const metadata = bearer(await signTestToken({ sub: 'u-42' }));
    await expect(guard.canActivate(rpcContext(target('open'), metadata))).resolves.toBe(true);
    expect(getCallState(metadata).principal?.subject).toBe('u-42');
  });

  it('com mTLS + allowlist, rejeita certificado de cliente não autorizado', async () => {
    const mtlsEnv = makeEnv({
      GRPC_TLS_MODE: 'mtls',
      GRPC_TLS_CERT_PATH: '/c',
      GRPC_TLS_KEY_PATH: '/k',
      GRPC_TLS_CA_PATH: '/ca',
      GRPC_TLS_ALLOWED_CLIENT_CNS: 'bff',
    });
    const mtlsGuard = new AuthGuard(reflector, new JwtVerifier(mtlsEnv), mtlsEnv);
    const token = await signTestToken();

    await expect(
      mtlsGuard.canActivate(rpcContext(target('open'), bearer(token), { peerCN: 'intruso' })),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(
      mtlsGuard.canActivate(rpcContext(target('open'), bearer(token), { peerCN: 'bff' })),
    ).resolves.toBe(true);
  });
});

describe('AuthorizationGuard', () => {
  const guard = new AuthorizationGuard(new Reflector());
  const env = makeEnv();
  const verifier = new JwtVerifier(env);

  async function authenticated(options: Parameters<typeof signTestToken>[0]): Promise<Metadata> {
    const metadata = new Metadata();
    getCallState(metadata).principal = await verifier.verify(await signTestToken(options));
    return metadata;
  }

  it('sem principal → UNAUTHENTICATED', () => {
    expect(() => guard.canActivate(rpcContext(target('open')))).toThrow(UnauthenticatedError);
  });

  it('exige TODAS as permissões', async () => {
    const partial = await authenticated({ permissions: ['example:read'] });
    expect(() => guard.canActivate(rpcContext(target('write'), partial))).toThrow(
      PermissionDeniedError,
    );
    const full = await authenticated({ permissions: ['example:read', 'example:write'] });
    expect(guard.canActivate(rpcContext(target('write'), full))).toBe(true);
  });

  it('exige AO MENOS UM dos papéis', async () => {
    const none = await authenticated({ roles: ['leitor'] });
    expect(() => guard.canActivate(rpcContext(target('admin'), none))).toThrow(
      PermissionDeniedError,
    );
    const gestor = await authenticated({ roles: ['gestor'] });
    expect(guard.canActivate(rpcContext(target('admin'), gestor))).toBe(true);
  });
});
