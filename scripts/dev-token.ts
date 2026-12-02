/**
 * Gera um access token de DESENVOLVIMENTO assinado com AUTH_JWT_SECRET, para
 * simular o token que o serviço de auth emite e o BFF repassa.
 *
 *   docker compose run --rm tools npm run dev:token -- --sub user-1 \
 *     --roles admin --permissions example:read,example:write,example:delete --ttl 3600
 *
 * Bloqueado quando NODE_ENV=production.
 */
import { parseArgs } from 'node:util';
import { SignJWT } from 'jose';

if (process.env.NODE_ENV === 'production') {
  console.error('dev-token não pode ser usado em produção');
  process.exit(1);
}

const secret = process.env.AUTH_JWT_SECRET;
const issuer = process.env.AUTH_JWT_ISSUER;
const audience = process.env.AUTH_JWT_AUDIENCE?.split(',')[0]?.trim();
if (!secret || !issuer || !audience) {
  console.error('Defina AUTH_JWT_SECRET, AUTH_JWT_ISSUER e AUTH_JWT_AUDIENCE (modo segredo)');
  process.exit(1);
}

const { values } = parseArgs({
  options: {
    sub: { type: 'string', default: 'dev-user' },
    roles: { type: 'string', default: '' },
    permissions: { type: 'string', default: 'example:read,example:write,example:delete' },
    ttl: { type: 'string', default: '3600' },
  },
});

const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const rolesClaim = process.env.AUTH_JWT_ROLES_CLAIM ?? 'roles';
const permissionsClaim = process.env.AUTH_JWT_PERMISSIONS_CLAIM ?? 'permissions';

const token = await new SignJWT({
  [rolesClaim]: list(values.roles),
  [permissionsClaim]: list(values.permissions),
})
  .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
  .setSubject(values.sub ?? 'dev-user')
  .setIssuer(issuer)
  .setAudience(audience)
  .setIssuedAt()
  .setExpirationTime(`${Number(values.ttl)}s`)
  .sign(new TextEncoder().encode(secret));

process.stdout.write(`${token}\n`);
