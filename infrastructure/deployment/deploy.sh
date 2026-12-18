#!/bin/sh
# Mise à jour d'un serveur Compose avec des images construites par la CI.
#
#   infrastructure/deployment/deploy.sh <étiquette>
#
# Ordre imposé : sauvegarde, migrations, puis redémarrage des processus. Si la
# sauvegarde ou une migration échoue, rien n'est redémarré et l'ancienne version
# continue de servir.
set -eu

TAG="${1:?Indiquez l'étiquette des images à déployer}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
COMPOSE="docker compose -f $ROOT/infrastructure/docker/compose.yml --profile proxy"
BACKUPS="${BACKUP_DIR:-$ROOT/backups}"
export TASKORA_TAG="$TAG"

mkdir -p "$BACKUPS"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$BACKUPS/taskora-avant-$TAG-$STAMP.dump"

echo "> Images $TAG"
$COMPOSE pull migrate api workers web

echo "> Sauvegarde : $FILE"
$COMPOSE exec -T postgres pg_dump -U taskora -d taskora -Fc > "$FILE"
sha256sum "$FILE" > "$FILE.sha256"
# Le fichier contient des données personnelles : lecture réservée au propriétaire.
chmod 600 "$FILE" "$FILE.sha256"

echo "> Migrations"
$COMPOSE run --rm migrate

echo "> Redémarrage"
$COMPOSE up -d --no-build api workers web caddy

echo "> Contrôle"
sleep 10
$COMPOSE exec -T api node -e "fetch('http://127.0.0.1:4000/api/v1/public/health/ready').then(r=>{console.log(r.status);process.exit(r.ok?0:1)},()=>process.exit(1))"
echo "Version $TAG en service."
