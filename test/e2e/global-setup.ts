import { execFileSync } from 'node:child_process';

/**
 * Aplica as migrations no banco de TESTE antes da suíte e2e.
 * Usa TEST_MIGRATION_DATABASE_URL (dono do schema); a aplicação roda com
 * TEST_DATABASE_URL (usuário só com DML), igual à produção.
 */
export default function setup(): void {
  const migrationUrl = process.env.TEST_MIGRATION_DATABASE_URL;
  if (!migrationUrl || !process.env.TEST_DATABASE_URL) {
    throw new Error('Defina TEST_DATABASE_URL e TEST_MIGRATION_DATABASE_URL para os testes e2e');
  }
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    stdio: 'inherit',
    env: { ...process.env, MIGRATION_DATABASE_URL: migrationUrl },
  });
}
