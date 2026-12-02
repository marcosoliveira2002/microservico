import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { InjectEnv } from '../../config/config.module.js';
import type { Env } from '../../config/env.schema.js';
import { PrismaClient } from '../../generated/prisma/client.js';
import type { AppLogger } from '../logger/logger.js';
import { InjectLogger } from '../logger/logger.module.js';

/**
 * Prisma Client (v7) com driver adapter `pg`.
 *
 * Segurança/robustez:
 *  - Pool limitado (DATABASE_POOL_MAX) e timeout de conexão.
 *  - `statement_timeout` no Postgres: nenhuma query roda indefinidamente.
 *  - Use SEMPRE a API tipada ou `$queryRaw` com template literal (parametrizado).
 *    NUNCA `$queryRawUnsafe`/`$executeRawUnsafe` com dados do cliente.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger: AppLogger;

  constructor(@InjectEnv() env: Env, @InjectLogger() rootLogger: AppLogger) {
    const logger = rootLogger.child({ context: PrismaService.name });
    const adapter = new PrismaPg(
      {
        connectionString: env.DATABASE_URL,
        max: env.DATABASE_POOL_MAX,
        connectionTimeoutMillis: env.DATABASE_CONNECTION_TIMEOUT_MS,
        idleTimeoutMillis: 30_000,
        statement_timeout: env.DATABASE_STATEMENT_TIMEOUT_MS,
        application_name: env.SERVICE_NAME,
      },
      {
        onPoolError: (error) => logger.error({ err: error }, 'erro no pool de conexões'),
      },
    );
    super({ adapter });
    this.logger = logger;
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.info('conectado ao banco de dados');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    this.logger.info('conexão com o banco encerrada');
  }

  /** Usado pelo health check. */
  async ping(): Promise<boolean> {
    try {
      await this.$queryRaw`SELECT 1`;
      return true;
    } catch (error) {
      this.logger.warn({ err: error }, 'health check do banco falhou');
      return false;
    }
  }
}
