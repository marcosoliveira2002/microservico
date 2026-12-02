import { Global, Inject, Module } from '@nestjs/common';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.schema.js';
import { getRootLogger } from './logger.js';

export const ROOT_LOGGER = Symbol('ROOT_LOGGER');

/** `constructor(@InjectLogger() logger: AppLogger)` — use `logger.child({ context })`. */
export const InjectLogger = (): ParameterDecorator => Inject(ROOT_LOGGER);

@Global()
@Module({
  providers: [
    {
      provide: ROOT_LOGGER,
      inject: [ENV],
      useFactory: (env: Env) => getRootLogger(env),
    },
  ],
  exports: [ROOT_LOGGER],
})
export class LoggerModule {}
