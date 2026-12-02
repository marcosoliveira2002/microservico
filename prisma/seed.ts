/**
 * Seed de desenvolvimento: `docker compose run --rm tools npm run db:seed`
 * Usa MIGRATION_DATABASE_URL (dono do schema). Bloqueado em produção.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

if (process.env.NODE_ENV === 'production') {
  console.error('seed não pode ser executado em produção');
  process.exit(1);
}

const connectionString = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
if (!connectionString) {
  console.error('Defina MIGRATION_DATABASE_URL ou DATABASE_URL');
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

try {
  const count = await prisma.example.count();
  if (count === 0) {
    await prisma.example.createMany({
      data: [
        { name: 'Primeiro exemplo', description: 'Criado pelo seed', createdBy: 'seed' },
        { name: 'Segundo exemplo', status: 'INACTIVE', createdBy: 'seed' },
      ],
    });
    console.log('seed: 2 exemplos criados');
  } else {
    console.log(`seed: ignorado (${count} registros já existem)`);
  }
} finally {
  await prisma.$disconnect();
}
