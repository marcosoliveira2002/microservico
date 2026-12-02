import { Global, Inject, Module } from '@nestjs/common';
import { loadEnv } from './env.js';

/** Token de injeção da configuração validada (objeto imutável do tipo `Env`). */
export const ENV = Symbol('ENV');

/** Atalho: `constructor(@InjectEnv() private readonly env: Env) {}` */
export const InjectEnv = (): ParameterDecorator => Inject(ENV);

@Global()
@Module({
  providers: [{ provide: ENV, useFactory: loadEnv }],
  exports: [ENV],
})
export class ConfigModule {}
