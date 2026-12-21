#!/bin/sh
# Sauvegarde quotidienne sur l'hôte Docker (CDC 27.2, 28).
#
#   infrastructure/deployment/backup.sh [étiquette]
#
# pg_dump tourne dans le conteneur de la base, à la version du serveur ; la
# suite (empreinte, droits, copie vers R2, rotation locale et distante) passe
# par scripts/backup.mjs dans l'image « migrate », qui embarque le dépôt et ses
# dépendances. À programmer avec cron, par exemple chaque nuit à 2 h 15 UTC :
#
#   15 2 * * * /opt/taskora/infrastructure/deployment/backup.sh >> /var/log/taskora-backup.log 2>&1
set -eu

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
COMPOSE="docker compose -f $ROOT/infrastructure/docker/compose.yml"
BACKUPS="${BACKUP_DIR:-$ROOT/backups}"
LABEL="$(printf '%s' "${1:-}" | tr -cd 'A-Za-z0-9_-' | cut -c1-40)"

# L'image « migrate » doit être celle de la version en service : sans
# étiquette donnée, on la déduit de l'image de l'API qui tourne.
if [ -z "${TASKORA_TAG:-}" ]; then
  RUNNING="$(docker inspect --format '{{.Config.Image}}' "$($COMPOSE ps -q api)")"
  export TASKORA_TAG="${RUNNING##*:}"
  export TASKORA_IMAGE="${TASKORA_IMAGE:-${RUNNING%-api:*}}"
fi

# Données personnelles : rien de lisible par un autre compte, dès la création.
umask 077
mkdir -p "$BACKUPS"
chmod 700 "$BACKUPS"

STAMP="$(date -u +%Y-%m-%dT%H-%M-%S)"
NAME="taskora-${APP_ENV:-production}-$STAMP${LABEL:+-$LABEL}.dump"

echo "> Sauvegarde : $BACKUPS/$NAME"
if ! $COMPOSE exec -T postgres pg_dump -U taskora -d taskora -Fc --no-owner --no-privileges > "$BACKUPS/$NAME"; then
  rm -f "$BACKUPS/$NAME"
  echo "pg_dump a échoué : aucune sauvegarde n'a été produite." >&2
  exit 1
fi

echo "> Empreinte, copie distante et rotation"
# Même compte que le propriétaire du dossier : les fichiers restent les siens.
$COMPOSE run --rm --no-deps -T --user "$(id -u):$(id -g)" -v "$BACKUPS:/backups" -e BACKUP_DIR=/backups migrate node scripts/backup.mjs --from "/backups/$NAME"
