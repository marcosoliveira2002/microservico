import { Metadata, status } from '@grpc/grpc-js';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { firstValueFrom, TimeoutError } from 'rxjs';
import { createRootLogger } from '../../infra/logger/logger.js';
import {
  ConcurrencyConflictError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from '../errors/app-errors.js';
import { ERROR_DETAILS_METADATA_KEY, GrpcExceptionFilter } from './grpc-exception.filter.js';

const logger = createRootLogger({
  SERVICE_NAME: 'test',
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  LOG_PRETTY: false,
});
const filter = new GrpcExceptionFilter(logger);

function host(metadata = new Metadata()): ArgumentsHost {
  const args = [{}, metadata, { getPath: () => '/x.v1.S/M' }];
  return { getArgByIndex: (i: number) => args[i], getArgs: () => args } as unknown as ArgumentsHost;
}

interface SentError {
  code: number;
  message: string;
  metadata: Metadata;
}

async function sent(exception: unknown, metadata?: Metadata): Promise<SentError> {
  try {
    await firstValueFrom(filter.catch(exception, host(metadata)));
  } catch (error) {
    return error as SentError;
  }
  throw new Error('o filtro deveria emitir erro');
}

describe('GrpcExceptionFilter', () => {
  it.each([
    [new NotFoundError('Example'), status.NOT_FOUND],
    [new ConcurrencyConflictError(), status.ABORTED],
    [new UnauthenticatedError(), status.UNAUTHENTICATED],
    [new TimeoutError(), status.DEADLINE_EXCEEDED],
    [new NotFoundException(), status.NOT_FOUND],
    [new ForbiddenException(), status.PERMISSION_DENIED],
    [new RpcException('Forbidden resource'), status.PERMISSION_DENIED],
    [
      new RpcException({ code: status.FAILED_PRECONDITION, message: 'x' }),
      status.FAILED_PRECONDITION,
    ],
  ])('mapeia %s → código %i', (exception, code) => {
    expect(filter.map(exception).code).toBe(code);
  });

  it('mapeia erros conhecidos do Prisma sem acoplar ao client', () => {
    const p2002 = Object.assign(new Error('Unique constraint failed on (email)'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    });
    expect(filter.map(p2002)).toEqual({
      code: status.ALREADY_EXISTS,
      message: 'Registro duplicado',
    });
  });

  it('erros inesperados viram INTERNAL com mensagem genérica (sem vazar detalhes)', async () => {
    const error = await sent(new Error('SELECT * FROM users WHERE senha = ... stack interno'));
    expect(error.code).toBe(status.INTERNAL);
    expect(error.message).toBe('Erro interno no serviço');
    expect(error.message).not.toContain('SELECT');
  });

  it('envia violações de validação no trailer binário e o x-request-id', async () => {
    const metadata = new Metadata();
    metadata.set('x-request-id', 'req-abc-12345');
    const error = await sent(
      new ValidationError([{ field: 'name', description: 'obrigatório' }]),
      metadata,
    );

    expect(error.code).toBe(status.INVALID_ARGUMENT);
    expect(error.metadata.get('x-request-id')).toEqual(['req-abc-12345']);
    const [details] = error.metadata.get(ERROR_DETAILS_METADATA_KEY);
    expect(JSON.parse((details as Buffer).toString('utf8'))).toEqual({
      violations: [{ field: 'name', description: 'obrigatório' }],
    });
  });

  it('ignora x-request-id com formato inseguro (log injection)', async () => {
    const metadata = new Metadata();
    // grpc-js já bloqueia \n; aqui testamos ASCII "legal" mas fora do padrão permitido.
    metadata.set('x-request-id', 'abc" "level":"fatal" injetado');
    const error = await sent(new NotFoundError(), metadata);
    const [requestId] = error.metadata.get('x-request-id');
    expect(requestId).not.toContain('injetado');
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
  });
});
