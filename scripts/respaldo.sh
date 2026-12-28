#!/bin/sh
# Copia la base de datos y los archivos subidos a una carpeta con fecha.
# Uso: scripts/respaldo.sh [carpeta]     (por defecto, ./respaldos)
set -eu
umask 077 # contiene datos personales
dest="$(mkdir -p "${1:-respaldos}" && cd "${1:-respaldos}" && pwd)/$(date +%Y%m%d-%H%M%S)"
cd "$(dirname "$0")/.."

# Con otro nombre hasta terminar, para no confundir una copia a medias con una buena
mkdir "$dest.incompleto"
docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$dest.incompleto/base.dump"
docker compose exec -T backend tar czf - -C /app/storage . > "$dest.incompleto/archivos.tar.gz"

docker compose exec -T postgres pg_restore --list < "$dest.incompleto/base.dump" > /dev/null
gzip -t "$dest.incompleto/archivos.tar.gz"
mv "$dest.incompleto" "$dest"
echo "Copia lista: $dest"
