import { z } from 'zod';
import {
  pageSizeSchema,
  safeText,
  uuidSchema,
  versionSchema,
} from '../../common/validation/schemas.js';
import { ExampleStatus } from '../../generated/prisma/client.js';

/**
 * Schemas Zod dos payloads gRPC (fonte da verdade da validação de entrada).
 * Todos são `strictObject`: campos desconhecidos são rejeitados.
 */

const PROTO_STATUS_TO_DOMAIN = {
  EXAMPLE_STATUS_ACTIVE: ExampleStatus.ACTIVE,
  EXAMPLE_STATUS_INACTIVE: ExampleStatus.INACTIVE,
} as const;

/** Enum do proto → enum do domínio. `UNSPECIFIED`/ausente vira `undefined`. */
const optionalStatus = z
  .enum(['EXAMPLE_STATUS_UNSPECIFIED', 'EXAMPLE_STATUS_ACTIVE', 'EXAMPLE_STATUS_INACTIVE'])
  .optional()
  .transform((value) =>
    value === undefined || value === 'EXAMPLE_STATUS_UNSPECIFIED'
      ? undefined
      : PROTO_STATUS_TO_DOMAIN[value],
  );

const name = safeText({ min: 3, max: 120 });
const description = safeText({ max: 1000 });

export const createExampleSchema = z.strictObject({
  name,
  // Texto vazio é tratado como ausente.
  description: description.optional().transform((value) => value || undefined),
  status: optionalStatus,
});
export type CreateExampleInput = z.output<typeof createExampleSchema>;

export const getExampleSchema = z.strictObject({
  id: uuidSchema,
});
export type GetExampleInput = z.output<typeof getExampleSchema>;

export const listExamplesSchema = z.strictObject({
  pageSize: pageSizeSchema,
  pageToken: z.string().max(512).optional(),
  status: optionalStatus,
  search: safeText({ max: 120 })
    .optional()
    .transform((value) => value || undefined),
});
export type ListExamplesInput = z.output<typeof listExamplesSchema>;

export const updateExampleSchema = z
  .strictObject({
    id: uuidSchema,
    version: versionSchema,
    name: name.optional(),
    // Texto vazio LIMPA a descrição (null); ausente mantém o valor atual.
    description: description
      .optional()
      .transform((value) => (value === undefined ? undefined : value || null)),
    status: optionalStatus,
  })
  .refine(
    (input) =>
      input.name !== undefined || input.description !== undefined || input.status !== undefined,
    { message: 'informe ao menos um campo para atualizar', path: ['name'] },
  );
export type UpdateExampleInput = z.output<typeof updateExampleSchema>;

export const deleteExampleSchema = z.strictObject({
  id: uuidSchema,
  version: versionSchema,
});
export type DeleteExampleInput = z.output<typeof deleteExampleSchema>;
