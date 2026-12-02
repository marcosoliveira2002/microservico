import { AsyncLocalStorage } from 'node:async_hooks';
import type { Principal } from '../auth/principal.js';

export interface RequestContextStore {
  /** ID de correlação (recebido via metadata `x-request-id` ou gerado). */
  readonly requestId: string;
  /** Caminho do RPC, ex.: `example.v1.ExampleService/GetExample`. */
  readonly rpc: string;
  readonly principal?: Principal;
}

/**
 * Contexto da requisição propagado por toda a cadeia assíncrona
 * (logs, repositórios, chamadas a outros serviços).
 */
export const requestContext = new AsyncLocalStorage<RequestContextStore>();

export function currentRequestContext(): RequestContextStore | undefined {
  return requestContext.getStore();
}
