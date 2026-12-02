import { Metadata, status as GrpcStatus } from '@grpc/grpc-js';
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { type Observable, throwError, TimeoutError } from 'rxjs';
import type { AppLogger } from '../../infra/logger/logger.js';
import { InjectLogger } from '../../infra/logger/logger.module.js';
import { AppError, ValidationError } from '../errors/app-errors.js';
import { getCallState, type GrpcCall } from '../grpc/call-state.js';
import { REQUEST_ID_HEADER } from '../grpc/metadata.util.js';

/** Metadata (trailer) binário com detalhes estruturados do erro, em JSON UTF-8. */
export const ERROR_DETAILS_METADATA_KEY = 'x-error-details-bin';

export interface MappedError {
  code: GrpcStatus;
  message: string;
  details?: Record<string, unknown>;
}

const INTERNAL_MESSAGE = 'Erro interno no serviço';

const SERVER_SIDE_CODES = new Set<GrpcStatus>([
  GrpcStatus.INTERNAL,
  GrpcStatus.UNKNOWN,
  GrpcStatus.DATA_LOSS,
  GrpcStatus.UNAVAILABLE,
  GrpcStatus.DEADLINE_EXCEEDED,
  GrpcStatus.UNIMPLEMENTED,
]);

const SECURITY_CODES = new Set<GrpcStatus>([
  GrpcStatus.UNAUTHENTICATED,
  GrpcStatus.PERMISSION_DENIED,
]);

const HTTP_TO_GRPC: Record<number, GrpcStatus> = {
  400: GrpcStatus.INVALID_ARGUMENT,
  401: GrpcStatus.UNAUTHENTICATED,
  403: GrpcStatus.PERMISSION_DENIED,
  404: GrpcStatus.NOT_FOUND,
  408: GrpcStatus.DEADLINE_EXCEEDED,
  409: GrpcStatus.ALREADY_EXISTS,
  412: GrpcStatus.FAILED_PRECONDITION,
  413: GrpcStatus.RESOURCE_EXHAUSTED,
  429: GrpcStatus.RESOURCE_EXHAUSTED,
  501: GrpcStatus.UNIMPLEMENTED,
  503: GrpcStatus.UNAVAILABLE,
  504: GrpcStatus.DEADLINE_EXCEEDED,
};

function isGrpcStatus(value: unknown): value is GrpcStatus {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 16;
}

/** Erros do Prisma identificados por nome/código (sem acoplar ao client gerado). */
function mapPrismaError(exception: Error): MappedError | undefined {
  const code = (exception as { code?: unknown }).code;
  if (exception.name === 'PrismaClientKnownRequestError' && typeof code === 'string') {
    switch (code) {
      case 'P2002':
        return { code: GrpcStatus.ALREADY_EXISTS, message: 'Registro duplicado' };
      case 'P2025':
        return { code: GrpcStatus.NOT_FOUND, message: 'Registro não encontrado' };
      case 'P2003':
        return {
          code: GrpcStatus.FAILED_PRECONDITION,
          message: 'Violação de integridade referencial',
        };
      case 'P2024':
      case 'P1001':
      case 'P1002':
        return { code: GrpcStatus.UNAVAILABLE, message: 'Banco de dados indisponível' };
      default:
        return undefined;
    }
  }
  if (exception.name === 'PrismaClientInitializationError') {
    return { code: GrpcStatus.UNAVAILABLE, message: 'Banco de dados indisponível' };
  }
  return undefined;
}

/**
 * Converte QUALQUER exceção em um status gRPC seguro.
 *
 * - Erros de domínio (`AppError`) → código e mensagem definidos pela aplicação.
 * - Erros inesperados → `INTERNAL` com mensagem genérica (sem stack, SQL ou
 *   detalhes internos); o erro completo vai apenas para o log.
 * - Sempre devolve o `x-request-id` no trailer para correlação no BFF.
 */
@Catch()
export class GrpcExceptionFilter implements ExceptionFilter {
  private readonly logger: AppLogger;

  constructor(@InjectLogger() rootLogger: AppLogger) {
    this.logger = rootLogger.child({ context: GrpcExceptionFilter.name });
  }

  catch(exception: unknown, host: ArgumentsHost): Observable<never> {
    const metadata = host.getArgByIndex<unknown>(1);
    const call = host.getArgByIndex<GrpcCall | undefined>(2);
    const state = metadata instanceof Metadata ? getCallState(metadata) : undefined;
    const mapped = this.map(exception);

    const trailer = new Metadata();
    if (state) trailer.set(REQUEST_ID_HEADER, state.requestId);
    if (mapped.details) {
      trailer.set(ERROR_DETAILS_METADATA_KEY, Buffer.from(JSON.stringify(mapped.details), 'utf8'));
    }

    this.log(exception, mapped, {
      requestId: state?.requestId,
      rpc: typeof call?.getPath === 'function' ? call.getPath() : undefined,
      sub: state?.principal?.subject,
      durationMs: state ? Math.round(performance.now() - state.startedAt) : undefined,
    });

    return throwError(() => ({
      code: mapped.code,
      message: mapped.message,
      details: mapped.message,
      metadata: trailer,
    }));
  }

  map(exception: unknown): MappedError {
    if (exception instanceof ValidationError) {
      return {
        code: exception.grpcCode,
        message: exception.message,
        details: { violations: exception.violations },
      };
    }
    if (exception instanceof AppError) {
      return { code: exception.grpcCode, message: exception.message };
    }
    if (exception instanceof TimeoutError) {
      return { code: GrpcStatus.DEADLINE_EXCEEDED, message: 'Tempo limite da requisição excedido' };
    }
    if (exception instanceof RpcException) {
      const error = exception.getError();
      if (typeof error === 'object' && error !== null) {
        const { code, message } = error as { code?: unknown; message?: unknown };
        if (isGrpcStatus(code) && typeof message === 'string') return { code, message };
      }
      if (error === 'Forbidden resource') {
        return { code: GrpcStatus.PERMISSION_DENIED, message: 'Permissão negada' };
      }
      return { code: GrpcStatus.INTERNAL, message: INTERNAL_MESSAGE };
    }
    if (exception instanceof HttpException) {
      const code = HTTP_TO_GRPC[exception.getStatus()] ?? GrpcStatus.INTERNAL;
      return { code, message: code === GrpcStatus.INTERNAL ? INTERNAL_MESSAGE : exception.message };
    }
    if (exception instanceof Error) {
      const prisma = mapPrismaError(exception);
      if (prisma) return prisma;
    }
    return { code: GrpcStatus.INTERNAL, message: INTERNAL_MESSAGE };
  }

  private log(exception: unknown, mapped: MappedError, fields: Record<string, unknown>): void {
    const entry = { ...fields, grpcCode: GrpcStatus[mapped.code], grpcStatus: mapped.code };
    if (SERVER_SIDE_CODES.has(mapped.code)) {
      this.logger.error({ ...entry, err: exception }, 'rpc failed');
      return;
    }
    if (SECURITY_CODES.has(mapped.code)) {
      const cause =
        exception instanceof Error && exception.cause instanceof Error
          ? exception.cause.message
          : undefined;
      this.logger.warn({ ...entry, reason: mapped.message, cause }, 'rpc rejected');
      return;
    }
    this.logger.info({ ...entry, reason: mapped.message }, 'rpc failed');
  }
}
