import type { Principal } from '../../common/auth/principal.js';
import { ConcurrencyConflictError, NotFoundError } from '../../common/errors/app-errors.js';
import { decodePageToken } from '../../common/pagination/page-token.js';
import type { Example } from '../../generated/prisma/client.js';
import { createRootLogger } from '../../infra/logger/logger.js';
import type { ExampleRepository } from './example.repository.js';
import { listExamplesSchema, updateExampleSchema } from './example.schemas.js';
import { ExampleService } from './example.service.js';

const ENTITY_ID = '0190f2a4-7c1d-7d6e-9f00-112233445566';

const principal: Principal = {
  subject: 'user-1',
  roles: [],
  permissions: [],
  expiresAt: new Date(),
  claims: {},
};

function entity(overrides: Partial<Example> = {}): Example {
  return {
    id: ENTITY_ID,
    name: 'Exemplo',
    description: null,
    status: 'ACTIVE',
    version: 1,
    createdBy: 'user-1',
    updatedBy: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    deletedAt: null,
    ...overrides,
  };
}

function setup() {
  const repository = {
    create: vi.fn<ExampleRepository['create']>(),
    findActiveById: vi.fn<ExampleRepository['findActiveById']>(),
    list: vi.fn<ExampleRepository['list']>(),
    updateIfVersion: vi.fn<ExampleRepository['updateIfVersion']>(),
  };
  const logger = createRootLogger({
    SERVICE_NAME: 'test',
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    LOG_PRETTY: false,
  });
  const service = new ExampleService(repository as unknown as ExampleRepository, logger);
  return { service, repository };
}

describe('ExampleService', () => {
  it('create registra o autor a partir do principal', async () => {
    const { service, repository } = setup();
    repository.create.mockResolvedValue(entity());
    await service.create({ name: 'Exemplo', description: undefined, status: undefined }, principal);
    expect(repository.create).toHaveBeenCalledWith({ name: 'Exemplo', createdBy: 'user-1' });
  });

  it('getById lança NotFound quando não existe', async () => {
    const { service, repository } = setup();
    repository.findActiveById.mockResolvedValue(null);
    await expect(service.getById('x')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('list busca pageSize+1 e gera token da próxima página', async () => {
    const { service, repository } = setup();
    const rows = [1, 2, 3].map((n) =>
      entity({ id: `0190f2a4-7c1d-7d6e-9f00-11223344556${n}`, createdAt: new Date(2026, 0, n) }),
    );
    repository.list.mockResolvedValue(rows);

    const page = await service.list(listExamplesSchema.parse({ pageSize: 2 }));
    expect(repository.list).toHaveBeenCalledWith({ limit: 3 });
    expect(page.items).toHaveLength(2);
    expect(decodePageToken(page.nextPageToken).id).toBe(rows[1]?.id);
  });

  it('list sem mais páginas retorna token vazio', async () => {
    const { service, repository } = setup();
    repository.list.mockResolvedValue([entity()]);
    expect((await service.list(listExamplesSchema.parse({ pageSize: 2 }))).nextPageToken).toBe('');
  });

  it('update com versão desatualizada → ABORTED; inexistente → NOT_FOUND', async () => {
    const { service, repository } = setup();
    const updateInput = updateExampleSchema.parse({ id: ENTITY_ID, version: 1, name: 'Novo nome' });
    repository.updateIfVersion.mockResolvedValue(null);

    repository.findActiveById.mockResolvedValueOnce(entity({ version: 2 }));
    await expect(service.update(updateInput, principal)).rejects.toBeInstanceOf(
      ConcurrencyConflictError,
    );

    repository.findActiveById.mockResolvedValueOnce(null);
    await expect(service.update(updateInput, principal)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('delete faz soft delete registrando quem removeu', async () => {
    const { service, repository } = setup();
    repository.updateIfVersion.mockResolvedValue(entity({ deletedAt: new Date() }));
    await service.delete({ id: 'x', version: 1 }, principal);
    expect(repository.updateIfVersion).toHaveBeenCalledWith(
      'x',
      1,
      expect.objectContaining({ updatedBy: 'user-1', deletedAt: expect.any(Date) }),
    );
  });
});
