import type { Metadata } from '@grpc/grpc-js';
import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectEnv } from '../../config/config.module.js';
import type { Env } from '../../config/env.schema.js';
import { PermissionDeniedError, UnauthenticatedError } from '../errors/app-errors.js';
import { getCallState, type GrpcCall } from '../grpc/call-state.js';
import { IS_PUBLIC_KEY } from './decorators/auth.decorators.js';
import { JwtVerifier } from './jwt-verifier.service.js';

const BEARER_PATTERN = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

/**
 * Guard global de AUTENTICAÇÃO (seguro por padrão: todo RPC exige token,
 * exceto os marcados com `@Public()`).
 *
 * Fluxo: front → cookie → BFF (decodifica/valida sessão) → gRPC com
 * `authorization: Bearer <token>` → este guard valida o token de novo
 * (zero trust: o microserviço não confia apenas na rede).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly verifier: JwtVerifier,
    @InjectEnv() private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Este serviço só expõe gRPC. Qualquer outro tipo de contexto é negado.
    if (context.getType() !== 'rpc') throw new PermissionDeniedError();

    const metadata = context.switchToRpc().getContext<Metadata>();
    const call = context.getArgByIndex<GrpcCall | undefined>(2);
    const state = getCallState(metadata);

    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    this.assertAllowedClientCertificate(call);

    const token = this.extractBearerToken(metadata);
    state.principal = await this.verifier.verify(token);
    return true;
  }

  private extractBearerToken(metadata: Metadata): string {
    const values = metadata.get('authorization');
    if (values.length === 0) throw new UnauthenticatedError('Token de acesso ausente');
    if (values.length > 1) throw new UnauthenticatedError('Token de acesso inválido');

    const [header] = values;
    const match = typeof header === 'string' ? BEARER_PATTERN.exec(header) : null;
    if (!match?.[1]) throw new UnauthenticatedError('Token de acesso inválido');
    return match[1];
  }

  /** Com mTLS, restringe quais clientes (ex.: só o BFF) podem chamar o serviço. */
  private assertAllowedClientCertificate(call: GrpcCall | undefined): void {
    const allowed = this.env.GRPC_TLS_ALLOWED_CLIENT_CNS;
    if (!allowed?.length) return;

    const subject = call?.getAuthContext?.().sslPeerCertificate?.subject;
    const commonName = subject?.CN;
    const names = Array.isArray(commonName) ? commonName : [commonName];
    if (!names.some((name) => typeof name === 'string' && allowed.includes(name))) {
      throw new PermissionDeniedError('Cliente não autorizado');
    }
  }
}
