import { StandardSchemaValidationPipe } from '@nestjs/common';
import { z } from 'zod';
import { ValidationError } from '../errors/app-errors.js';

// Mensagens de validação do Zod em português.
z.config(z.locales.ptBR());

const MAX_REPORTED_VIOLATIONS = 50;

/**
 * Pipe global de validação (Standard Schema → Zod).
 *
 * Uso nos controllers:
 *   `@Payload({ schema: createExampleSchema }) input: CreateExampleInput`
 *
 * Falhas viram `INVALID_ARGUMENT` com a lista de violações por campo no
 * trailer `x-error-details-bin`. Chaves `__proto__`/`constructor` são removidas
 * antes da validação (proteção contra prototype pollution).
 */
export function createValidationPipe(): StandardSchemaValidationPipe {
  return new StandardSchemaValidationPipe({
    transform: true,
    exceptionFactory: (issues) =>
      new ValidationError(
        issues.slice(0, MAX_REPORTED_VIOLATIONS).map((issue) => ({
          field:
            issue.path
              ?.map((segment) =>
                typeof segment === 'object' ? String(segment.key) : String(segment),
              )
              .join('.') || '(payload)',
          description: issue.message,
        })),
      ),
  });
}
