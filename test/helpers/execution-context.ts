import { Metadata } from '@grpc/grpc-js';
import type { ExecutionContext } from '@nestjs/common';

export interface FakeCallOptions {
  path?: string;
  peerCN?: string;
}

/** Cria um ExecutionContext gRPC falso para testar guards/interceptors isoladamente. */
export function rpcContext(
  target: {
    handler: (...args: never[]) => unknown;
    cls: abstract new (...args: never[]) => unknown;
  },
  metadata: Metadata = new Metadata(),
  options: FakeCallOptions = {},
): ExecutionContext {
  const call = {
    getPath: () => options.path ?? '/test.v1.Service/Method',
    getAuthContext: () =>
      options.peerCN ? { sslPeerCertificate: { subject: { CN: options.peerCN } } } : {},
    sendMetadata: () => undefined,
    getPeer: () => '127.0.0.1:1234',
  };
  const args = [{}, metadata, call];
  return {
    getType: () => 'rpc',
    getArgs: () => args,
    getArgByIndex: (index: number) => args[index],
    getHandler: () => target.handler,
    getClass: () => target.cls,
    switchToRpc: () => ({ getData: () => args[0], getContext: () => metadata }),
    switchToHttp: () => {
      throw new Error('not http');
    },
    switchToWs: () => {
      throw new Error('not ws');
    },
  } as unknown as ExecutionContext;
}

export function bearer(token: string): Metadata {
  const metadata = new Metadata();
  metadata.set('authorization', `Bearer ${token}`);
  return metadata;
}
