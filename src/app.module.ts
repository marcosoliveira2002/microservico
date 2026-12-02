import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { AuthModule } from './common/auth/auth.module.js';
import { GrpcExceptionFilter } from './common/filters/grpc-exception.filter.js';
import { RequestContextInterceptor } from './common/interceptors/request-context.interceptor.js';
import { TimeoutInterceptor } from './common/interceptors/timeout.interceptor.js';
import { createValidationPipe } from './common/validation/zod-validation.pipe.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './infra/database/database.module.js';
import { LoggerModule } from './infra/logger/logger.module.js';
import { ExampleModule } from './modules/example/example.module.js';
import { HealthModule } from './modules/health/health.module.js';

@Module({
  imports: [
    // Infraestrutura (global)
    ConfigModule,
    LoggerModule,
    DatabaseModule,
    AuthModule,
    // Domínios
    HealthModule,
    ExampleModule,
  ],
  providers: [
    // Ordem de execução por RPC:
    // guards (auth → autorização) → interceptors (contexto → timeout) → pipe (Zod) → handler
    { provide: APP_FILTER, useClass: GrpcExceptionFilter },
    { provide: APP_PIPE, useFactory: createValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: RequestContextInterceptor },
    { provide: APP_INTERCEPTOR, useClass: TimeoutInterceptor },
  ],
})
export class AppModule {}
