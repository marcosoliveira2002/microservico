import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Server, ServerCredentials } from '@grpc/grpc-js';
import type { PackageDefinition } from '@grpc/proto-loader';
import { ReflectionService } from '@grpc/reflection';
import { type GrpcOptions, Transport } from '@nestjs/microservices';
import type { Env } from '../config/env.schema.js';
import { PROTO_DIR } from '../config/paths.js';
import { GRPC_PACKAGES, GRPC_PROTO_FILES } from './grpc-services.js';
import { linkFileDependencies } from './reflection.js';

/**
 * Opções de carregamento dos `.proto` (devem ser IGUAIS no BFF):
 * - campos em camelCase, enums como string, int64 como string;
 * - `defaults: false` → campos ausentes chegam como `undefined` (o Zod decide o padrão);
 * - `oneofs: false` → não injeta propriedades virtuais de `optional`.
 */
export const PROTO_LOADER_OPTIONS = {
  keepCase: false,
  longs: String,
  enums: String,
  defaults: false,
  arrays: true,
  objects: false,
  oneofs: false,
  includeDirs: [PROTO_DIR],
};

/** Lê um arquivo de certificado/chave obrigatório (a presença já é validada pelo schema). */
function readFile(path: string | undefined, name: string): Buffer {
  if (!path) throw new Error(`${name} não configurado`);
  return readFileSync(resolve(path));
}

/** Credenciais do servidor: inseguro (dev/mesh), TLS ou mTLS. */
export function buildServerCredentials(env: Env): ServerCredentials {
  if (env.GRPC_TLS_MODE === 'none') return ServerCredentials.createInsecure();

  const keyCertPairs = [
    {
      private_key: readFile(env.GRPC_TLS_KEY_PATH, 'GRPC_TLS_KEY_PATH'),
      cert_chain: readFile(env.GRPC_TLS_CERT_PATH, 'GRPC_TLS_CERT_PATH'),
    },
  ];

  if (env.GRPC_TLS_MODE === 'mtls') {
    // checkClientCertificate=true → handshake falha se o cliente não apresentar
    // um certificado assinado pela CA configurada.
    return ServerCredentials.createSsl(
      readFile(env.GRPC_TLS_CA_PATH, 'GRPC_TLS_CA_PATH'),
      keyCertPairs,
      true,
    );
  }
  return ServerCredentials.createSsl(null, keyCertPairs, false);
}

export function buildGrpcOptions(env: Env): GrpcOptions {
  return {
    transport: Transport.GRPC,
    options: {
      url: `${env.GRPC_HOST}:${env.GRPC_PORT}`,
      package: [...GRPC_PACKAGES],
      protoPath: GRPC_PROTO_FILES.map((file) => resolve(PROTO_DIR, file)),
      loader: PROTO_LOADER_OPTIONS,
      credentials: buildServerCredentials(env),

      // Limites contra abuso de recursos (payloads/metadata gigantes, streams demais).
      maxReceiveMessageLength: env.GRPC_MAX_MESSAGE_BYTES,
      maxSendMessageLength: env.GRPC_MAX_MESSAGE_BYTES,
      maxMetadataSize: env.GRPC_MAX_METADATA_BYTES,
      channelOptions: {
        'grpc.max_concurrent_streams': env.GRPC_MAX_CONCURRENT_STREAMS,
        // Recicla conexões periodicamente (rebalanceamento entre réplicas).
        'grpc.max_connection_age_ms': 30 * 60_000,
        'grpc.max_connection_age_grace_ms': 30_000,
        'grpc.max_connection_idle_ms': 5 * 60_000,
      },
      keepalive: {
        keepaliveTimeMs: 60_000,
        keepaliveTimeoutMs: 20_000,
        // Proteção contra flood de PINGs (ataques HTTP/2 tipo "ping flood").
        http2MinPingIntervalWithoutDataMs: 10_000,
        http2MaxPingStrikes: 2,
      },

      // Encerramento gracioso: termina as chamadas em andamento antes de fechar.
      gracefulShutdown: true,
      gracePeriod: env.GRPC_SHUTDOWN_GRACE_MS,

      // Reflection facilita debug com grpcurl/Postman. Mantenha DESLIGADO em produção.
      ...(env.GRPC_REFLECTION
        ? {
            onLoadPackageDefinition: (pkg: PackageDefinition, server: Server) =>
              new ReflectionService(linkFileDependencies(pkg)).addToServer(server),
          }
        : {}),
    },
  };
}
