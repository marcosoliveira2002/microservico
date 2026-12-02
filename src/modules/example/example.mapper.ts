import { type ProtoTimestamp, toProtoTimestamp } from '../../common/grpc/timestamp.util.js';
import type { Example as ExampleEntity } from '../../generated/prisma/client.js';

/** Formato da mensagem `example.v1.Example` (camelCase, conforme o proto-loader). */
export interface ExampleMessage {
  id: string;
  name: string;
  description?: string;
  status: 'EXAMPLE_STATUS_ACTIVE' | 'EXAMPLE_STATUS_INACTIVE';
  version: number;
  createdBy: string;
  updatedBy?: string;
  createdAt: ProtoTimestamp;
  updatedAt: ProtoTimestamp;
}

export interface ListExamplesMessage {
  items: ExampleMessage[];
  nextPageToken: string;
}

/**
 * Entidade → mensagem gRPC. Faça o mapeamento EXPLÍCITO de cada campo:
 * nunca devolva a entidade inteira (evita vazar colunas internas como `deletedAt`).
 */
export function toExampleMessage(entity: ExampleEntity): ExampleMessage {
  return {
    id: entity.id,
    name: entity.name,
    ...(entity.description !== null ? { description: entity.description } : {}),
    status: `EXAMPLE_STATUS_${entity.status}`,
    version: entity.version,
    createdBy: entity.createdBy,
    ...(entity.updatedBy !== null ? { updatedBy: entity.updatedBy } : {}),
    createdAt: toProtoTimestamp(entity.createdAt),
    updatedAt: toProtoTimestamp(entity.updatedAt),
  };
}
