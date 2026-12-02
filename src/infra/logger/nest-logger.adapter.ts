import type { LoggerService } from '@nestjs/common';
import type { AppLogger } from './logger.js';

type Level = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';

/** Adapta o logger interno do Nest para o pino (logs JSON estruturados). */
export class PinoNestLogger implements LoggerService {
  constructor(private readonly logger: AppLogger) {}

  log(message: unknown, ...params: unknown[]): void {
    this.write('info', message, params);
  }
  error(message: unknown, ...params: unknown[]): void {
    this.write('error', message, params);
  }
  warn(message: unknown, ...params: unknown[]): void {
    this.write('warn', message, params);
  }
  debug(message: unknown, ...params: unknown[]): void {
    this.write('debug', message, params);
  }
  verbose(message: unknown, ...params: unknown[]): void {
    this.write('trace', message, params);
  }
  fatal(message: unknown, ...params: unknown[]): void {
    this.write('fatal', message, params);
  }

  private write(level: Level, message: unknown, params: unknown[]): void {
    const rest = [...params];
    // Convenção do Nest: o último parâmetro string é o contexto.
    const context =
      rest.length > 0 && typeof rest.at(-1) === 'string' ? (rest.pop() as string) : undefined;
    const bindings: Record<string, unknown> = context ? { context } : {};

    if (message instanceof Error) {
      this.logger[level]({ ...bindings, err: message }, message.message);
      return;
    }
    // Convenção do Nest para error(): (mensagem, stack, contexto)
    if (level === 'error' && typeof rest[0] === 'string' && rest[0].includes('\n')) {
      bindings.stack = rest.shift();
    }
    if (typeof message === 'object' && message !== null) {
      this.logger[level]({ ...bindings, ...(message as Record<string, unknown>) });
      return;
    }
    this.logger[level](bindings, String(message));
  }
}
