import { Injectable } from '@nestjs/common';
import type { Principal } from '../../common/auth/principal.js';
import { ConcurrencyConflictError, NotFoundError } from '../../common/errors/app-errors.js';
import { decodePageToken, encodePageToken } from '../../common/pagination/page-token.js';
import type { Example as ExampleEntity } from '../../generated/prisma/client.js';
import type { AppLogger } from '../../infra/logger/logger.js';
import { InjectLogger } from '../../infra/logger/logger.module.js';
import { ExampleRepository } from './example.repository.js';
import type {
  CreateExampleInput,
  DeleteExampleInput,
  ListExamplesInput,
  UpdateExampleInput,
} from './example.schemas.js';

const RESOURCE = 'Example';

export interface ExamplePage {
  items: ExampleEntity[];
  nextPageToken: string;
}

/** Regras de negócio do domínio Example (independente do transporte gRPC). */
@Injectable()
export class ExampleService {
  private readonly logger: AppLogger;

  constructor(
    private readonly repository: ExampleRepository,
    @InjectLogger() rootLogger: AppLogger,
  ) {
    this.logger = rootLogger.child({ context: ExampleService.name });
  }

  async create(input: CreateExampleInput, principal: Principal): Promise<ExampleEntity> {
    const created = await this.repository.create({
      name: input.name,
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      createdBy: principal.subject,
    });
    this.logger.info({ exampleId: created.id }, 'example criado');
    return created;
  }

  async getById(id: string): Promise<ExampleEntity> {
    const found = await this.repository.findActiveById(id);
    if (!found) throw new NotFoundError(RESOURCE);
    return found;
  }

  async list(input: ListExamplesInput): Promise<ExamplePage> {
    const cursor = input.pageToken ? decodePageToken(input.pageToken) : undefined;

    // Busca 1 item a mais para saber se existe próxima página.
    const rows = await this.repository.list({
      limit: input.pageSize + 1,
      ...(cursor ? { cursor } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.search ? { search: input.search } : {}),
    });

    const hasMore = rows.length > input.pageSize;
    const items = hasMore ? rows.slice(0, input.pageSize) : rows;
    const last = items.at(-1);
    return {
      items,
      nextPageToken: hasMore && last ? encodePageToken(last) : '',
    };
  }

  async update(input: UpdateExampleInput, principal: Principal): Promise<ExampleEntity> {
    const updated = await this.repository.updateIfVersion(input.id, input.version, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      updatedBy: principal.subject,
    });
    if (!updated) return this.throwNotFoundOrConflict(input.id);
    this.logger.info({ exampleId: input.id }, 'example atualizado');
    return updated;
  }

  async delete(input: DeleteExampleInput, principal: Principal): Promise<void> {
    const deleted = await this.repository.updateIfVersion(input.id, input.version, {
      deletedAt: new Date(),
      updatedBy: principal.subject,
    });
    if (!deleted) return this.throwNotFoundOrConflict(input.id);
    this.logger.info({ exampleId: input.id }, 'example removido (soft delete)');
  }

  private async throwNotFoundOrConflict(id: string): Promise<never> {
    const exists = await this.repository.findActiveById(id);
    throw exists ? new ConcurrencyConflictError() : new NotFoundError(RESOURCE);
  }
}
