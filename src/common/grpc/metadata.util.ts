import { randomUUID } from 'node:crypto';
import type { Metadata } from '@grpc/grpc-js';

export const REQUEST_ID_HEADER = 'x-request-id';
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

/** Lê um valor textual único do metadata. Retorna `undefined` se ausente ou repetido. */
export function getSingleMetadataValue(
  metadata: Metadata | undefined,
  key: string,
): string | undefined {
  const values = metadata?.get(key) ?? [];
  if (values.length !== 1) return undefined;
  const [value] = values;
  return typeof value === 'string' ? value : undefined;
}

/**
 * Usa o `x-request-id` recebido somente se tiver formato seguro (evita log
 * injection); caso contrário gera um novo UUID.
 */
export function resolveRequestId(metadata: Metadata | undefined): string {
  const received = getSingleMetadataValue(metadata, REQUEST_ID_HEADER);
  return received && REQUEST_ID_PATTERN.test(received) ? received : randomUUID();
}
