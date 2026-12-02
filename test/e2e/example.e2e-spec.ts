import { status } from '@grpc/grpc-js';
import type { INestMicroservice } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../src/app.module.js';
import { loadEnv, resetEnvCache } from '../../src/config/env.js';
import { buildGrpcOptions } from '../../src/grpc/grpc-options.js';
import { PrismaService } from '../../src/infra/database/prisma.service.js';
import type {
  ExampleMessage,
  ListExamplesMessage,
} from '../../src/modules/example/example.mapper.js';
import { createTestClient, errorDetails } from '../helpers/grpc-client.js';
import {
  signTestToken,
  TEST_AUDIENCE,
  TEST_ISSUER,
  TEST_SECRET,
  unsignedToken,
} from '../helpers/tokens.js';

const PORT = 50061;

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  GRPC_HOST: '127.0.0.1',
  GRPC_PORT: String(PORT),
  GRPC_REFLECTION: 'false',
  GRPC_TLS_MODE: 'none',
  LOG_LEVEL: 'silent',
  LOG_PRETTY: 'false',
  AUTH_JWT_SECRET: TEST_SECRET,
  AUTH_JWT_ISSUER: TEST_ISSUER,
  AUTH_JWT_AUDIENCE: TEST_AUDIENCE,
});
delete process.env.AUTH_JWT_JWKS_URI;
delete process.env.AUTH_JWT_PUBLIC_KEY;
resetEnvCache();

const ALL = ['example:read', 'example:write', 'example:delete'];

describe('ExampleService (e2e, gRPC + Postgres reais)', () => {
  let app: INestMicroservice;
  let client: ReturnType<typeof createTestClient>;
  let auth: Record<string, string>;

  beforeAll(async () => {
    const env = loadEnv();
    app = await NestFactory.createMicroservice(AppModule, {
      ...buildGrpcOptions(env),
      logger: false,
    });
    await app.listen();
    await app.get(PrismaService).example.deleteMany();
    client = createTestClient(`127.0.0.1:${PORT}`);
    auth = {
      authorization: `Bearer ${await signTestToken({ sub: 'user-e2e', permissions: ALL })}`,
    };
  });

  afterAll(async () => {
    client?.close();
    await app?.close();
  });

  describe('health', () => {
    it('responde SERVING sem token', async () => {
      const { response } = await client.health<{ status: string }>('Check', {});
      expect(response?.status).toBe('SERVING');
    });

    it('serviço desconhecido → NOT_FOUND', async () => {
      const { error } = await client.health('Check', { service: 'nao.existe.Service' });
      expect(error?.code).toBe(status.NOT_FOUND);
    });
  });

  describe('autenticação e autorização', () => {
    it('sem token → UNAUTHENTICATED', async () => {
      const { error } = await client.example('ListExamples', {});
      expect(error?.code).toBe(status.UNAUTHENTICATED);
    });

    it('token expirado, alg=none ou issuer errado → UNAUTHENTICATED', async () => {
      const expired = await signTestToken({ expiresIn: Math.floor(Date.now() / 1000) - 60 });
      const none = unsignedToken({ sub: 'x', iss: TEST_ISSUER, aud: TEST_AUDIENCE, exp: 9e9 });
      const wrongIssuer = await signTestToken({ issuer: 'https://evil.test', permissions: ALL });
      for (const token of [expired, none, wrongIssuer]) {
        const { error } = await client.example(
          'ListExamples',
          {},
          { authorization: `Bearer ${token}` },
        );
        expect(error?.code).toBe(status.UNAUTHENTICATED);
      }
    });

    it('sem a permissão exigida → PERMISSION_DENIED', async () => {
      const readOnly = await signTestToken({ permissions: ['example:read'] });
      const { error } = await client.example(
        'CreateExample',
        { name: 'Sem permissão' },
        { authorization: `Bearer ${readOnly}` },
      );
      expect(error?.code).toBe(status.PERMISSION_DENIED);
    });
  });

  describe('validação', () => {
    it('retorna INVALID_ARGUMENT com violações por campo no trailer', async () => {
      const { error } = await client.example('CreateExample', { name: 'a' }, auth);
      expect(error?.code).toBe(status.INVALID_ARGUMENT);
      expect(errorDetails(error)).toEqual({
        violations: [expect.objectContaining({ field: 'name' })],
      });
    });

    it('rejeita id que não é UUID e caracteres de controle', async () => {
      const bad = await client.example('GetExample', { id: "1' OR '1'='1" }, auth);
      expect(bad.error?.code).toBe(status.INVALID_ARGUMENT);
      const control = await client.example('CreateExample', { name: 'abc\u0007def' }, auth);
      expect(control.error?.code).toBe(status.INVALID_ARGUMENT);
    });
  });

  describe('CRUD com concorrência otimista e soft delete', () => {
    it('cria, lê, atualiza, detecta conflito e remove', async () => {
      const created = await client.example<ExampleMessage>(
        'CreateExample',
        { name: 'Fluxo completo', description: 'desc' },
        { ...auth, 'x-request-id': 'e2e-request-0001' },
      );
      expect(created.error).toBeUndefined();
      expect(created.headers.get('x-request-id')).toEqual(['e2e-request-0001']);
      const example = created.response as ExampleMessage;
      expect(example).toMatchObject({
        name: 'Fluxo completo',
        status: 'EXAMPLE_STATUS_ACTIVE',
        version: 1,
        createdBy: 'user-e2e',
      });

      const fetched = await client.example<ExampleMessage>('GetExample', { id: example.id }, auth);
      expect(fetched.response?.id).toBe(example.id);

      const updated = await client.example<ExampleMessage>(
        'UpdateExample',
        { id: example.id, version: 1, status: 'EXAMPLE_STATUS_INACTIVE', description: '' },
        auth,
      );
      expect(updated.response).toMatchObject({
        version: 2,
        status: 'EXAMPLE_STATUS_INACTIVE',
        updatedBy: 'user-e2e',
      });
      expect(updated.response?.description).toBeUndefined();

      const stale = await client.example(
        'UpdateExample',
        { id: example.id, version: 1, name: 'Versão velha' },
        auth,
      );
      expect(stale.error?.code).toBe(status.ABORTED);

      const removed = await client.example('DeleteExample', { id: example.id, version: 2 }, auth);
      expect(removed.error).toBeUndefined();

      const gone = await client.example('GetExample', { id: example.id }, auth);
      expect(gone.error?.code).toBe(status.NOT_FOUND);
    });
  });

  describe('listagem', () => {
    beforeAll(async () => {
      await app.get(PrismaService).example.deleteMany();
      for (const name of [
        'Item 1',
        'Item 2',
        'Item 3',
        'Item 4',
        'Item 5',
        '100% algodão',
        '1000 peças',
      ]) {
        await client.example('CreateExample', { name }, auth);
      }
    });

    it('pagina por cursor sem repetir nem perder itens', async () => {
      const seen: string[] = [];
      let pageToken = '';
      let pages = 0;
      do {
        const { response, error } = await client.example<ListExamplesMessage>(
          'ListExamples',
          { pageSize: 3, pageToken },
          auth,
        );
        expect(error).toBeUndefined();
        seen.push(...(response?.items ?? []).map((item) => item.id));
        pageToken = response?.nextPageToken ?? '';
        pages += 1;
      } while (pageToken && pages < 10);

      expect(pages).toBe(3);
      expect(seen).toHaveLength(7);
      expect(new Set(seen).size).toBe(7);
    });

    it('busca trata curingas do LIKE de forma literal', async () => {
      const { response } = await client.example<ListExamplesMessage>(
        'ListExamples',
        { search: '100%' },
        auth,
      );
      expect(response?.items.map((item) => item.name)).toEqual(['100% algodão']);
    });

    it('token de página adulterado → INVALID_ARGUMENT', async () => {
      const { error } = await client.example('ListExamples', { pageToken: 'bWFsaWNpb3Nv' }, auth);
      expect(error?.code).toBe(status.INVALID_ARGUMENT);
    });
  });
});
