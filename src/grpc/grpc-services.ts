/**
 * Registro central dos contratos gRPC expostos por este serviço.
 * Ao criar um novo domínio, adicione aqui o `.proto`, o pacote e o serviço.
 */

/** Arquivos `.proto` (relativos a `proto/`). */
export const GRPC_PROTO_FILES: readonly string[] = [
  'grpc/health/v1/health.proto',
  'example/v1/example.proto',
];

/** Pacotes protobuf carregados. */
export const GRPC_PACKAGES: readonly string[] = ['grpc.health.v1', 'example.v1'];

/** Nomes completos dos serviços de negócio (usados pelo health check por serviço). */
export const GRPC_SERVICES: readonly string[] = ['example.v1.ExampleService'];
