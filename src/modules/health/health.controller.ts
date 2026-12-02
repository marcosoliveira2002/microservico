import { Controller } from '@nestjs/common';
import { GrpcMethod, Payload } from '@nestjs/microservices';
import { z } from 'zod';
import { Public } from '../../common/auth/decorators/auth.decorators.js';
import { NotFoundError } from '../../common/errors/app-errors.js';
import { GRPC_SERVICES } from '../../grpc/grpc-services.js';
import { HealthService, type ServingStatus } from './health.service.js';

const healthCheckRequestSchema = z.object({
  service: z.string().max(256).optional().default(''),
});

/**
 * Implementação de `grpc.health.v1.Health/Check`.
 * - `service` vazio → status geral do processo.
 * - nome de um serviço registrado → status do serviço.
 * - serviço desconhecido → NOT_FOUND (conforme a especificação).
 */
@Public()
@Controller()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @GrpcMethod('Health', 'Check')
  async check(
    @Payload({ schema: healthCheckRequestSchema })
    request: z.infer<typeof healthCheckRequestSchema>,
  ): Promise<{ status: ServingStatus }> {
    if (request.service !== '' && !GRPC_SERVICES.includes(request.service)) {
      throw new NotFoundError('Serviço');
    }
    return { status: await this.health.check() };
  }
}
