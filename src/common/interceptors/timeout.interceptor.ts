import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { type Observable, timeout } from 'rxjs';
import { InjectEnv } from '../../config/config.module.js';
import type { Env } from '../../config/env.schema.js';

/**
 * Limite máximo de tempo por RPC (GRPC_REQUEST_TIMEOUT_MS). Estourado, retorna
 * DEADLINE_EXCEEDED. O deadline enviado pelo próprio cliente (BFF) também é
 * respeitado pelo grpc-js, e o banco tem `statement_timeout` próprio.
 */
@Injectable()
export class TimeoutInterceptor implements NestInterceptor {
  constructor(@InjectEnv() private readonly env: Env) {}

  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(timeout({ first: this.env.GRPC_REQUEST_TIMEOUT_MS }));
  }
}
