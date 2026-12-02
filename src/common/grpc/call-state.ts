import type { Metadata, ServerUnaryCall } from '@grpc/grpc-js';
import type { Principal } from '../auth/principal.js';
import { resolveRequestId } from './metadata.util.js';

/**
 * Estado por chamada gRPC, compartilhado entre guards, interceptors, filtros e
 * decorators. Indexado pelo objeto `Metadata` da chamada (WeakMap: liberado
 * automaticamente quando a chamada termina).
 */
export interface CallState {
  readonly requestId: string;
  readonly startedAt: number;
  principal?: Principal;
}

const states = new WeakMap<Metadata, CallState>();

export function getCallState(metadata: Metadata): CallState {
  let state = states.get(metadata);
  if (!state) {
    state = { requestId: resolveRequestId(metadata), startedAt: performance.now() };
    states.set(metadata, state);
  }
  return state;
}

/** Objeto da chamada gRPC (3º argumento do handler) — expõe getPath, getAuthContext, sendMetadata. */
export type GrpcCall = Pick<
  ServerUnaryCall<unknown, unknown>,
  'getPath' | 'getAuthContext' | 'sendMetadata' | 'getPeer'
>;
