import { z } from 'zod';

/**
 * Esquema das variáveis de ambiente. A aplicação NÃO sobe se alguma variável
 * estiver inválida (fail fast), e as regras de segurança de produção são
 * validadas aqui, antes de qualquer conexão ser aberta.
 */

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const csv = z.string().transform((value) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0),
);

const optionalNonEmpty = z
  .string()
  .trim()
  .transform((value) => (value.length === 0 ? undefined : value))
  .optional();

export const ASYMMETRIC_JWT_ALGORITHMS = [
  'RS256',
  'RS384',
  'RS512',
  'PS256',
  'PS384',
  'PS512',
  'ES256',
  'ES384',
  'ES512',
  'EdDSA',
] as const;
export const SYMMETRIC_JWT_ALGORITHMS = ['HS256', 'HS384', 'HS512'] as const;
const ALL_JWT_ALGORITHMS = [...ASYMMETRIC_JWT_ALGORITHMS, ...SYMMETRIC_JWT_ALGORITHMS] as const;

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    SERVICE_NAME: z
      .string()
      .regex(/^[a-z][a-z0-9-]{1,62}$/, 'use apenas letras minúsculas, números e hífen')
      .default('microservico'),

    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    LOG_PRETTY: booleanString.default(false),

    // ---------- gRPC ----------
    GRPC_HOST: z.string().min(1).default('0.0.0.0'),
    GRPC_PORT: z.coerce.number().int().min(1).max(65_535).default(50051),
    GRPC_MAX_MESSAGE_BYTES: z.coerce
      .number()
      .int()
      .min(1024)
      .max(64 * 1024 * 1024)
      .default(4 * 1024 * 1024),
    GRPC_MAX_METADATA_BYTES: z.coerce
      .number()
      .int()
      .min(1024)
      .max(64 * 1024)
      .default(16 * 1024),
    GRPC_MAX_CONCURRENT_STREAMS: z.coerce.number().int().min(1).max(10_000).default(100),
    GRPC_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(100).max(300_000).default(15_000),
    GRPC_SHUTDOWN_GRACE_MS: z.coerce.number().int().min(0).max(120_000).default(10_000),
    GRPC_REFLECTION: booleanString.default(false),

    // TLS: none | tls (servidor autenticado) | mtls (servidor e cliente autenticados)
    GRPC_TLS_MODE: z.enum(['none', 'tls', 'mtls']).default('none'),
    GRPC_TLS_CERT_PATH: optionalNonEmpty,
    GRPC_TLS_KEY_PATH: optionalNonEmpty,
    GRPC_TLS_CA_PATH: optionalNonEmpty,
    // Lista (CSV) de Common Names aceitos no certificado do cliente (ex.: "bff").
    GRPC_TLS_ALLOWED_CLIENT_CNS: csv.optional(),
    // Permite rodar sem TLS em produção quando o mTLS é feito por service mesh (Istio/Linkerd).
    GRPC_ALLOW_INSECURE_IN_PRODUCTION: booleanString.default(false),

    // ---------- Banco de dados ----------
    DATABASE_URL: z.url({
      protocol: /^postgres(ql)?$/,
      error: 'DATABASE_URL deve ser uma URL postgres:// ou postgresql://',
    }),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(200).default(10),
    DATABASE_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(5_000),
    DATABASE_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(100).max(300_000).default(10_000),

    // ---------- Autenticação (JWT emitido pelo serviço de auth) ----------
    // Exatamente UMA fonte de chave deve ser configurada (JWKS é o recomendado).
    AUTH_JWT_JWKS_URI: z
      .url({ protocol: /^https?$/, error: 'AUTH_JWT_JWKS_URI deve ser uma URL http(s)' })
      .optional(),
    AUTH_JWT_PUBLIC_KEY: optionalNonEmpty,
    AUTH_JWT_SECRET: optionalNonEmpty,
    AUTH_JWT_ISSUER: z.string().trim().min(1),
    AUTH_JWT_AUDIENCE: csv.pipe(z.array(z.string()).min(1, 'informe ao menos uma audience')),
    AUTH_JWT_ALGORITHMS: csv.pipe(z.array(z.enum(ALL_JWT_ALGORITHMS)).min(1)).optional(),
    AUTH_JWT_CLOCK_TOLERANCE_SEC: z.coerce.number().int().min(0).max(300).default(5),
    AUTH_JWT_MAX_TOKEN_AGE_SEC: z.coerce.number().int().min(1).optional(),
    AUTH_JWT_ROLES_CLAIM: z.string().min(1).default('roles'),
    AUTH_JWT_PERMISSIONS_CLAIM: z.string().min(1).default('permissions'),
  })
  .superRefine((env, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });

    // --- Fonte de chave do JWT ---
    const keySources = [env.AUTH_JWT_JWKS_URI, env.AUTH_JWT_PUBLIC_KEY, env.AUTH_JWT_SECRET].filter(
      Boolean,
    );
    if (keySources.length !== 1) {
      issue(
        'AUTH_JWT_JWKS_URI',
        'configure exatamente uma entre AUTH_JWT_JWKS_URI, AUTH_JWT_PUBLIC_KEY ou AUTH_JWT_SECRET',
      );
    }

    const symmetric = Boolean(env.AUTH_JWT_SECRET);
    const allowed: readonly string[] = symmetric
      ? SYMMETRIC_JWT_ALGORITHMS
      : ASYMMETRIC_JWT_ALGORITHMS;
    for (const alg of env.AUTH_JWT_ALGORITHMS ?? []) {
      if (!allowed.includes(alg)) {
        issue(
          'AUTH_JWT_ALGORITHMS',
          `algoritmo ${alg} incompatível com a fonte de chave configurada (${symmetric ? 'segredo' : 'chave pública'})`,
        );
      }
    }

    if (env.AUTH_JWT_SECRET && Buffer.byteLength(env.AUTH_JWT_SECRET) < 32) {
      issue('AUTH_JWT_SECRET', 'o segredo deve ter pelo menos 32 bytes');
    }

    // --- TLS ---
    if (env.GRPC_TLS_MODE !== 'none') {
      if (!env.GRPC_TLS_CERT_PATH)
        issue('GRPC_TLS_CERT_PATH', 'obrigatório quando GRPC_TLS_MODE != none');
      if (!env.GRPC_TLS_KEY_PATH)
        issue('GRPC_TLS_KEY_PATH', 'obrigatório quando GRPC_TLS_MODE != none');
    }
    if (env.GRPC_TLS_MODE === 'mtls' && !env.GRPC_TLS_CA_PATH) {
      issue('GRPC_TLS_CA_PATH', 'obrigatório quando GRPC_TLS_MODE=mtls');
    }
    if (env.GRPC_TLS_ALLOWED_CLIENT_CNS?.length && env.GRPC_TLS_MODE !== 'mtls') {
      issue('GRPC_TLS_ALLOWED_CLIENT_CNS', 'só pode ser usado com GRPC_TLS_MODE=mtls');
    }

    // --- Regras de produção ---
    if (env.NODE_ENV === 'production') {
      if (env.GRPC_TLS_MODE === 'none' && !env.GRPC_ALLOW_INSECURE_IN_PRODUCTION) {
        issue(
          'GRPC_TLS_MODE',
          'em produção use tls/mtls, ou GRPC_ALLOW_INSECURE_IN_PRODUCTION=true se o mTLS for feito pelo service mesh',
        );
      }
      if (env.AUTH_JWT_JWKS_URI?.startsWith('http://')) {
        issue('AUTH_JWT_JWKS_URI', 'em produção o JWKS deve ser servido via https');
      }
      if (env.AUTH_JWT_SECRET && /change-?me|dev-only|example/i.test(env.AUTH_JWT_SECRET)) {
        issue(
          'AUTH_JWT_SECRET',
          'segredo com valor de exemplo/desenvolvimento não é permitido em produção',
        );
      }
      if (env.LOG_LEVEL === 'trace' || env.LOG_LEVEL === 'debug') {
        issue(
          'LOG_LEVEL',
          'debug/trace não são permitidos em produção (risco de vazamento de dados)',
        );
      }
    }
  })
  .transform((env) => ({
    ...env,
    // Em produção nunca usar pino-pretty (devDependency, e lento).
    LOG_PRETTY: env.NODE_ENV === 'production' ? false : env.LOG_PRETTY,
    AUTH_JWT_ALGORITHMS:
      env.AUTH_JWT_ALGORITHMS ?? (env.AUTH_JWT_SECRET ? ['HS256'] : ['RS256', 'ES256']),
  }));

export type Env = z.infer<typeof envSchema>;
