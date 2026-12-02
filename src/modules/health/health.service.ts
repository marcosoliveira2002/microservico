import { type BeforeApplicationShutdown, Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';

export type ServingStatus = 'SERVING' | 'NOT_SERVING';

@Injectable()
export class HealthService implements BeforeApplicationShutdown {
  private shuttingDown = false;

  constructor(private readonly prisma: PrismaService) {}

  /** Ao receber SIGTERM, passa a responder NOT_SERVING para sair do balanceamento. */
  beforeApplicationShutdown(): void {
    this.shuttingDown = true;
  }

  async check(): Promise<ServingStatus> {
    if (this.shuttingDown) return 'NOT_SERVING';
    return (await this.prisma.ping()) ? 'SERVING' : 'NOT_SERVING';
  }
}
