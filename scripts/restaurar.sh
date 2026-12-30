#!/bin/sh
# Recupera una copia de scripts/respaldo.sh en una instalación vacía.
# No sobrescribe nada: se detiene si ya hay datos.
#
#   docker compose up -d postgres
#   scripts/restaurar.sh respaldos/20270115-020000
#   docker compose up -d
set -eu
src="$(cd "${1:?Indica la carpeta de la copia}" && pwd)"
cd "$(dirname "$0")/.."
[ -s "$src/base.dump" ] && [ -s "$src/archivos.tar.gz" ] || { echo "En $src faltan base.dump o archivos.tar.gz" >&2; exit 1; }

en_archivos() { docker compose run --rm --no-deps -T --entrypoint sh backend -c "$1"; }

tablas=$(docker compose exec -T postgres sh -c \
  "psql -At -U \"\$POSTGRES_USER\" \"\$POSTGRES_DB\" -c \"select count(*) from pg_tables where schemaname = 'public'\"" < /dev/null)
[ "$tablas" = 0 ] || { echo "La base ya tiene $tablas tablas. No se cambió nada." >&2; exit 1; }
[ -z "$(en_archivos 'ls -A /app/storage' < /dev/null)" ] || { echo "Ya hay archivos subidos. No se cambió nada." >&2; exit 1; }

docker compose exec -T postgres sh -c \
  'pg_restore --no-owner --exit-on-error --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$src/base.dump"
en_archivos 'tar xzf - -C /app/storage' < "$src/archivos.tar.gz"
echo "Copia restaurada. Inicia la plataforma con: docker compose up -d"
