import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import { Metadata } from '@grpc/grpc-js';
import { UnauthenticatedError } from '../../errors/app-errors.js';
import { getCallState } from '../../grpc/call-state.js';
import type { Principal } from '../principal.js';

export const IS_PUBLIC_KEY = 'auth:isPublic';
export const ROLES_KEY = 'auth:roles';
export const PERMISSIONS_KEY = 'auth:permissions';

/**
 * Marca um RPC (ou controller) como público — dispensa token.
 * Use APENAS para health checks e endpoints realmente públicos.
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);

/** Exige que o usuário tenha AO MENOS UM dos papéis informados. */
export const Roles = (...roles: string[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);

/** Exige que o usuário tenha TODAS as permissões informadas (ex.: `example:write`). */
export const RequirePermissions = (...permissions: string[]): MethodDecorator & ClassDecorator =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/** Injeta o `Principal` autenticado no handler: `@CurrentPrincipal() user: Principal`. */
export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Principal => {
    const metadata = context.getArgByIndex<unknown>(1);
    const principal = metadata instanceof Metadata ? getCallState(metadata).principal : undefined;
    if (!principal) throw new UnauthenticatedError();
    return principal;
  },
);
