import pino from 'pino';
import type { Env } from '../../config/env.schema.js';
import { currentRequestContext } from '../../common/context/request-context.js';

export type AppLogger = pino.Logger;

/**
 * Campos que NUNCA devem aparecer nos logs (tokens, cookies, senhas, chaves).
 * Os caminhos usam a sintaxe do fast-redact.
 */
export const REDACT_PATHS = [
  'authorization',
  'cookie',
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  '*.authorization',
  '*.cookie',
  '*.password',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.secret',
  'metadata.authorization',
  'metadata.cookie',
];

export function createRootLogger(
  env: Pick<Env, 'SERVICE_NAME' | 'NODE_ENV' | 'LOG_LEVEL' | 'LOG_PRETTY'>,
): AppLogger {
  return pino({
    level: env.LOG_LEVEL,
    base: { service: env.SERVICE_NAME, env: env.NODE_ENV },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ level: label }),
    },
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    // Injeta automaticamente o contexto da requisição em todo log.
    mixin() {
      const ctx = currentRequestContext();
      if (!ctx) return {};
      return { requestId: ctx.requestId, rpc: ctx.rpc, sub: ctx.principal?.subject };
    },
    ...(env.LOG_PRETTY
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'SYS:HH:MM:ss.l',
              ignore: 'pid,hostname,service,env',
            },
          },
        }
      : {}),
  });
}

let rootLogger: AppLogger | undefined;

/** Logger raiz único do processo (compartilhado pelo bootstrap e pela DI). */
export function getRootLogger(
  env: Pick<Env, 'SERVICE_NAME' | 'NODE_ENV' | 'LOG_LEVEL' | 'LOG_PRETTY'>,
): AppLogger {
  rootLogger ??= createRootLogger(env);
  return rootLogger;
}
