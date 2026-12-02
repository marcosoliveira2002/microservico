import { InvalidEnvironmentError, parseEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgresql://user:pw@localhost:5432/db',
  AUTH_JWT_ISSUER: 'https://auth.test',
  AUTH_JWT_AUDIENCE: 'svc',
  AUTH_JWT_SECRET: 'a'.repeat(32),
};

function issuesOf(env: Record<string, string>): string[] {
  try {
    parseEnv(env);
    return [];
  } catch (error) {
    if (error instanceof InvalidEnvironmentError) return error.issues;
    throw error;
  }
}

describe('envSchema', () => {
  it('aplica defaults seguros', () => {
    const env = parseEnv(base);
    expect(env.GRPC_PORT).toBe(50051);
    expect(env.GRPC_TLS_MODE).toBe('none');
    expect(env.GRPC_REFLECTION).toBe(false);
    expect(env.AUTH_JWT_ALGORITHMS).toEqual(['HS256']);
    expect(env.AUTH_JWT_AUDIENCE).toEqual(['svc']);
    expect(Object.isFrozen(env)).toBe(true);
  });

  it('usa algoritmos assimétricos por padrão com JWKS', () => {
    const { AUTH_JWT_SECRET: _omit, ...rest } = base;
    const env = parseEnv({ ...rest, AUTH_JWT_JWKS_URI: 'https://auth.test/jwks' });
    expect(env.AUTH_JWT_ALGORITHMS).toEqual(['RS256', 'ES256']);
  });

  it('exige exatamente uma fonte de chave', () => {
    expect(issuesOf({ ...base, AUTH_JWT_JWKS_URI: 'https://auth.test/jwks' }).join()).toMatch(
      /exatamente uma/,
    );
    const { AUTH_JWT_SECRET: _omit, ...rest } = base;
    expect(issuesOf(rest).join()).toMatch(/exatamente uma/);
  });

  it('rejeita algoritmo incompatível com a fonte de chave (confusão de algoritmo)', () => {
    expect(issuesOf({ ...base, AUTH_JWT_ALGORITHMS: 'RS256' }).join()).toMatch(/incompatível/);
  });

  it('rejeita segredo curto e URL de banco inválida', () => {
    const issues = issuesOf({ ...base, AUTH_JWT_SECRET: 'curto', DATABASE_URL: 'mysql://x' });
    expect(issues.join()).toMatch(/AUTH_JWT_SECRET/);
    expect(issues.join()).toMatch(/DATABASE_URL/);
  });

  it('exige certificados para TLS e CA para mTLS', () => {
    expect(issuesOf({ ...base, GRPC_TLS_MODE: 'tls' }).join()).toMatch(/GRPC_TLS_CERT_PATH/);
    expect(
      issuesOf({
        ...base,
        GRPC_TLS_MODE: 'mtls',
        GRPC_TLS_CERT_PATH: '/c',
        GRPC_TLS_KEY_PATH: '/k',
      }).join(),
    ).toMatch(/GRPC_TLS_CA_PATH/);
  });

  describe('produção', () => {
    const prod = { ...base, NODE_ENV: 'production', AUTH_JWT_SECRET: 'x'.repeat(40) };

    it('bloqueia transporte sem TLS sem opt-in explícito', () => {
      expect(issuesOf(prod).join()).toMatch(/GRPC_TLS_MODE/);
      expect(issuesOf({ ...prod, GRPC_ALLOW_INSECURE_IN_PRODUCTION: 'true' })).toEqual([]);
    });

    it('bloqueia segredos de exemplo, JWKS http e log debug', () => {
      const issues = issuesOf({
        ...prod,
        GRPC_ALLOW_INSECURE_IN_PRODUCTION: 'true',
        AUTH_JWT_SECRET: 'dev-only-change-me-0123456789abcdef',
        LOG_LEVEL: 'debug',
      });
      expect(issues.join()).toMatch(/AUTH_JWT_SECRET/);
      expect(issues.join()).toMatch(/LOG_LEVEL/);
    });

    it('desliga LOG_PRETTY em produção', () => {
      const env = parseEnv({
        ...prod,
        GRPC_ALLOW_INSECURE_IN_PRODUCTION: 'true',
        LOG_PRETTY: 'true',
      });
      expect(env.LOG_PRETTY).toBe(false);
    });
  });

  it('não vaza valores de variáveis nas mensagens de erro', () => {
    const secret = 'valor-super-secreto';
    const issues = issuesOf({ ...base, AUTH_JWT_SECRET: secret });
    expect(issues.join()).not.toContain(secret);
  });
});
