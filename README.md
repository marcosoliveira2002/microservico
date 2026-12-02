# microservico — base NestJS + gRPC

Template de microserviço para o ecossistema: **NestJS 12 (ESM)**, **gRPC**, **Prisma 7 (PostgreSQL)** e **Zod**,
rodando **100% em Docker** (não é preciso ter Node instalado na máquina).

```
 Front ──cookie (token)──▶ BFF ──gRPC + authorization: Bearer <token>──▶ microserviço ──▶ PostgreSQL
                            │      (mTLS opcional, x-request-id)          │
                            └── decodifica/valida a sessão               └── valida o JWT de novo (zero trust)
```

- A **autenticação** fica em um serviço à parte. O front envia o cookie com o token ao BFF, que o decodifica.
- O BFF **repassa o mesmo access token** no metadata `authorization` de cada chamada gRPC.
- O microserviço **verifica o token localmente** (assinatura, `iss`, `aud`, `exp`, algoritmo), sem chamar o serviço
  de auth a cada requisição, e aplica as permissões (RBAC) de cada RPC.

---

## Sumário

- [Início rápido](#início-rápido)
- [Comandos do dia a dia](#comandos-do-dia-a-dia)
- [Estrutura](#estrutura)
- [Segurança](#segurança)
- [Integração com o BFF](#integração-com-o-bff)
- [Erros](#erros)
- [Criando um novo domínio](#criando-um-novo-domínio)
- [Criando um novo microserviço a partir desta base](#criando-um-novo-microserviço-a-partir-desta-base)
- [Produção](#produção)
- [Variáveis de ambiente](#variáveis-de-ambiente)

---

## Início rápido

Pré-requisito: **Docker** (Docker Desktop no Windows/macOS) com Compose v2.

```powershell
cp .env.example .env
docker compose up --build --watch
```

Isso sobe o Postgres, aplica as migrations (serviço `migrate`) e inicia o serviço em modo desenvolvimento
com **hot reload** em `localhost:50051`. Edite qualquer arquivo em `src/` e o serviço reinicia sozinho.

Testando com um token de desenvolvimento:

```powershell
$TOKEN = docker compose run --rm -T tools npx tsx scripts/dev-token.ts --sub user-1
docker compose run --rm grpcurl -plaintext -H "authorization: Bearer $TOKEN" -d '{\"name\":\"Meu exemplo\"}' app:50051 example.v1.ExampleService/CreateExample
docker compose run --rm grpcurl -plaintext -H "authorization: Bearer $TOKEN" app:50051 example.v1.ExampleService/ListExamples
```

> Com `GRPC_REFLECTION=true` (padrão no `.env.example`) você também pode usar Postman/Kreya/Insomnia apontando
> para `localhost:50051` com *server reflection*.

## Comandos do dia a dia

Tudo roda em containers. O serviço `tools` monta o projeto em `/app`, então arquivos gerados (migrations,
cobertura, certificados) aparecem na sua máquina.

| Objetivo | Comando |
| --- | --- |
| Subir o ambiente com hot reload | `docker compose up --build --watch` |
| Parar tudo | `docker compose down` (use `-v` para apagar o banco) |
| Logs do serviço | `docker compose logs -f app` |
| Testes unitários | `docker compose run --rm tools npm test` |
| Testes e2e (gRPC + Postgres reais) | `docker compose run --rm tools npm run test:e2e` |
| Cobertura | `docker compose run --rm tools npm run test:cov` |
| Lint / tipos / formatação | `docker compose run --rm tools npm run lint` · `typecheck` · `format` |
| Nova migration | `docker compose run --rm tools npx prisma migrate dev --name <nome>` |
| Seed de desenvolvimento | `docker compose run --rm tools npm run db:seed` |
| Prisma Studio | `docker compose run --rm -p 127.0.0.1:5555:5555 tools npm run prisma:studio` |
| Token JWT de dev | `docker compose run --rm -T tools npx tsx scripts/dev-token.ts --sub u1 --roles admin --permissions example:read` |
| Instalar dependência | `docker compose run --rm tools npm install <pacote>` e depois `docker compose up --build` |
| Certificados de dev (TLS/mTLS) | `docker compose run --rm tools sh scripts/gen-dev-certs.sh` |
| Testar a imagem de produção | `docker compose --profile prod up --build app-prod` (ver [Produção](#produção)) |
| Debug (Node inspector) | troque o `command` do `app` para `npm run start:debug` e conecte em `127.0.0.1:9229` |

O Postgres do compose fica exposto apenas em `127.0.0.1:55432` (porta alterável via `POSTGRES_PORT`).

## Estrutura

```
proto/                         Contratos gRPC (compartilhados com o BFF)
  example/v1/example.proto     Domínio de exemplo (copie para novos domínios)
  grpc/health/v1/health.proto  Health check padrão do gRPC
prisma/
  schema.prisma                Modelos (Prisma 7, client gerado em src/generated)
  migrations/                  Migrations versionadas
src/
  main.ts                      Bootstrap (config → logger → gRPC → shutdown gracioso)
  app.module.ts                Módulo raiz + filtro/pipe/interceptors globais
  healthcheck.ts               Healthcheck do container (chama Health/Check)
  config/                      Variáveis de ambiente validadas com Zod (fail fast)
  grpc/                        Opções do servidor gRPC, TLS/mTLS, reflection, registro de .proto
  common/
    auth/                      Verificação do JWT, guards de autenticação e RBAC, decorators
    errors/                    Erros de domínio → status gRPC
    filters/                   Filtro global de exceções (nunca vaza detalhes internos)
    interceptors/              Contexto da requisição (x-request-id, logs) e timeout
    validation/                Pipe Zod (Standard Schema) e schemas reutilizáveis (texto seguro, UUID...)
    pagination/                Token de paginação por cursor (keyset)
  infra/
    database/                  PrismaService (driver adapter pg, pool, statement_timeout)
    logger/                    Logs JSON (pino) com redação de segredos e contexto automático
  modules/
    health/                    grpc.health.v1.Health
    example/                   Controller (gRPC) → Service (regras) → Repository (Prisma)
test/
  e2e/                         Sobe o microserviço real e chama via gRPC
  helpers/                     Cliente gRPC de teste (exemplo de cliente do BFF), tokens
docker/postgres/init/          Init do Postgres: usuário da app só com DML + banco de testes
scripts/                       dev-token, certificados de dev, entrypoint do tools
```

## Segurança

| Camada | Controle |
| --- | --- |
| Transporte | TLS ou **mTLS** (`GRPC_TLS_MODE`), com **allowlist de clientes por CN** (`GRPC_TLS_ALLOWED_CLIENT_CNS=bff`). Em produção, subir sem TLS exige opt-in explícito (`GRPC_ALLOW_INSECURE_IN_PRODUCTION`, para service mesh). |
| Autenticação | Todo RPC exige `authorization: Bearer <jwt>` (**seguro por padrão**; só `@Public()` libera). Verificação local com `jose`: assinatura, `iss`, `aud`, `exp`/`nbf`, **lista fixa de algoritmos** (bloqueia `alg: none` e confusão RS/HS), tamanho máximo do token, claims validados com Zod. Suporta JWKS com rotação de chaves, chave pública PEM ou segredo HMAC. |
| Autorização | Guard global de RBAC: `@RequirePermissions(...)` (todas) e `@Roles(...)` (qualquer uma). Claims configuráveis, inclusive aninhados (ex.: `realm_access.roles` do Keycloak). |
| Entrada | Zod em todo payload (`strictObject`: campos desconhecidos são rejeitados), normalização Unicode, bloqueio de caracteres de controle/bidi (Trojan Source), limites de tamanho, UUID validado, token de paginação opaco e validado, remoção de `__proto__` (prototype pollution). |
| Recursos | Limites de mensagem e metadata gRPC, streams concorrentes, proteção a *ping flood* HTTP/2, timeout por RPC, `statement_timeout` e pool limitado no Postgres, reciclagem de conexões. |
| Banco | Prisma (queries parametrizadas). **Menor privilégio**: a aplicação usa um usuário só com `SELECT/INSERT/UPDATE/DELETE`; migrations usam outro usuário. Busca `LIKE` com curingas escapados. |
| Erros | Filtro global devolve mensagens seguras; erros inesperados viram `INTERNAL` genérico (stack/SQL só no log). |
| Logs | JSON estruturado com **redação** de `authorization`, `cookie`, `password`, `token`, `secret`; `x-request-id` validado (anti log injection); `debug/trace` proibidos em produção. |
| Configuração | Variáveis validadas com Zod na subida; valores de exemplo (`dev-only`, `change-me`) recusados em produção; mensagens de erro nunca exibem valores. |
| Container | Multi-stage; imagem final **sem npm/npx**, apenas dependências de produção (sem scripts de instalação), usuário não-root, código somente leitura, `tini` como PID 1, `HEALTHCHECK`, `--disable-proto=delete`. O compose de exemplo usa `read_only`, `cap_drop: ALL`, `no-new-privileges`, limites de PIDs/memória. |
| Supply chain | `package-lock.json`, `allowScripts` (só pacotes aprovados executam scripts de instalação), `npm audit` e scan **Trivy** no CI, Dependabot. |

**Fora do escopo deste serviço (responsabilidade do BFF/gateway):** rate limiting por usuário/IP, CSRF e flags do
cookie (`HttpOnly`, `Secure`, `SameSite`), refresh de token e revogação de sessão. Se precisar de revogação
imediata, use tokens de vida curta (ex.: 5–15 min) e/ou `AUTH_JWT_MAX_TOKEN_AGE_SEC`.

## Integração com o BFF

1. Copie a pasta `proto/` para o BFF (ou publique como pacote/submódulo compartilhado).
2. Carregue com **as mesmas opções** do serviço (`src/grpc/grpc-options.ts → PROTO_LOADER_OPTIONS`).
3. Em cada chamada envie `authorization` (token do cookie), `x-request-id` e um **deadline**.

```ts
// BFF (Node) — exemplo com @grpc/grpc-js
import { credentials, loadPackageDefinition, Metadata } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { readFileSync } from 'node:fs';

const definition = loadSync(['example/v1/example.proto'], {
  includeDirs: ['./proto'],
  keepCase: false, longs: String, enums: String, defaults: false, arrays: true, objects: false, oneofs: false,
});
const pkg = loadPackageDefinition(definition) as any;

// mTLS: o BFF apresenta o certificado dele (CN=bff) e confia na CA interna.
const creds = credentials.createSsl(
  readFileSync('/certs/ca.crt'), readFileSync('/certs/bff.key'), readFileSync('/certs/bff.crt'),
);
const examples = new pkg.example.v1.ExampleService('microservico:50051', creds);

export function listExamples(accessTokenFromCookie: string, requestId: string) {
  const metadata = new Metadata();
  metadata.set('authorization', `Bearer ${accessTokenFromCookie}`);
  metadata.set('x-request-id', requestId);
  return new Promise((resolve, reject) =>
    examples.ListExamples({ pageSize: 20 }, metadata, { deadline: Date.now() + 5_000 },
      (err: any, res: unknown) => (err ? reject(err) : resolve(res))),
  );
}
```

O cliente usado nos testes e2e (`test/helpers/grpc-client.ts`) é um exemplo funcional completo.

## Erros

| Situação | Status gRPC |
| --- | --- |
| Payload inválido | `INVALID_ARGUMENT` + trailer `x-error-details-bin` (JSON UTF-8: `{ "violations": [{ "field", "description" }] }`) |
| Token ausente/inválido/expirado | `UNAUTHENTICATED` |
| Sem permissão / cliente mTLS não autorizado | `PERMISSION_DENIED` |
| Registro não encontrado | `NOT_FOUND` |
| Registro duplicado | `ALREADY_EXISTS` |
| Versão desatualizada (concorrência otimista) | `ABORTED` — o cliente deve reler e tentar de novo |
| Tempo limite | `DEADLINE_EXCEEDED` |
| Banco indisponível | `UNAVAILABLE` |
| Erro inesperado | `INTERNAL` (mensagem genérica) |

Toda resposta traz `x-request-id` (no metadata inicial ou no trailer) para correlacionar com os logs.

Sugestão de mapeamento no BFF → HTTP: `INVALID_ARGUMENT`→400, `UNAUTHENTICATED`→401, `PERMISSION_DENIED`→403,
`NOT_FOUND`→404, `ALREADY_EXISTS`/`ABORTED`→409, `DEADLINE_EXCEEDED`→504, `UNAVAILABLE`→503, demais→500.

## Criando um novo domínio

1. **Contrato:** crie `proto/<dominio>/v1/<dominio>.proto` (use `example.proto` como modelo).
2. **Registro:** adicione o arquivo, o pacote e o serviço em `src/grpc/grpc-services.ts`.
3. **Modelo:** adicione o model em `prisma/schema.prisma` e gere a migration:
   `docker compose run --rm tools npx prisma migrate dev --name add_<dominio>`.
4. **Módulo:** copie `src/modules/example/` → `schemas` (Zod), `repository` (Prisma), `service` (regras),
   `mapper` (entidade → mensagem) e `controller` (`@GrpcMethod` + `@RequirePermissions`).
5. **Registre** o módulo em `src/app.module.ts` e escreva os testes (`*.spec.ts` e `test/e2e`).

Regras do padrão: todo payload com `@Payload({ schema })`; toda alteração com `version` (concorrência otimista);
`createdBy/updatedBy` vindos do `Principal`; soft delete; nunca retornar a entidade do Prisma diretamente.

## Criando um novo microserviço a partir desta base

1. Copie o repositório e ajuste `name` no `package.json`, `SERVICE_NAME` e o `name:` do `docker-compose.yml`.
2. Remova/renomeie o domínio `example` (proto, módulo, model e migration — recrie a migration inicial).
3. Configure `AUTH_JWT_*` com o JWKS e a `audience` do serviço de autenticação.
4. Gere a chave do BFF na PKI e configure o mTLS (ou o service mesh).

## Produção

- **Imagem:** `docker build --target production -t <registry>/microservico:<versão> .`
- **Migrations:** rode a imagem `--target migrator` como **Job/initContainer** antes do deploy
  (usa `MIGRATION_DATABASE_URL`, usuário com DDL). A aplicação usa `DATABASE_URL` (somente DML).
- **Probes (Kubernetes):** probes gRPC nativas na porta 50051 (`grpc: { port: 50051 }`) quando o TLS é feito pelo mesh;
  com mTLS na aplicação, use `exec: ["node", "dist/healthcheck.js"]`.
- **Shutdown:** em `SIGTERM` o health passa a `NOT_SERVING`, as chamadas em andamento terminam (até
  `GRPC_SHUTDOWN_GRACE_MS`) e o pool do banco é fechado. Use `terminationGracePeriodSeconds` > esse valor.
- **Segredos:** injete via Secret Manager/Vault/K8s Secrets — nunca em imagem ou repositório.
- **Recomendações de runtime:** `readOnlyRootFilesystem: true`, `runAsNonRoot: true`, `allowPrivilegeEscalation: false`,
  `capabilities.drop: [ALL]`, `seccompProfile: RuntimeDefault`, `emptyDir` em `/tmp`.

Para validar localmente a imagem de produção com mTLS e hardening:

```powershell
docker compose run --rm tools sh scripts/gen-dev-certs.sh
# no .env: PROD_LIKE_JWT_SECRET=<valor aleatório com 48+ caracteres>
docker compose --profile prod up --build app-prod     # escuta em 127.0.0.1:50052, só aceita o certificado CN=bff
```

## Variáveis de ambiente

Validadas em `src/config/env.schema.ts`; exemplo completo em [`.env.example`](.env.example).

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development` \| `test` \| `production` (ativa regras extras de segurança) |
| `SERVICE_NAME` | `microservico` | Nome nos logs e no `application_name` do Postgres |
| `LOG_LEVEL` / `LOG_PRETTY` | `info` / `false` | Nível de log e saída legível (só fora de produção) |
| `GRPC_HOST` / `GRPC_PORT` | `0.0.0.0` / `50051` | Endereço do servidor gRPC |
| `GRPC_REQUEST_TIMEOUT_MS` | `15000` | Tempo máximo por RPC |
| `GRPC_MAX_MESSAGE_BYTES` | `4194304` | Tamanho máximo de mensagem (envio e recebimento) |
| `GRPC_MAX_METADATA_BYTES` | `16384` | Tamanho máximo de metadata (headers) |
| `GRPC_MAX_CONCURRENT_STREAMS` | `100` | Streams simultâneos por conexão |
| `GRPC_SHUTDOWN_GRACE_MS` | `10000` | Tempo para drenar chamadas no shutdown |
| `GRPC_REFLECTION` | `false` | Server reflection (use só em dev) |
| `GRPC_TLS_MODE` | `none` | `none` \| `tls` \| `mtls` |
| `GRPC_TLS_CERT_PATH` / `GRPC_TLS_KEY_PATH` / `GRPC_TLS_CA_PATH` | — | Certificado, chave e CA (CA obrigatória em mTLS) |
| `GRPC_TLS_ALLOWED_CLIENT_CNS` | — | CSV de CNs de cliente aceitos (mTLS) |
| `GRPC_ALLOW_INSECURE_IN_PRODUCTION` | `false` | Permite `none` em produção (mTLS via service mesh) |
| `DATABASE_URL` | — | Conexão da aplicação (usuário só DML) |
| `MIGRATION_DATABASE_URL` | — | Conexão do Prisma CLI/migrations (usuário DDL) |
| `DATABASE_POOL_MAX` | `10` | Conexões no pool |
| `DATABASE_CONNECTION_TIMEOUT_MS` | `5000` | Timeout para obter conexão |
| `DATABASE_STATEMENT_TIMEOUT_MS` | `10000` | `statement_timeout` do Postgres |
| `AUTH_JWT_JWKS_URI` \| `AUTH_JWT_PUBLIC_KEY` \| `AUTH_JWT_SECRET` | — | Fonte da chave (exatamente uma) |
| `AUTH_JWT_ISSUER` / `AUTH_JWT_AUDIENCE` | — | `iss` esperado / CSV de `aud` aceitas |
| `AUTH_JWT_ALGORITHMS` | `RS256,ES256` (ou `HS256` com segredo) | Algoritmos aceitos |
| `AUTH_JWT_CLOCK_TOLERANCE_SEC` | `5` | Tolerância de relógio |
| `AUTH_JWT_MAX_TOKEN_AGE_SEC` | — | Idade máxima do token (exige `iat`) |
| `AUTH_JWT_ROLES_CLAIM` / `AUTH_JWT_PERMISSIONS_CLAIM` | `roles` / `permissions` | Claims de papéis/permissões (aceita caminho aninhado; `scope` funciona) |
| `TEST_DATABASE_URL` / `TEST_MIGRATION_DATABASE_URL` | — | Banco dos testes e2e |
