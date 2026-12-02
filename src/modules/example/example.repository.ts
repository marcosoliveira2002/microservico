import { Injectable } from '@nestjs/common';
import type { PageCursor } from '../../common/pagination/page-token.js';
import {
  type Example as ExampleEntity,
  type ExampleStatus,
  Prisma,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/database/prisma.service.js';

export interface CreateExampleData {
  name: string;
  description?: string;
  status?: ExampleStatus;
  createdBy: string;
}

export interface UpdateExampleData {
  name?: string;
  description?: string | null;
  status?: ExampleStatus;
}

export interface ListExamplesQuery {
  limit: number;
  cursor?: PageCursor;
  status?: ExampleStatus;
  search?: string;
}

/** Escapa curingas do LIKE (`%`, `_`, `\`) para que a busca seja literal. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * Acesso a dados do domínio Example. Toda consulta ignora registros com
 * soft delete (`deletedAt != null`).
 */
@Injectable()
export class ExampleRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: CreateExampleData): Promise<ExampleEntity> {
    return this.prisma.example.create({ data });
  }

  findActiveById(id: string): Promise<ExampleEntity | null> {
    return this.prisma.example.findFirst({ where: { id, deletedAt: null } });
  }

  list(query: ListExamplesQuery): Promise<ExampleEntity[]> {
    const where: Prisma.ExampleWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? { name: { contains: escapeLike(query.search), mode: 'insensitive' } }
        : {}),
      ...(query.cursor
        ? {
            OR: [
              { createdAt: { lt: query.cursor.createdAt } },
              { createdAt: query.cursor.createdAt, id: { lt: query.cursor.id } },
            ],
          }
        : {}),
    };

    return this.prisma.example.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit,
    });
  }

  /**
   * Atualiza somente se a versão bater (concorrência otimista).
   * Retorna `null` se o registro não existir OU a versão for diferente.
   */
  async updateIfVersion(
    id: string,
    version: number,
    data: UpdateExampleData & { updatedBy: string; deletedAt?: Date },
  ): Promise<ExampleEntity | null> {
    try {
      return await this.prisma.example.update({
        where: { id, version, deletedAt: null },
        data: { ...data, version: { increment: 1 } },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        return null;
      }
      throw error;
    }
  }
}
