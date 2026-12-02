import { z } from 'zod';

/**
 * Caracteres de controle (exceto \t, \n e \r) e marcadores bidirecionais
 * usados em ataques de spoofing de texto ("Trojan Source").
 */
const UNSAFE_CHARS = new RegExp(
  // oxlint-disable-next-line no-control-regex -- intencional: o objetivo é detectar esses caracteres.
  '[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F\\u202A-\\u202E\\u2066-\\u2069]',
);

/**
 * Texto seguro: normaliza Unicode (NFC), remove espaços nas pontas e rejeita
 * caracteres de controle. Use para todo texto livre vindo do cliente.
 */
export const safeText = (opts: { min?: number; max: number }) =>
  z
    .string()
    .transform((value) => value.normalize('NFC').trim())
    .pipe(
      z
        .string()
        .min(opts.min ?? 0)
        .max(opts.max)
        .refine((value) => !UNSAFE_CHARS.test(value), 'contém caracteres não permitidos'),
    );

export const uuidSchema = z.uuid({ error: 'identificador inválido' });

/** Versão para concorrência otimista. */
export const versionSchema = z.number().int().min(1).max(2_147_483_647);

/** Tamanho de página: 1..100, padrão 20. `0`/ausente (default do proto3) vira o padrão. */
export const pageSizeSchema = z
  .number()
  .int()
  .min(0)
  .max(100)
  .optional()
  .transform((value) => (value === undefined || value === 0 ? 20 : value));
