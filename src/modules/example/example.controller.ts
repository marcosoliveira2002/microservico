import { Controller } from '@nestjs/common';
import { GrpcMethod, Payload } from '@nestjs/microservices';
import {
  CurrentPrincipal,
  RequirePermissions,
} from '../../common/auth/decorators/auth.decorators.js';
import type { Principal } from '../../common/auth/principal.js';
import {
  type ExampleMessage,
  type ListExamplesMessage,
  toExampleMessage,
} from './example.mapper.js';
import {
  type CreateExampleInput,
  createExampleSchema,
  type DeleteExampleInput,
  deleteExampleSchema,
  type GetExampleInput,
  getExampleSchema,
  type ListExamplesInput,
  listExamplesSchema,
  type UpdateExampleInput,
  updateExampleSchema,
} from './example.schemas.js';
import { ExampleService } from './example.service.js';

/**
 * Adaptador gRPC de `example.v1.ExampleService`.
 * Responsável apenas por: validar entrada (Zod), checar permissão e mapear
 * entidade → mensagem. Regras de negócio ficam no `ExampleService`.
 */
@Controller()
export class ExampleController {
  constructor(private readonly examples: ExampleService) {}

  @GrpcMethod('ExampleService', 'CreateExample')
  @RequirePermissions('example:write')
  async create(
    @Payload({ schema: createExampleSchema }) input: CreateExampleInput,
    @CurrentPrincipal() principal: Principal,
  ): Promise<ExampleMessage> {
    return toExampleMessage(await this.examples.create(input, principal));
  }

  @GrpcMethod('ExampleService', 'GetExample')
  @RequirePermissions('example:read')
  async get(
    @Payload({ schema: getExampleSchema }) input: GetExampleInput,
  ): Promise<ExampleMessage> {
    return toExampleMessage(await this.examples.getById(input.id));
  }

  @GrpcMethod('ExampleService', 'ListExamples')
  @RequirePermissions('example:read')
  async list(
    @Payload({ schema: listExamplesSchema }) input: ListExamplesInput,
  ): Promise<ListExamplesMessage> {
    const page = await this.examples.list(input);
    return { items: page.items.map(toExampleMessage), nextPageToken: page.nextPageToken };
  }

  @GrpcMethod('ExampleService', 'UpdateExample')
  @RequirePermissions('example:write')
  async update(
    @Payload({ schema: updateExampleSchema }) input: UpdateExampleInput,
    @CurrentPrincipal() principal: Principal,
  ): Promise<ExampleMessage> {
    return toExampleMessage(await this.examples.update(input, principal));
  }

  @GrpcMethod('ExampleService', 'DeleteExample')
  @RequirePermissions('example:delete')
  async delete(
    @Payload({ schema: deleteExampleSchema }) input: DeleteExampleInput,
    @CurrentPrincipal() principal: Principal,
  ): Promise<Record<string, never>> {
    await this.examples.delete(input, principal);
    return {};
  }
}
