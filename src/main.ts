import { NestFactory } from '@nestjs/core';
import type { MicroserviceOptions } from '@nestjs/microservices';
import { AppModule } from './app.module.js';
import { InvalidEnvironmentError, loadEnv } from './config/env.js';
import { buildGrpcOptions } from './grpc/grpc-options.js';
import { getRootLogger } from './infra/logger/logger.js';
import { PinoNestLogger } from './infra/logger/nest-logger.adapter.js';

async function bootstrap(): Promise<void> {
  let env;
  try {
    env = loadEnv();
  } catch (error) {
    if (error instanceof InvalidEnvironmentError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  const logger = getRootLogger(env);

  process.on('unhandledRejection', (reason) => {
    logger.fatal({ err: reason }, 'unhandledRejection');
    process.exit(1);
  });
  process.on('uncaughtException', (error) => {
    logger.fatal({ err: error }, 'uncaughtException');
    process.exit(1);
  });

  const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
    ...buildGrpcOptions(env),
    logger: new PinoNestLogger(logger),
  });

  // SIGTERM/SIGINT → health NOT_SERVING → drena chamadas → fecha banco.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);

  await app.listen();

  logger.info(
    {
      url: `${env.GRPC_HOST}:${env.GRPC_PORT}`,
      tls: env.GRPC_TLS_MODE,
      reflection: env.GRPC_REFLECTION,
    },
    'microserviço gRPC iniciado',
  );
  if (env.NODE_ENV === 'production' && env.GRPC_REFLECTION) {
    logger.warn('GRPC_REFLECTION ativo em produção: o contrato completo fica exposto');
  }
}

await bootstrap();
