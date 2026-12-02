import { defineConfig } from 'prisma/config';

/**
 * Configuração do Prisma CLI (migrate, generate, studio, seed).
 *
 * O CLI usa MIGRATION_DATABASE_URL (usuário com permissão de DDL), enquanto a
 * aplicação em runtime usa DATABASE_URL (usuário com permissão apenas de DML).
 * `prisma generate` não conecta no banco, por isso a URL pode estar ausente no build.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL ?? '',
  },
});
