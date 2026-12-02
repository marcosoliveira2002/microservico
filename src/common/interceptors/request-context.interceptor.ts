import { Metadata } from '@grpc/grpc-js';
import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import type { AppLogger } from '../../infra/logger/logger.js';
import { InjectLogger } from '../../infra/logger/logger.module.js';
import { requestContext, type RequestContextStore } from '../context/request-context.js';
import { getCallState, type GrpcCall } from '../grpc/call-state.js';
import { REQUEST_ID_HEADER } from '../grpc/metadata.util.js';

const HEALTH_RPC_PREFIX = '/grpc.health.v1.Health/';

/**
 * - Abre o contexto assíncrono da requisição (requestId, rpc, usuário), que é
 *   incluído automaticamente em todos os logs emitidos durante o RPC.
 * - Devolve `x-request-id` ao BFF no metadata inicial da resposta.
 * - Registra um log de acesso por RPC bem-sucedido (falhas são logadas pelo filtro).
 */
@Injectable()
export class RequestContextInterceptor implements NestInterceptor {
  private readonly logger: AppLogger;

  constructor(@InjectLogger() rootLogger: AppLogger) {
    this.logger = rootLogger.child({ context: 'rpc' });
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'rpc') return next.handle();

    const metadata = context.switchToRpc().getContext<Metadata>();
    const call = context.getArgByIndex<GrpcCall | undefined>(2);
    const state = getCallState(metadata);
    const rpc =
      typeof call?.getPath === 'function'
        ? call.getPath()
        : `${context.getClass().name}.${context.getHandler().name}`;

    this.echoRequestId(call, state.requestId);

    const store: RequestContextStore = {
      requestId: state.requestId,
      rpc,
      ...(state.principal ? { principal: state.principal } : {}),
    };
    // Probes de health rodam a cada poucos segundos: logados só em debug.
    const level = rpc.startsWith(HEALTH_RPC_PREFIX) ? 'debug' : 'info';

    return new Observable((subscriber) =>
      requestContext.run(store, () =>
        next
          .handle()
          .pipe(
            tap({
              complete: () =>
                this.logger[level](
                  {
                    grpcCode: 'OK',
                    grpcStatus: 0,
                    durationMs: Math.round(performance.now() - state.startedAt),
                  },
                  'rpc completed',
                ),
            }),
          )
          .subscribe(subscriber),
      ),
    );
  }

  private echoRequestId(call: GrpcCall | undefined, requestId: string): void {
    if (typeof call?.sendMetadata !== 'function') return;
    try {
      const responseMetadata = new Metadata();
      responseMetadata.set(REQUEST_ID_HEADER, requestId);
      call.sendMetadata(responseMetadata);
    } catch {
      // Metadata já enviado (ex.: chamada cancelada) — não é crítico.
    }
  }
}
