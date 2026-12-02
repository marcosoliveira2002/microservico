import { status as GrpcStatus } from '@grpc/grpc-js';

export interface FieldViolation {
  readonly field: string;
  readonly description: string;
}

/**
 * Erro de domínio/aplicação. Cada subclasse define o status gRPC retornado ao
 * BFF. A mensagem é SEMPRE segura para o cliente; detalhes internos vão em
 * `cause` (apenas logados, nunca enviados).
 */
export abstract class AppError extends Error {
  abstract readonly grpcCode: GrpcStatus;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  readonly grpcCode = GrpcStatus.INVALID_ARGUMENT;

  constructor(
    readonly violations: readonly FieldViolation[],
    message = 'Requisição inválida',
  ) {
    super(message);
  }
}

export class NotFoundError extends AppError {
  readonly grpcCode = GrpcStatus.NOT_FOUND;
  constructor(resource = 'Recurso', options?: { cause?: unknown }) {
    super(`${resource} não encontrado`, options);
  }
}

export class AlreadyExistsError extends AppError {
  readonly grpcCode = GrpcStatus.ALREADY_EXISTS;
  constructor(message = 'Recurso já existe', options?: { cause?: unknown }) {
    super(message, options);
  }
}

/** Conflito de concorrência otimista (versão divergente): o cliente deve reler e tentar de novo. */
export class ConcurrencyConflictError extends AppError {
  readonly grpcCode = GrpcStatus.ABORTED;
  constructor(message = 'O recurso foi alterado por outra operação; recarregue e tente novamente') {
    super(message);
  }
}

export class FailedPreconditionError extends AppError {
  readonly grpcCode = GrpcStatus.FAILED_PRECONDITION;
}

export class UnauthenticatedError extends AppError {
  readonly grpcCode = GrpcStatus.UNAUTHENTICATED;
  constructor(message = 'Não autenticado', options?: { cause?: unknown }) {
    super(message, options);
  }
}

export class PermissionDeniedError extends AppError {
  readonly grpcCode = GrpcStatus.PERMISSION_DENIED;
  constructor(message = 'Permissão negada') {
    super(message);
  }
}

export class ServiceUnavailableError extends AppError {
  readonly grpcCode = GrpcStatus.UNAVAILABLE;
  constructor(message = 'Serviço temporariamente indisponível', options?: { cause?: unknown }) {
    super(message, options);
  }
}
