/**
 * Healthcheck do container (Docker HEALTHCHECK / probe `exec`).
 * Chama `grpc.health.v1.Health/Check` no próprio processo e sai com:
 *   0 → SERVING | 1 → qualquer outro resultado.
 *
 * Usa apenas variáveis de ambiente mínimas (não valida a config completa).
 * Em TLS/mTLS: HEALTHCHECK_CA_PATH (padrão GRPC_TLS_CA_PATH) e, para mTLS,
 * HEALTHCHECK_CERT_PATH/HEALTHCHECK_KEY_PATH (padrão: certificado do servidor).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  type ChannelCredentials,
  credentials,
  type GrpcObject,
  loadPackageDefinition,
  type ServiceClientConstructor,
} from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { PROTO_DIR } from './config/paths.js';

const env = process.env;
const port = env.GRPC_PORT ?? '50051';
const mode = env.GRPC_TLS_MODE ?? 'none';
const read = (path: string | undefined) => (path ? readFileSync(path) : null);

function buildCredentials(): ChannelCredentials {
  if (mode === 'none') return credentials.createInsecure();
  const ca = read(env.HEALTHCHECK_CA_PATH ?? env.GRPC_TLS_CA_PATH);
  if (mode === 'mtls') {
    return credentials.createSsl(
      ca,
      read(env.HEALTHCHECK_KEY_PATH ?? env.GRPC_TLS_KEY_PATH),
      read(env.HEALTHCHECK_CERT_PATH ?? env.GRPC_TLS_CERT_PATH),
    );
  }
  return credentials.createSsl(ca);
}

const definition = loadSync(resolve(PROTO_DIR, 'grpc/health/v1/health.proto'), {
  enums: String,
});
const grpcPkg = loadPackageDefinition(definition) as unknown as {
  grpc: { health: { v1: GrpcObject & { Health: ServiceClientConstructor } } };
};

// O certificado do servidor é emitido para o nome do serviço, não para 127.0.0.1.
const channelOptions =
  mode === 'none'
    ? {}
    : {
        'grpc.ssl_target_name_override':
          env.HEALTHCHECK_TLS_SERVER_NAME ?? env.SERVICE_NAME ?? 'microservico',
      };

const client = new grpcPkg.grpc.health.v1.Health(
  `127.0.0.1:${port}`,
  buildCredentials(),
  channelOptions,
);

const check = client.Check as unknown as (
  request: { service: string },
  options: { deadline: number },
  callback: (error: Error | null, response?: { status?: string }) => void,
) => void;

check.call(client, { service: '' }, { deadline: Date.now() + 3000 }, (error, response) => {
  client.close();
  if (error || response?.status !== 'SERVING') {
    process.stderr.write(`unhealthy: ${error?.message ?? response?.status ?? 'sem resposta'}\n`);
    process.exit(1);
  }
  process.exit(0);
});
