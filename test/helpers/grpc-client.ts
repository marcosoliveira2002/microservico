import { resolve } from 'node:path';
import {
  type Client,
  credentials,
  loadPackageDefinition,
  Metadata,
  type ServiceError,
} from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { PROTO_DIR } from '../../src/config/paths.js';
import { PROTO_LOADER_OPTIONS } from '../../src/grpc/grpc-options.js';
import { GRPC_PROTO_FILES } from '../../src/grpc/grpc-services.js';

export interface UnaryResult<T> {
  response?: T;
  error?: ServiceError;
  headers: Metadata;
}

type UnaryMethod = (
  request: unknown,
  metadata: Metadata,
  callback: (error: ServiceError | null, response: unknown) => void,
) => { on(event: 'metadata', listener: (metadata: Metadata) => void): void };

/**
 * Cliente gRPC de teste — usa os MESMOS .proto e opções de carregamento que o
 * BFF deve usar (é também um exemplo de como o BFF chama este serviço).
 */
export function createTestClient(address: string) {
  const definition = loadSync(
    GRPC_PROTO_FILES.map((file) => resolve(PROTO_DIR, file)),
    PROTO_LOADER_OPTIONS,
  );
  const pkg = loadPackageDefinition(definition) as unknown as {
    example: { v1: { ExampleService: new (addr: string, creds: unknown) => Client } };
    grpc: { health: { v1: { Health: new (addr: string, creds: unknown) => Client } } };
  };
  const example = new pkg.example.v1.ExampleService(address, credentials.createInsecure());
  const health = new pkg.grpc.health.v1.Health(address, credentials.createInsecure());

  function call<T>(
    client: Client,
    method: string,
    request: unknown,
    headers: Record<string, string> = {},
  ): Promise<UnaryResult<T>> {
    const metadata = new Metadata();
    for (const [key, value] of Object.entries(headers)) metadata.set(key, value);
    return new Promise((resolvePromise) => {
      let received = new Metadata();
      const fn = (client as unknown as Record<string, UnaryMethod>)[method];
      if (!fn) throw new Error(`método ${method} não existe`);
      const stream = fn.call(client, request, metadata, (error, response) =>
        resolvePromise(
          error ? { error, headers: received } : { response: response as T, headers: received },
        ),
      );
      stream.on('metadata', (value) => {
        received = value;
      });
    });
  }

  return {
    example: <T>(method: string, request: unknown, headers?: Record<string, string>) =>
      call<T>(example, method, request, headers),
    health: <T>(method: string, request: unknown) => call<T>(health, method, request),
    close: () => {
      example.close();
      health.close();
    },
  };
}

export function errorDetails(error: ServiceError | undefined): unknown {
  const [raw] = error?.metadata?.get('x-error-details-bin') ?? [];
  return raw ? JSON.parse((raw as Buffer).toString('utf8')) : undefined;
}
