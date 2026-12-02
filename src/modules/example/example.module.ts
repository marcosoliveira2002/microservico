import { Module } from '@nestjs/common';
import { ExampleController } from './example.controller.js';
import { ExampleRepository } from './example.repository.js';
import { ExampleService } from './example.service.js';

@Module({
  controllers: [ExampleController],
  providers: [ExampleService, ExampleRepository],
})
export class ExampleModule {}
