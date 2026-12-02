import { envSchema, type Env } from './env.schema.js';

export class InvalidEnvironmentError extends Error {
  constructor(readonly issues: string[]) {
    super(`Variáveis de ambiente inválidas:\n  - ${issues.join('\n  - ')}`);
    this.name = 'InvalidEnvironmentError';
  }
}

/**
 * Valida as variáveis de ambiente. Nunca inclui os VALORES nas mensagens de
 * erro (podem conter segredos), apenas o nome da variável e o problema.
 */
export function parseEnv(source: NodeJS.ProcessEnv): Readonly<Env> {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new InvalidEnvironmentError(
      result.error.issues.map((issue) => `${issue.path.join('.') || '(raiz)'}: ${issue.message}`),
    );
  }
  return Object.freeze(result.data);
}

let cached: Readonly<Env> | undefined;

/** Lê e valida `process.env` uma única vez (resultado imutável e em cache). */
export function loadEnv(): Readonly<Env> {
  cached ??= parseEnv(process.env);
  return cached;
}

/** Apenas para testes. */
export function resetEnvCache(): void {
  cached = undefined;
}
