import type { Metadata } from '@grpc/grpc-js';
import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionDeniedError, UnauthenticatedError } from '../errors/app-errors.js';
import { getCallState } from '../grpc/call-state.js';
import { IS_PUBLIC_KEY, PERMISSIONS_KEY, ROLES_KEY } from './decorators/auth.decorators.js';

/**
 * Guard global de AUTORIZAÇÃO (RBAC), executado após o `AuthGuard`.
 *
 * - `@Roles('admin', 'gestor')`        → precisa de AO MENOS UM dos papéis.
 * - `@RequirePermissions('a', 'b')`    → precisa de TODAS as permissões.
 * - Decorators na classe e no método são somados.
 * - Sem decorators → basta estar autenticado.
 */
@Injectable()
export class AuthorizationGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, targets)) return true;

    const metadata = context.switchToRpc().getContext<Metadata>();
    const principal = getCallState(metadata).principal;
    if (!principal) throw new UnauthenticatedError();

    const roles = this.reflector.getAllAndMerge<string[]>(ROLES_KEY, targets) ?? [];
    const permissions = this.reflector.getAllAndMerge<string[]>(PERMISSIONS_KEY, targets) ?? [];

    if (roles.length > 0 && !roles.some((role) => principal.roles.includes(role))) {
      throw new PermissionDeniedError();
    }
    if (!permissions.every((permission) => principal.permissions.includes(permission))) {
      throw new PermissionDeniedError();
    }
    return true;
  }
}
