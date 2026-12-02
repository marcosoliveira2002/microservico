#!/bin/sh
# Entrypoint do serviço `tools`: garante o Prisma Client gerado no projeto montado.
set -eu
npx prisma generate >/dev/null 2>&1 || npx prisma generate
exec "$@"
